/*
 * Tests for spokecalc.js — run with:  node tests/spoke.test.cjs   (or: npm test)
 *
 *   1. Published examples and regression fixtures.
 *   2. A wheel built from coordinates: every hub hole and every rim hole placed in 3-D,
 *      spokes strung between them, and lengths, angles, crossings and head clearance
 *      measured off the model. Shares no formula with spokecalc.js.
 *   3. Sign conventions, tension, stretch, and builds that must be refused.
 */
const SC = require('../spokecalc.js');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) pass++; else { fail++; console.error('  ✗ ' + msg); } };
const near = (a, b, eps, msg) => ok(Math.abs(a - b) <= eps, `${msg}  (got ${a}, want ${b} ±${eps})`);

const V = over => Object.assign({
  erd: 602.3, ro: 0, oL: 0, oR: 0, sd: 2.6, sg: 2.0, sgc: 2.0, headD: 3.8,
  wL: 36, wR: 18, dL: 40.5, dR: 55, n: 32, xL: '0', xR: '3', spL: NaN, spR: NaN,
  ho: 0, tension: 110, stretch: false, spStyle: 'jbend', triplet: false, heavy: 'R',
}, over || {});

// ---- 1. published examples ------------------------------------------------
// thomasvst (LH Wheels) gist 64379578a83e09a170f9607bf2d07c94
near(SC.compute(V({ erd: 593, sd: 2.5, dR: 57.9, wR: 26.8 })).R.len, 286.7, 0.06, 'gist: 32h 3x J-bend');
near(SC.compute(V({ erd: 603, dR: 42, wR: 34.5, n: 24, xR: '2' })).R.len, 292.3, 0.06, 'gist: 24h 2x J-bend');
near(SC.compute(V({ erd: 593, dR: 57.9, wR: 26.8, spStyle: 'sp', spR: 1.1 })).R.len, 294.6, 0.06, 'gist: 32h 3x straight-pull, offset 1.1');
// regression
const demo = SC.compute(V());
near(demo.L.len, 281.9, 0.1, 'demo left, radial');
near(demo.R.len, 291.0, 0.1, 'demo right, 3x');

// ---- 2. the coordinate model ----------------------------------------------
const rad = a => a * Math.PI / 180;
const at = (radius, deg, z) => [radius * Math.cos(rad(deg)), radius * Math.sin(rad(deg)), z];
const sub = (a, b) => a.map((x, i) => x - b[i]);
const mag = a => Math.hypot(...a);
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.reduce((s, x, i) => s + x * b[i], 0) / mag(a) / mag(b)))) * 180 / Math.PI;
const mod = (a, m) => ((a % m) + m) % m;

// String a J-bend flange the way a builder does, by hole NUMBER. Returns [hubIndex, rimIndex].
function lace(code, nf) {
  const out = [];
  if (code.startsWith('cf')) {
    const x = +code.slice(2);
    for (let k = 0; k < nf; k += 3) out.push([k, k], [k + 1, mod(k + 1 - x, nf)], [k + 2, mod(k + 2 + x, nf)]);
  } else for (let i = 0; i < nf; i++) out.push([i, mod(i + (i % 2 ? -1 : 1) * +code, nf)]);
  return out;
}
let lenErr = 0, clrErr = 0, angErr = 0, wheels = 0;
const rnd = (a, b) => a + Math.random() * (b - a);
for (let t = 0; t < 4000; t++) {
  const n = [20, 24, 28, 32, 36, 40, 48][t % 7], nf = n / 2;
  const codes = ['0', '1', '2', '3', '4'].concat(nf % 3 ? [] : ['cf2', 'cf3']).filter(c => +c.replace('cf', '') * 360 / nf <= 90);
  const code = codes[Math.floor(Math.random() * codes.length)];
  const v = V({ erd: rnd(330, 620), n, xL: code, xR: code, wL: rnd(28, 45), wR: rnd(28, 45), dL: rnd(36, 75), dR: rnd(36, 75),
    ho: rnd(-5, 5), ro: rnd(-5, 5), oL: rnd(-5, 5), oR: rnd(-5, 5), sd: rnd(2.3, 2.8) });
  const c = SC.compute(v);
  if (!c.valid) { ok(false, 'sane wheel refused: ' + c.errors); break; }
  for (const [s, sign, w, d, o] of [[c.L, -1, v.wL, v.dL, v.oL], [c.R, 1, v.wR, v.dR, v.oR]]) {
    const step = 360 / nf, flangeZ = sign * w + v.ho, nippleZ = v.ro + sign * o;
    for (const [h, m] of lace(code, nf)) {
      const A = at(d / 2, h * step, flangeZ), B = at(v.erd / 2, m * step, nippleZ), dir = sub(B, A);
      const radial = h === m, g = radial ? s.groups[0] : s.groups[s.groups.length - 1];
      lenErr = Math.max(lenErr, Math.abs(mag(dir) - v.sd / 2 - g.lenGeo));
      angErr = Math.max(angErr, Math.abs(angle(dir, [B[0], B[1], 0]) - g.total),
        Math.abs(angle([dir[0], dir[1], 0], [A[0], A[1], 0]) - g.exit));
      if (radial) continue;
      // nearest head on the same face: odd neighbours, measured to the spoke as a segment
      let best = Infinity;
      for (let k = 1; k < nf; k += 2) {
        const P = at(d / 2, (h + k) * step, flangeZ), AP = sub(P, A), D = [dir[0], dir[1], 0];
        const u = Math.max(0, Math.min(1, (AP[0] * D[0] + AP[1] * D[1]) / (D[0] ** 2 + D[1] ** 2)));
        best = Math.min(best, Math.hypot(AP[0] - u * D[0], AP[1] - u * D[1]));
      }
      // 1x points away from every hole, so its nearest hole is not one it "passes"
      if (g.x >= 2) clrErr = Math.max(clrErr, Math.abs(best - v.headD / 2 - v.sg / 2 - g.clr));
    }
  }
  wheels++;
}
near(lenErr, 0, 1e-9, `lengths match the coordinate model (${wheels} wheels)`);
near(angErr, 0, 1e-5, 'exit and total angles match the coordinate model');
near(clrErr, 0, 1e-9, 'head clearance matches the nearest same-face head');

// every plan fills each rim hole once, and each crossed spoke makes the named crossings
function crossings(plan, r, R) {
  const seg = plan.map(p => [at(r, p.hub, 0), at(R, p.hub + p.off, 0)]);
  const side = (p, q, s) => (q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0]);
  return seg.map(([a, b], i) => seg.filter(([c, d], j) => i !== j && Math.hypot(a[0] - c[0], a[1] - c[1]) > 1e-6 &&
    side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0).length);
}
for (const nf of [10, 12, 14, 16, 18, 20, 24]) for (const code of ['0', '1', '2', '3', '4', 'cf2', 'cf3']) for (const sp of [false, true]) {
  const pat = SC.parsePattern(code);
  if ((pat.type === 'crowsfoot' && (nf % 3 || sp)) || (pat.cross + (sp ? 0.5 : 0)) * 360 / nf > 90) continue;
  const plan = SC.buildPlan(pat, nf, sp);
  const holes = new Set(plan.map(p => mod(Math.round((p.hub + p.off) * nf / 360), nf)));
  ok(holes.size === nf, `${code} on ${nf}${sp ? ' SP' : ''}: ${holes.size} rim holes used`);
  if (pat.type === 'cross') ok(crossings(plan, 25, 300).every(x => x === pat.cross), `${code} on ${nf}${sp ? ' SP' : ''} makes ${pat.cross} crossings`);
}

// 2:1 on an evenly drilled rim, strung by coordinates: two lacings, two lengths
for (const n of [18, 24, 36]) for (const x of [1, 2, 3]) {
  const nf = 2 * n / 3; if (x * 360 / nf > 90) continue;
  const v = V({ n, triplet: true, xL: '0', xR: String(x) }), c = SC.compute(v), got = [];
  const rim = []; for (let i = 0; i < n; i++) if (i % 3 !== 2) rim.push(i * 360 / n);   // every third hole is the light side's
  for (const dir of [1, -1]) {
    const lens = new Set();
    for (let i = 0; i < nf; i++) {
      const hub = i * 360 / nf - 90 / n, s = (i % 2 ? -1 : 1) * dir;    // hub centred between the light side's spokes
      const j = i + s * x, rimDeg = rim[mod(j, nf)] + 360 * Math.floor(j / nf);
      lens.add((mag(sub(at(v.erd / 2, rimDeg, 0), at(v.dR / 2, hub, v.wR))) - v.sd / 2).toFixed(6));
    }
    ok(lens.size === 1, `${n}h 2:1 ${x}x: one length per lacing`);
    got.push(+[...lens][0]);
  }
  got.sort((a, b) => a - b);
  near(c.R.alt[0], got[0], 1e-5, `${n}h 2:1 ${x}x shorter lacing`);
  near(c.R.alt[1], got[1], 1e-5, `${n}h 2:1 ${x}x longer lacing`);
}

// ---- known practice: which crossings lie over the neighbouring head -------
for (const [n, x, clears] of [[24, 2, 1], [24, 3, 0], [28, 3, 1], [32, 3, 1], [32, 4, 0], [36, 3, 1], [36, 4, 0]])
  ok((SC.compute(V({ n, dR: 45, xR: String(x) })).R.clr > 0) === !!clears, `${n}h ${x}x on a 45 mm flange ${clears ? 'clears' : 'overlaps'}`);

// ---- 3. signs, tension, stretch -------------------------------------------
{
  const off = SC.compute(V({ ro: 3 }));
  ok(off.L.len > demo.L.len && off.R.len < demo.R.len, '+rim offset lengthens left, shortens right');
  const rear = SC.compute(V({ oL: 3, oR: -3 }));
  ok(rear.L.tens > demo.L.tens, 'asymmetric rim, holes to the left, evens out a rear wheel');
  const same = SC.compute(V({ ro: -3 }));
  near(same.L.len, rear.L.len, 1e-9, 'ro -3 equals drilling 3 L, -3 R (left)');
  near(same.R.len, rear.R.len, 1e-9, 'ro -3 equals drilling 3 L, -3 R (right)');
  // turning the rim around = mirroring the hub
  const fl = SC.compute(V({ ...SC.flipRim({ oL: 3, oR: -3, ro: 0 }) }));
  const mir = SC.compute(V({ oL: 3, oR: -3, wL: 18, wR: 36, dL: 55, dR: 40.5, xL: '3', xR: '0' }));
  near(fl.R.len, mir.L.len, 1e-9, 'flipRim is a true mirror (right)');
  near(fl.L.len, mir.R.len, 1e-9, 'flipRim is a true mirror (left)');
}
near(demo.R.tens, 100, 1e-9, 'tighter side pinned at 100%');
{
  // lateral forces balance, for 1:1, 2:1 both ways, and crow's foot
  for (const o of [{}, { n: 24, triplet: true, xL: '1' }, { n: 24, triplet: true, heavy: 'L', xL: '3', xR: '1' }, { n: 36, xL: 'cf2' }]) {
    const c = SC.compute(V(o)); ok(c.valid, 'valid: ' + JSON.stringify(o) + c.errors);
    const F = s => s.groups.reduce((a, g) => a + s.tens * g.count * g.f / Math.hypot(g.inPlane, g.f), 0);
    near(F(c.L) / F(c.R), 1, 1e-9, 'lateral balance ' + JSON.stringify(o));
  }
  const h = SC.compute(V({ n: 21, triplet: true, heavy: 'L', xL: '2', xR: '0' }));
  ok(h.valid && h.L.nf === 14 && h.R.nf === 7, '21h 2:1, heavy left: 14 / 7');
}
{
  const wet = SC.compute(V({ stretch: true }));
  near(demo.R.len - wet.R.len, 1078.73 * demo.R.lenGeo / (200000 * Math.PI), 0.001, 'stretch = TL/EA on the tight side');
  ok(demo.L.len - wet.L.len < demo.R.len - wet.R.len, 'lower-tension side stretches less');
}
// drilling strings
ok(JSON.stringify(SC.parseDrill('6.3 L, -6.3 R')) === '{"oL":6.3,"oR":-6.3}' && SC.parseDrill('') === null, 'parseDrill');

// must be refused rather than answered
for (const [why, o] of [['blank ERD', { erd: NaN }], ['blank flange offset', { wR: NaN }], ['zero PCD', { dL: 0 }], ['blank hole', { sd: NaN }],
  ['ERD below PCD', { erd: 40 }], ['flange inboard of rim holes', { ho: 40 }], ['16h 4x', { n: 16, xR: '4' }], ['18h crossed', { n: 18, xR: '2' }],
  ['32h 2:1', { triplet: true }], ['21h 1:1', { n: 21, xR: '0' }], ['24h 2:1 crow\'s foot', { n: 24, triplet: true, xR: 'cf2' }], ["32h crow's foot", { xR: 'cf3' }],
  ['straight-pull without offset', { spStyle: 'sp' }], ['stretch without tension', { stretch: true, tension: NaN }]])
  ok(!SC.compute(V(o)).valid, 'refused: ' + why);
ok(SC.compute(V({ n: 16, xR: '3' })).warnings.length === 1, '16h 3x warned');
ok(SC.compute(V({ n: 24, xR: '3' })).warnings.length === 0, '24h 3x not warned');
ok(SC.compute(V({ n: 18, xR: '0' })).valid, '18h radial is fine');
ok(SC.compute(V({ spStyle: 'sp', xR: '0', sd: NaN })).valid, 'radial straight-pull needs no offset or hole');

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
