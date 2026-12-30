/* Tests for bench.js: merge rules, import, input parsing. Run with: npm test */
const store = {};
global.localStorage = { getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = v; } };
const B = require('../bench.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('  ✗ ' + m); } };
const bench = (rims, deleted) => ({ rims, hubs: [], deleted: deleted || {} });
const rim = (id, erd, u, src) => ({ id, src: src || 'you', u, mfg: 'M', model: 'X', iso: 622, erd });
const erds = b => b.rims.map(r => r.erd).join();

// merge
ok(erds(B.merge(bench([rim('a', 590, 20)]), bench([rim('a', 600, 10)]))) === '590', 'newer local edit beats the server');
ok(erds(B.merge(bench([rim('a', 600, 10)]), bench([rim('a', 590, 20)]))) === '590', 'newer server edit beats a stale tab');
ok(erds(B.merge(bench([], { a: 20 }), bench([rim('a', 600, 10)]))) === '', 'a deletion is not undone by the server copy');
ok(erds(B.merge(bench([rim('a', 600, 10)]), bench([], { a: 20 }))) === '', 'a deletion elsewhere reaches this device');
ok(erds(B.merge(bench([rim('a', 580, 30)]), bench([], { a: 20 }))) === '580', 'an edit made after a deletion keeps the item');
ok(erds(B.merge(bench([rim('a', 600, 1, 'fs')]), bench([rim('b', 600, 1, 'fs')]))) === '600', 'the same catalogue part from two devices is kept once');
ok(B.merge(bench([rim('a', 600, 1, 'fs')]), bench([rim('b', 598, 1, 'fs')])).rims.length === 2, 'catalogue variants with different dimensions are both kept');

// import
B.save(bench([])); B.addRim({ mfg: 'M', model: 'X', iso: 622, erd: 600 });
B.importJSON(B.exportJSON(), 'merge');
ok(B.load().rims.length === 1, 'merging your own export adds nothing');
B.importJSON(JSON.stringify({ rims: [{ id: 'z"><img src=x>', mfg: 'E', erd: '602,3', evil: 1 }, rim('q', 1, 1), rim('q', 2, 1)], hubs: [] }), 'replace');
const r = B.load().rims;
ok(/^[\w-]+$/.test(r[0].id) && !('evil' in r[0]) && r[0].erd === 602.3, 'import replaces unsafe ids, drops unknown fields, reads numbers');
ok(r[1].id !== r[2].id, 'duplicate ids are separated');
{ const old = JSON.stringify(B.load()); let threw = false; try { B.importJSON('{"rims":1}'); } catch (e) { threw = true; } ok(threw && JSON.stringify(B.load()) === old, 'bad JSON changes nothing'); }

// numbers
ok(B.num('602,3') === 602.3 && B.num('.5') === 0.5 && B.num('\u22122.5') === -2.5 && B.num('12abc') === null && B.num('') === null && B.num(0) === 0, 'num');

// picking a hub leaves nothing behind
ok(JSON.stringify(B.hubFields({ flangeOffL: 0, flangeOffR: 20, flangeDiaL: null, flangeDiaR: 58 })) ===
  JSON.stringify({ wL: '', wR: '20', dL: '', dR: '58', ho: '0', spStyle: 'jbend', spL: '', spR: '' }), 'missing and zero dimensions go in blank');
console.log(`${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
