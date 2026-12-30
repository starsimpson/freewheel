/*
 * cloud.js — OPTIONAL login + bench sync via Supabase.
 *
 * Static-site friendly: this file loads the Supabase JS library from a CDN and
 * talks to Supabase directly from the browser. The URL + publishable key below
 * are public by design — your data is protected by Row-Level Security, so each
 * signed-in user can only read/write their own row.
 *
 * Signed out: the app is local-only (nothing leaves the device).
 * Signed in: your bench syncs to Supabase so it follows you across devices.
 */
(function () {
  "use strict";
  const SUPABASE_URL = 'https://ohqokgotuyxodempqhho.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_VhuUqL2uAEyc4aGZELSynA_Ffq6IVTa';
  // pinned, and refused by the browser if the file ever differs from this hash
  const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js';
  const LIB_HASH = 'sha384-8iyj9fdzaHyaEbnrpV+/XO7DfQDpyCLUCXjvf8ZUSCdo2V6Tl2aFEkgp+PKsaN+p';
  const OWNER = 'spokes.bench.owner';   // whose account this device's bench was last synced with

  let db = null, user = null, libOk = false, lastSync = null, status = 'idle';
  const userSubs = [], syncSubs = [], statusSubs = [];
  const setStatus = s => { status = s; statusSubs.forEach(fn => { try { fn(s); } catch (e) {} }); };
  const notifyUser = () => userSubs.forEach(fn => { try { fn(user); } catch (e) {} });
  const notifySync = () => syncSubs.forEach(fn => { try { fn(); } catch (e) {} });

  function loadLib() {
    return new Promise(res => {
      if (window.supabase) return res(true);
      const s = document.createElement('script');
      s.src = LIB; s.integrity = LIB_HASH; s.crossOrigin = 'anonymous'; s.onload = () => res(true); s.onerror = () => res(false);
      document.head.appendChild(s);
    });
  }

  const ready = loadLib().then(ok => {
    libOk = ok && !!window.supabase;
    if (!libOk) return;
    db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    db.auth.onAuthStateChange((_event, session) => {
      user = session ? session.user : null;
      notifyUser();
      if (user && lastSync !== user.id) { lastSync = user.id; setTimeout(sync, 0); }
      if (!user) lastSync = null;
    });
  });

  // ---- sync: read the server copy, merge (newest edit of each item wins), write back.
  // Every sync does all three, so a stale tab or device can't overwrite newer work, and a
  // failed read stops before the write.
  let running = false, again = false, t = null;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  async function sync() {
    if (!db || !user) return;
    if (running) { again = true; return; }
    running = true; again = false; setStatus('syncing');
    const uid = user.id;
    try {
      const { data, error } = await db.from('benches').select('data').eq('user_id', uid).maybeSingle();
      if (error) throw error;
      if (!user || user.id !== uid) throw new Error('signed out');
      const remote = window.Bench.cleanBench(data && data.data);
      let local = window.Bench.load();
      const owner = localStorage.getItem(OWNER);
      if (owner && owner !== uid && (local.rims.length || local.hubs.length) &&
          !window.confirm("This browser's bench was synced with a different account. OK adds it to this account; Cancel sets it aside and loads this account's bench.")) {
        localStorage.setItem('spokes.bench.aside.' + owner, JSON.stringify(local));
        local = { rims: [], hubs: [], deleted: {} };
        window.Bench.save(local, true);
      }
      localStorage.setItem(OWNER, uid);
      const merged = window.Bench.merge(local, remote);
      if (!same(merged, local)) { window.Bench.save(merged, true); notifySync(); }
      if (!same(merged, remote)) {
        const res = await db.from('benches').upsert({ user_id: uid, data: merged, updated_at: new Date().toISOString() });
        if (res.error) throw res.error;
      }
      setStatus('synced');
    } catch (e) { setStatus(user ? 'error' : 'idle'); }
    running = false;
    if (again) sync();
  }

  // sync shortly after an edit, and when a tab comes back into view
  window.Bench.onChange(() => { if (user) { clearTimeout(t); t = setTimeout(sync, 600); } });
  document.addEventListener('visibilitychange', () => { if (user && document.visibilityState === 'visible') sync(); });

  window.Cloud = {
    ready,
    available: () => libOk,
    user: () => user,
    onUser(cb) { userSubs.push(cb); cb(user); },
    onSync(cb) { syncSubs.push(cb); },
    onStatus(cb) { statusSubs.push(cb); cb(status); },
    async signInEmail(email) {
      await ready; if (!db) throw new Error('Sign-in is unavailable (could not reach Supabase).');
      const { error } = await db.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
      if (error) throw error;
    },
    async signOut() { await ready; clearTimeout(t); if (user) await sync(); if (db) await db.auth.signOut(); user = null; lastSync = null; setStatus('idle'); notifyUser(); },
  };
})();
