/*
 * spokecalc.js — the pure spoke-length math, with no DOM.
 * Shared by index.html (the calculator UI) and tests/spoke.test.cjs.
 * Loadable as a browser global (window.SpokeCalc) or a Node module (require).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SpokeCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  "use strict";

  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const E_STEEL = 200000;   // N/mm^2, Young's modulus for stainless spokes
  const KGF = 9.80665;      // N per kgf

  // A pattern is fully described, for spoke-length purposes, by the crossings it
  // uses. parsePattern turns a UI code ("3", "cf2", ...) into {type, cross}.
  function parsePattern(code) {
    code = String(code);
    if (code[0] === 'c' && code[1] === 'f') return { type: 'crowsfoot', cross: parseInt(code.slice(2)) || 2 };
    return { type: 'cross', cross: Math.max(0, parseInt(code) || 0) };
  }
  function patternLabel(pat) {
    if (pat.type === 'crowsfoot') return "crow's foot " + pat.cross + '×';
    return pat.cross === 0 ? 'radial' : pat.cross + '-cross';
  }

  // On a crossed straight-pull hub the PCD is taken where each pair of spokes crosses
  // at the hub. That point sits midway between two rim holes, and the crossing there is
  // not counted, so the spoke travels an extra half cross.
  const isSP = v => v.spStyle === 'sp';
  const effCross = (v, x) => (isSP(v) && x > 0) ? x + 0.5 : x;

  // core spoke geometry for one side.
  // w: center-to-flange, d: flange PCD, x: crosses, sign: -1 left / +1 right,
  // nf: number of spokes on THIS flange (= total/2 normally; differs for 2:1),
  // dTheta: extra hub-to-rim angle in degrees (2:1 on an evenly drilled rim).
  function side(v, w, d, x, sign, nf, dTheta) {
    const R = v.erd / 2;                 // rim spoke-bed radius
    const r = d / 2;                     // flange spoke-hole radius
    const theta = effCross(v, x) * 360 / nf + (dTheta || 0);  // deg at the axle, hub hole -> rim hole
    const th = theta * D2R;
    // axial run flange -> nipple, signed: positive means the flange is outboard of its
    // nipple. Hub offset shifts the hub toward + (right); per-side drilling offset moves
    // this side's nipple outward; rim offset shifts the whole spoke bed toward + (right).
    const o = (sign < 0) ? (v.oL || 0) : (v.oR || 0);
    const f = w + sign * (v.ho || 0) - o - sign * (v.ro || 0);
    const inPlane = Math.sqrt(R * R + r * r - 2 * R * r * Math.cos(th)); // chord in wheel plane
    // J-bend: the elbow bears on the outer edge of the hole (subtract ½ hole).
    // Straight-pull: add the hub's spoke offset, crossing point -> head seat (signed).
    const seat = isSP(v) ? (x > 0 ? ((sign < 0 ? v.spL : v.spR) || 0) : 0) : -v.sd / 2;
    const lenGeo = Math.sqrt(inPlane * inPlane + f * f) + seat;  // stretch applied later, per side
    const brace = Math.atan2(f, inPlane) * R2D;
    // off-radial at hub: 90 = tangential, > 90 = laced past tangential
    const ex = Math.atan2(R * Math.sin(th), R * Math.cos(th) - r);
    const exit = ex * R2D;
    // off-radial at rim, side view
    const wrap = Math.atan2(r * Math.sin(th), R - r * Math.cos(th)) * R2D;
    // total nipple misalignment: combine the in-plane wrap with the edge-on bracing
    const total = Math.acos(Math.cos(wrap * D2R) * Math.cos(brace * D2R)) * R2D;
    // ---- spoke head clearance ----
    // Heads alternate faces, so a spoke lying on one face of the flange passes the head
    // of the next hole AHEAD of it (the way it leans), which sits on that same face.
    // gapLine: in-plane distance from that hole's centre to this spoke's centreline.
    const phi = (360 / nf) * D2R;        // angular hole spacing on the flange
    const gapLine = Math.abs(r * Math.sin(phi) * Math.cos(ex) + r * (1 - Math.cos(phi)) * Math.sin(ex));
    // not applicable to straight-pull (heads sit in the hub) or well past tangential
    const clr = (isSP(v) || theta - (dTheta || 0) > 90.001) ? NaN : gapLine - v.headD / 2 - v.sg / 2;
    return { R, r, theta, th, f, inPlane, lenGeo, len: lenGeo, brace, exit, wrap, total, gapLine, clr, x, nf };
  }

  // spoke groups (each its own length); crow's foot = radial + crossed
  function sideGroups(v, w, d, pat, sign, nf, heavy) {
    const defs = (pat.type === 'crowsfoot')
      ? [{ label: 'radial', cross: 0, count: nf / 3 },
         { label: pat.cross + '×', cross: pat.cross, count: 2 * nf / 3 }]
      : [{ label: pat.cross === 0 ? 'radial' : pat.cross + '×', cross: pat.cross, count: nf }];
    return defs.map(g => {
      const s = Object.assign(side(v, w, d, g.cross, sign, nf), { label: g.label, count: g.count });
      // 2:1 on an evenly drilled rim: the double side's holes come in pairs, each a
      // quarter of a rim-hole pitch (90/n deg) off even spacing. Crossed spokes are all
      // shorter or all longer, depending on which hole of the pair they run to.
      if (heavy && g.cross > 0) {
        const q = 90 / v.n;
        const a = side(v, w, d, g.cross, sign, nf, -q), b = side(v, w, d, g.cross, sign, nf, q);
        s.altGeo = [a.lenGeo, b.lenGeo];
        s.clr = Math.min(a.clr, b.clr);
      }
      return s;
    });
  }

  // Per-spoke drawing plan: hub-hole angle and the rim-hole offset from it, in degrees.
  function buildPlan(pat, nf, sp) {
    const plan = [], step = 360 / nf, cd = pat.cross * step;
    for (let i = 0; i < nf; i++) {
      if (pat.type === 'crowsfoot') {
        // the two flanking spokes lean inward and cross over the radial one
        const m = i % 3;
        plan.push({ hub: i * step, off: m === 0 ? 0 : (m === 1 ? -cd : cd) });
      } else if (sp && pat.cross > 0) {
        // straight-pull: spokes leave in pairs from a shared crossing point
        const s = (i % 2 === 0) ? 1 : -1;
        plan.push({ hub: (i + s / 2) * step, off: s * (cd + step / 2) });
      } else {
        plan.push({ hub: i * step, off: (i % 2 === 0 ? cd : -cd) });
      }
    }
    return plan;
  }

  // Anything that makes a length meaningless. The UI shows no numbers while one stands.
  const NAMES = { erd: 'ERD', wL: 'left centre-to-flange', wR: 'right centre-to-flange',
                  dL: 'left flange PCD', dR: 'right flange PCD', sd: 'spoke-hole diameter' };
  function check(v, sides) {
    const errors = [], warnings = [];
    const need = ['erd', 'wL', 'wR', 'dL', 'dR'].concat(isSP(v) ? [] : ['sd']);
    const blank = need.filter(k => !Number.isFinite(v[k]) || (v[k] <= 0 && (k === 'erd' || k[0] === 'd')));
    if (blank.length) errors.push('Enter ' + blank.map(k => NAMES[k]).join(', ') + '.');
    if (v.sd < 0) errors.push("Spoke-hole diameter can't be negative.");
    if (v.triplet ? v.n % 3 !== 0 : v.n % 2 !== 0)
      errors.push(v.triplet ? '2:1 needs a spoke count divisible by 3: 18, 21, 24, 27, 36.'
                            : `${v.n} spokes only divides 2:1; turn on 2:1 lacing.`);
    if (errors.length) return { errors, warnings };

    for (const [name, s, pat, spOff] of sides) {
      const { nf } = s;
      if (s.R <= s.r) { errors.push(`${name}: flange PCD is larger than the ERD.`); continue; }
      if (s.f <= 0) errors.push(`${name}: the offsets put the flange inboard of its rim holes.`);
      if (pat.type === 'crowsfoot') {
        if (v.triplet || nf % 3 !== 0) errors.push(`${name}: crow's foot needs an even split with spokes per side divisible by 3: 18, 24, 36 or 48 spokes.`);
        else if (isSP(v)) errors.push(`${name}: crow's foot isn't available for straight-pull.`);
      } else if (pat.cross > 0 && nf % 2 !== 0) {
        errors.push(`${name}: ${nf} spokes on a flange can only be laced radially.`);
      }
      if (isSP(v) && pat.cross > 0 && !Number.isFinite(spOff))
        errors.push(`${name}: crossed straight-pull needs the hub maker's spoke offset.`);
      if (s.theta >= 180) errors.push(`${name}: ${pat.cross}× is impossible with ${nf} spokes on the flange.`);
      else if (s.theta > 90.001) warnings.push(`${name}: ${pat.cross}× runs well past tangential with ${nf} spokes on the flange. Use fewer crosses.`);
    }
    return { errors, warnings };
  }

  function compute(v) {
    // 2:1 "triplet": the heavy side carries twice the spokes of the other. Normally the
    // drive side on a rear wheel, the rotor side on a front disc.
    const triplet = !!v.triplet, heavyL = triplet && v.heavy === 'L', heavyR = triplet && !heavyL;
    const share = heavy => !triplet ? v.n / 2 : (heavy ? 2 * v.n / 3 : v.n / 3);
    const nfL = share(heavyL), nfR = share(heavyR);

    const buildSide = (w, d, code, sign, nf, heavy) => {
      const pat = parsePattern(code);
      const groups = sideGroups(v, w, d, pat, sign, nf, heavy);
      // the crossed group drives the angle rows, clearance & diagrams
      const s = Object.assign({}, groups[groups.length - 1]);
      s.groups = groups; s.pattern = pat; s.nf = nf;
      s.label = patternLabel(pat); s.plan = buildPlan(pat, nf, isSP(v));
      return s;
    };
    const L = buildSide(v.wL, v.dL, v.xL, -1, nfL, heavyL);
    const Rt = buildSide(v.wR, v.dR, v.xR, +1, nfR, heavyR);
    const { errors, warnings } = check(v, [['Left', L, L.pattern, v.spL], ['Right', Rt, Rt.pattern, v.spR]]);

    // Tension balance: the lateral force components must cancel, so (count * T * sin
    // bracing) is equal on both sides -> per-spoke tension ∝ 1/(count * sin bracing).
    // With equal counts this is the usual 1/sin; for 2:1 the heavy side runs slacker.
    const lateral = s => Math.max(1e-6, s.groups.reduce((a, g) => a + g.count * Math.sin(g.brace * D2R), 0));
    const invL = 1 / lateral(L), invR = 1 / lateral(Rt), mx = Math.max(invL, invR);
    L.tens = 100 * invL / mx;
    Rt.tens = 100 * invR / mx;
    // spoke-stretch compensation (optional): v.tension is the tighter side's tension; each
    // side stretches by its own share of it. dL = T*L/(E*A), with the centre gauge for A.
    const areaC = Math.PI * (v.sgc / 2) * (v.sgc / 2);
    if (v.stretch && !(v.tension > 0 && areaC > 0)) errors.push('Stretch compensation needs a build tension and a centre gauge.');
    [L, Rt].forEach(s => {
      const strain = (v.stretch && v.tension > 0 && areaC > 0)
        ? v.tension * (s.tens / 100) * KGF / (E_STEEL * areaC) : 0;
      s.groups.forEach(g => {
        g.stretchDelta = g.lenGeo * strain;
        g.len = g.lenGeo - g.stretchDelta;
        if (g.altGeo) g.alt = g.altGeo.map(l => l * (1 - strain));
      });
      const prim = s.groups[s.groups.length - 1];
      s.len = prim.len; s.stretchDelta = prim.stretchDelta; s.alt = prim.alt;
    });
    return { L, R: Rt, valid: !errors.length, errors, warnings, triplet };
  }

  // Mirror a rim left-for-right (asymmetric rim turned around in the wheel).
  function flipRim(o) { return { oL: o.oR || 0, oR: o.oL || 0, ro: -(o.ro || 0) || 0 }; }

  // "6.3 L, -6.3 R" -> {oL:6.3, oR:-6.3}; '' -> null
  function parseDrill(s) {
    const d = {};
    for (const m of String(s || '').matchAll(/([-\u2212]?\d+(?:\.\d+)?)\s*([LR])/gi))
      d[m[2].toUpperCase()] = parseFloat(m[1].replace('\u2212', '-'));
    return (d.L === undefined && d.R === undefined) ? null : { oL: d.L || 0, oR: d.R || 0 };
  }

  return { D2R, R2D, E_STEEL, KGF, parsePattern, patternLabel, side, sideGroups, buildPlan, compute, flipRim, parseDrill };
});
