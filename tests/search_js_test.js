// Run: node tests/search_js_test.js  — verifies assets/search.js matches the Python stemmer and ranks sensibly.
const assert = require('assert');
const path = require('path');
const S = require(path.join(__dirname, '..', 'assets', 'search.js'));
const v = require('./fixtures/stem_vectors.json');
v.stem.forEach(([w, e]) => assert.strictEqual(S.stem(w), e, 'stem ' + w));
v.tokenize.forEach(([t, e]) => assert.strictEqual(S.tokenize(t).join(' '), e, 'tokenize ' + t));
const docs = [
  { i: 'a', s: 1, t: 'layer rock', x: 'flat layer rock slab', k: 'navigation camera' },
  { i: 'b', s: 2, t: 'whirlwind sky', x: 'tall whirlwind of dust', k: 'mastcam' },
  { i: 'c', s: 3, t: 'ingenuity helicopter', x: 'ingenuity on the ground', k: 'camera' },
  { i: 'd', s: 4, t: 'wheel track', x: 'wheel track in sand', k: 'hazard camera' },
];
const ids = (q) => S.search(docs, q).results.map(r => r.doc.i);
assert.deepStrictEqual(ids('layered rocks'), ['a']);
assert.deepStrictEqual(ids('dust devils'), ['b']);        // synonym: dust devil -> whirlwind
assert.deepStrictEqual(ids('the helicopter'), ['c']);
assert.deepStrictEqual(ids('wheel tracks'), ['d']);
assert.deepStrictEqual(ids('layered sky').sort(), ['a', 'b']); // partial fallback
assert.strictEqual(S.search(docs, 'layered sky').partial, true);
assert.deepStrictEqual(ids('zzzz'), []);
assert.deepStrictEqual(ids('the'), []);
const stems = S.highlightStems(S.parseQuery('layered rocks'));
assert.ok(S.highlightPieces('Layered Rocks here', stems).filter(p => p.hit).length === 2);
console.log('search.js OK');
