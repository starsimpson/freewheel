/*
 * bench.js — a personal "workbench" of rims and hubs, kept in this browser's
 * localStorage. cloud.js can sync it when the user signs in; otherwise exporting
 * the JSON is the only way to move it or keep a copy.
 *
 * Every item carries an id and `u`, the time it was last edited. `deleted` maps the
 * ids of removed items to when they were removed. Merging two benches keeps the newest
 * state of each item, so an edit or a deletion survives a sync from an older copy.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Bench = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  "use strict";
  const KEY = 'spokes.bench';

  const _subs = [];
  function onChange(fn) { _subs.push(fn); }       // notified after every local edit

  // ---- the only fields an item may hold, and their types ----
  const TEXT = { rim: ['mfg', 'model', 'offsetDrilling', 'weight'],
                 hub: ['mfg', 'model', 'position', 'axle', 'brake', 'drive', 'weight', 'spokes', 'lacing'] };
  const NUM = { rim: ['iso', 'erd', 'offsetAvg', 'outerWidth', 'innerWidth', 'height'],
                hub: ['oln', 'flangeDiaL', 'flangeDiaR', 'flangeOffL', 'flangeOffR', 'midFlangeOffset', 'spOffL', 'spOffR'] };
  const SRCS = ['you', 'fs', 'manufacturer', 'measured', 'community'];
  const okId = id => typeof id === 'string' && /^[\w-]{1,40}$/.test(id);

  // "602,3" and "602.3" both read as 602.3; anything that isn't wholly a number is null
  function num(x) {
    if (typeof x === 'number') return Number.isFinite(x) ? x : null;
    const s = String(x == null ? '' : x).trim().replace('\u2212', '-').replace(',', '.');
    return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : null;
  }
  function clean(x, kind) {
    const out = { id: okId(x.id) ? x.id : genId(), src: SRCS.includes(x.src) ? x.src : 'you', u: Number.isFinite(x.u) ? Math.min(x.u, Date.now()) : 0 };
    TEXT[kind].forEach(k => { if (x[k] != null) out[k] = String(x[k]).slice(0, 200); });
    NUM[kind].forEach(k => { if (k in x) out[k] = num(x[k]); });
    return out;
  }
  function cleanBench(b) {
    const list = (a, kind) => (Array.isArray(a) ? a : []).filter(x => x && typeof x === 'object').map(x => clean(x, kind));
    const deleted = {};
    for (const [id, t] of Object.entries((b && b.deleted) || {})) if (okId(id) && Number.isFinite(t)) deleted[id] = Math.min(t, Date.now());
    return { rims: list(b && b.rims, 'rim'), hubs: list(b && b.hubs, 'hub'), deleted };
  }

  function load() {
    try {
      const b = JSON.parse(localStorage.getItem(KEY));
      if (b && Array.isArray(b.rims) && Array.isArray(b.hubs)) return cleanBench(b);
    } catch (e) {}
    return { rims: [], hubs: [], deleted: {} };
  }
  function save(b, silent) {
    try { localStorage.setItem(KEY, JSON.stringify(b)); } catch (e) {}
    if (!silent) _subs.forEach(fn => { try { fn(b); } catch (e) {} });
  }
  function genId() { return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  const listOf = (b, kind) => kind === 'rim' ? b.rims : b.hubs;
  function add(kind, item) { const b = load(); item = Object.assign(clean(item, kind), { id: genId(), u: Date.now() }); listOf(b, kind).push(item); save(b); return item; }
  function update(kind, id, patch) { const b = load(), it = listOf(b, kind).find(x => x.id === id); if (it) { Object.assign(it, patch, { u: Date.now() }); save(b); } }
  function remove(kind, id) {
    const b = load(), l = listOf(b, kind), i = l.findIndex(x => x.id === id);
    if (i >= 0) { l.splice(i, 1); b.deleted[id] = Date.now(); save(b); }
  }

  // the same catalogue part, dimensions included: variants under one name are different parts
  const partKey = (x, kind) => JSON.stringify(kind === 'rim'
    ? [x.mfg, x.model, x.iso, x.erd, x.offsetDrilling || '']
    : [x.mfg, x.model, x.position, x.oln, x.brake || '', x.flangeDiaL, x.flangeDiaR, x.flangeOffL, x.flangeOffR]);
  const hasRim = r => load().rims.some(x => partKey(x, 'rim') === partKey(r, 'rim'));
  const hasHub = h => load().hubs.some(x => partKey(x, 'hub') === partKey(h, 'hub'));

  // ---- merge: newest state of each id wins; on a tie, `a` wins ----
  function merge(a, b) {
    const deleted = Object.assign({}, a.deleted);
    for (const [id, t] of Object.entries(b.deleted || {})) deleted[id] = Math.max(t, deleted[id] || 0);
    const join = kind => {
      const byId = new Map();
      for (const x of [...listOf(a, kind), ...listOf(b, kind)]) {
        const had = byId.get(x.id);
        if (!had || x.u > had.u) byId.set(x.id, x);
      }
      const out = [], seen = new Set();
      for (const x of byId.values()) {
        if (deleted[x.id] >= x.u) continue;
        if (x.src !== 'you') {                    // the same catalogue part added on two devices
          const k = partKey(x, kind);
          if (seen.has(k)) { deleted[x.id] = Math.max(x.u, deleted[x.id] || 0); continue; }
          seen.add(k);
        }
        out.push(x);
      }
      return out;
    };
    const rims = join('rim'), hubs = join('hub');
    return { rims, hubs, deleted };
  }

  const strip = b => ({ rims: b.rims, hubs: b.hubs });
  function exportJSON() { return JSON.stringify(strip(load()), null, 2); }
  function importJSON(str, mode) {        // mode: 'replace' (default) | 'merge'
    const incoming = JSON.parse(str);
    if (!incoming || !Array.isArray(incoming.rims) || !Array.isArray(incoming.hubs))
      throw new Error('Expected JSON like { "rims": [ … ], "hubs": [ … ] }');
    const now = Date.now(), cur = load(), inc = cleanBench(strip(incoming));
    const seen = new Set();
    [...inc.rims, ...inc.hubs].forEach(x => { if (seen.has(x.id)) x.id = genId(); seen.add(x.id); });
    let out;
    if (mode === 'merge') {
      // an item already here keeps its local state
      const have = new Set([...cur.rims, ...cur.hubs].map(x => x.id));
      const fresh = (l, kind) => l.filter(x => !have.has(x.id) && !(x.src !== 'you' && listOf(cur, kind).some(y => partKey(x, kind) === partKey(y, kind))))
        .map(x => Object.assign(x, { u: now }));
      out = { rims: cur.rims.concat(fresh(inc.rims, 'rim')), hubs: cur.hubs.concat(fresh(inc.hubs, 'hub')), deleted: cur.deleted };
    } else {
      [...cur.rims, ...cur.hubs].forEach(x => { cur.deleted[x.id] = now - 1; });
      const stamp = l => l.map(x => Object.assign(x, { u: now }));
      out = { rims: stamp(inc.rims), hubs: stamp(inc.hubs), deleted: cur.deleted };
    }
    save(out);
    return out;
  }

  // ---- what picking a hub sets on the calculator ----
  // Everything hub-specific is set or cleared, so nothing is left over from the last hub.
  function hubFields(h) {
    const dim = x => (num(x) > 0) ? String(num(x)) : '';
    const off = x => num(x) === null ? '' : String(num(x));
    return { wL: dim(h.flangeOffL), wR: dim(h.flangeOffR), dL: dim(h.flangeDiaL), dR: dim(h.flangeDiaR),
             ho: '0', spStyle: h.spokes === 'sp' ? 'sp' : 'jbend', spL: off(h.spOffL), spR: off(h.spOffR) };
  }

  return { KEY, load, save, onChange, genId, num, cleanBench, merge, strip, exportJSON, importJSON, hasRim, hasHub, hubFields,
    addRim: r => add('rim', r), addHub: h => add('hub', h),
    updateRim: (id, p) => update('rim', id, p), updateHub: (id, p) => update('hub', id, p),
    removeRim: id => remove('rim', id), removeHub: id => remove('hub', id) };
});
