'use strict';
const test = require('node:test');
const assert = require('node:assert');
const D = require('../../api/_lib/detective');
const R = require('../../api/_lib/rocks');

const pool = { per_week: 3, rocks: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => ({ id: 'perseverance-1-' + x })) };
const NOW = Date.UTC(2026, 11, 2, 12);       // a Wednesday; the week started Monday 2026-11-30

function memAdapter() {
  let state = null, etag = 0;
  return {
    async read() { return state ? { data: JSON.parse(JSON.stringify(state)), etag: String(etag) } : null; },
    async write(data, e) {
      if ((state === null) !== (e === null) || (e !== null && e !== String(etag))) throw new D.Conflict('etag');
      state = JSON.parse(JSON.stringify(data)); etag++;
    }
  };
}

test('featured rocks rotate weekly through the pool, 3 at a time, and are stable within a week', () => {
  const w = R.weekIndex(NOW);
  assert.strictEqual(R.weekStart(NOW), '2026-11-30');
  assert.strictEqual(R.weekStart(Date.UTC(2026, 11, 6, 23, 59)), '2026-11-30');   // Sunday night: still the same week
  assert.strictEqual(R.weekStart(Date.UTC(2026, 11, 7, 0, 0)), '2026-12-07');      // Monday 00:00 UTC: next week
  const ids = R.featuredIds(pool, NOW);
  assert.strictEqual(ids.length, 3);
  assert.strictEqual(new Set(ids).size, 3);
  assert.deepStrictEqual(R.featuredIds(pool, NOW + 3 * 24 * 3600 * 1000), ids);
  const next = R.featuredIds(pool, NOW + 7 * 24 * 3600 * 1000);
  assert.notDeepStrictEqual(next, ids);
  const seen = new Set();                      // every pool rock gets its turn
  for (let i = 0; i < 7; i++) R.featuredIds(pool, NOW + i * 7 * 24 * 3600 * 1000).forEach((x) => seen.add(x));
  assert.strictEqual(seen.size, 7);
  assert.strictEqual(w, R.weekIndex(NOW));
  assert.deepStrictEqual(R.featuredIds({ per_week: 3, rocks: pool.rocks.slice(0, 2) }, NOW).length, 2);
  assert.deepStrictEqual(R.featuredIds({ rocks: [] }, NOW), []);
});

test('names: 2 to 30 characters, allowed characters, tidy whitespace', () => {
  assert.deepStrictEqual(R.cleanName('  Sir   Pebbles-the 3rd  '), { name: 'Sir Pebbles-the 3rd', key: 'sirpebblesthe3rd' });
  assert.ok(R.cleanName('a').error);
  assert.ok(R.cleanName(' x ').error);
  assert.ok(R.cleanName('ab').name);
  assert.ok(R.cleanName('x'.repeat(30).replace(/(.)\1{4,}/g, 'xxyy').padEnd(30, 'abc').slice(0, 30)).name);
  assert.ok(R.cleanName('Abcdefghij Abcdefghij Abcdefghij').error);       // 32 chars
  assert.ok(R.cleanName('Abcdefghij Abcdefghij Abcde').name);
  assert.ok(R.cleanName(42).error);
  assert.ok(R.cleanName(null).error);
  assert.ok(R.cleanName('<script>').error);
  assert.ok(R.cleanName('rock.com').error);                                // no dots: no links
  assert.ok(R.cleanName('me@rock').error);
  assert.ok(R.cleanName('😀😀').error);
  assert.ok(R.cleanName('Камень').error);                                  // Latin script only, so the filter can see everything
  assert.ok(R.cleanName('12345').error);
  assert.ok(R.cleanName('Call 0412345678').error);
  assert.ok(R.cleanName('aaaaaaaa').error);
  assert.ok(R.cleanName('Crème Brûlée').name);
  assert.strictEqual(R.cleanName('Crème Brûlée').key, 'cremebrulee');
});

test('filter blocks slurs and profanity incl. disguised spellings, without blocking harmless words', () => {
  const bad = ['fuck', 'F u c k', 'fuuuuck rock', 'sh1t', 'b!tch', 'a$$', 'ass', 'Ass!', 'big a s s', 'what a cunt', 'N1gger', 'faggot', 'retard rock',
    'Hitler rock', 'nazi stone', 'DICK', 'dick head', 'c0ck', 'p0rn', 'Kys', 'Kike', 'rape', 'sexy rock', 'whore', 'slut'];
  bad.forEach((n) => assert.ok(R.cleanName(n).error, 'should block: ' + n));
  const good = ['Assyrian Nose', 'Classic Rock', 'Grape Jelly', 'Peacock', 'Scunthorpe Slab'.replace('Scunthorpe', 'Scone'), 'Swank', 'Cocktail', 'Hello Kitty', 'Pebbles',
    'Bob the Boulder', 'Mr Bumpy', 'Cumulus', 'Titan', 'Hell on Wheels', 'Damn Fine Rock', 'Sassy', 'Passage', 'Mass Effect', 'Analysis', 'Therapist', 'Pedometer', 'Shiitake', 'Document',
    'Sir Rocksalot', 'Lil Crumpet', 'Ledge-endary', 'Marsha Mellow'];
  good.forEach((n) => assert.ok(R.cleanName(n).name, 'should allow: ' + n + ' -> ' + JSON.stringify(R.cleanName(n))));
  // the extra list in data/rocks/moderation.json
  assert.ok(R.cleanName('Voldemort Rock', { blocked_terms: ['voldemort'] }).error);
  assert.ok(R.cleanName('Volde-mort', { blocked_terms: ['voldemort'] }).error);
  assert.ok(R.cleanName('Voldemort Rock', { blocked_terms: ['vo'] }).name);        // terms under 3 letters are ignored
});

test('hidden list hides a name everywhere or on one rock, and stops it being suggested again', () => {
  const mod = { hidden: ['sirpebbles', 'perseverance-1-a::bumpy'] };
  assert.ok(R.cleanName('Sir Pebbles', mod).error);
  assert.ok(R.cleanName('Bumpy', mod).name);               // only hidden on rock a
  const store = { v: 1, rocks: { 'perseverance-1-a': { names: { sirpebbles: { n: 'Sir Pebbles', u: 9 }, bumpy: { n: 'Bumpy', u: 3 }, lumpy: { n: 'Lumpy', u: 3 } } },
    'perseverance-1-b': { names: { bumpy: { n: 'Bumpy', u: 1 } } }, 'not-in-pool': { names: { x: { n: 'X', u: 5 } } } } };
  const l = R.listing(store, pool, mod, NOW);
  assert.deepStrictEqual(l.rocks['perseverance-1-a'].map((n) => n.name), ['Lumpy']);
  assert.deepStrictEqual(l.rocks['perseverance-1-b'].map((n) => n.name), ['Bumpy']);
  assert.ok(!('not-in-pool' in l.rocks));
  assert.strictEqual(l.week, '2026-11-30');
  assert.strictEqual(l.featured.length, 3);
  // a filter update also hides old names that no longer pass
  const l2 = R.listing(store, pool, { hidden: [], blocked_terms: ['lumpy'] }, NOW);
  assert.ok(!l2.rocks['perseverance-1-a'].some((n) => n.name === 'Lumpy'));
});

test('suggest creates a name with one vote; the same name again upvotes it; upvote by key', async () => {
  const a = memAdapter();
  const c = R.cleanName('Sir Pebbles');
  let r = await R.suggest(a, 'perseverance-1-a', c.name, c.key);
  assert.deepStrictEqual([r.created, r.votes], [true, 1]);
  r = await R.suggest(a, 'perseverance-1-a', 'SIR PEBBLES', R.cleanName('SIR PEBBLES').key);
  assert.deepStrictEqual([r.created, r.votes, r.name], [false, 2, 'Sir Pebbles']);
  r = await R.upvote(a, 'perseverance-1-a', c.key);
  assert.strictEqual(r.votes, 3);
  assert.ok((await R.upvote(a, 'perseverance-1-a', 'nope')).error);
  assert.ok((await R.upvote(a, 'perseverance-1-b', c.key)).error);
  const l = R.listing(await R.readStore(a), pool, {}, NOW);
  assert.deepStrictEqual(l.rocks['perseverance-1-a'], [{ key: 'sirpebbles', name: 'Sir Pebbles', votes: 3 }]);
});

test('concurrent upvotes are not lost; a rock holds at most 40 names', async () => {
  const a = memAdapter();
  await R.suggest(a, 'perseverance-1-a', 'Base', 'base');
  await Promise.all(Array.from({ length: 10 }, () => R.upvote(a, 'perseverance-1-a', 'base')));
  assert.strictEqual((await R.readStore(a)).rocks['perseverance-1-a'].names.base.u, 11);
  for (let i = 0; i < 39; i++) await R.suggest(a, 'perseverance-1-a', 'Name ' + 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKL'[i], 'name' + i);
  assert.ok((await R.suggest(a, 'perseverance-1-a', 'One More', 'onemore')).error);
});

test('rate limits per IP hash, one upvote per name per visitor, the IP itself is never kept', () => {
  R.resetLimits();
  const h = R.ipHash('1.2.3.4');
  assert.strictEqual(h, R.ipHash('1.2.3.4'));
  assert.notStrictEqual(h, R.ipHash('5.6.7.8'));
  assert.ok(!h.includes('1.2.3.4') && /^[0-9a-f]{16}$/.test(h));
  const t = 1e9;
  for (let n = 0; n < R.SUGGEST_MAX; n++) assert.strictEqual(R.rateLimited('suggest', h, t + n), false);
  assert.strictEqual(R.rateLimited('suggest', h, t + 10), true);
  assert.strictEqual(R.rateLimited('upvote', h, t + 10), false);           // separate budget
  assert.strictEqual(R.rateLimited('suggest', R.ipHash('5.6.7.8'), t + 10), false);
  assert.strictEqual(R.rateLimited('suggest', h, t + 11 * 60 * 1000), false);
  for (let n = 0; n < R.UPVOTE_MAX; n++) R.rateLimited('upvote', h, t + 20 * 60 * 1000);
  assert.strictEqual(R.rateLimited('upvote', h, t + 20 * 60 * 1000 + 1), true);
  assert.strictEqual(R.alreadyVoted(h, 'r', 'k', t), false);
  assert.strictEqual(R.alreadyVoted(h, 'r', 'k', t + 1000), true);
  assert.strictEqual(R.alreadyVoted(h, 'r', 'k2', t + 1000), false);
  assert.strictEqual(R.alreadyVoted(R.ipHash('5.6.7.8'), 'r', 'k', t + 1000), false);
  assert.strictEqual(R.alreadyVoted(h, 'r', 'k', t + 25 * 3600 * 1000), false);
});

/* ---- the HTTP handler, with a fake Blob store and the pool served from the "site" ---- */
function fakeRes() {
  const r = { headers: {}, statusCode: 0, body: '', setHeader(k, v) { r.headers[k.toLowerCase()] = v; }, end(b) { r.body = b || ''; } };
  return r;
}
async function call(handler, method, body, headers) {
  const res = fakeRes();
  await handler({ method, headers: Object.assign({ 'x-real-ip': '9.9.9.9' }, headers || {}), body, url: '/api/rocks' }, res);
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null, res };
}

test('/api/rocks handler: list, suggest, upvote, limits, moderation, origin and unavailable store', async (t) => {
  R.resetCache(); R.resetLimits();
  const realFetch = global.fetch;
  const week = R.featuredIds(pool);
  global.fetch = async (url) => {
    if (String(url).endsWith('/data/rocks/rocks.json')) return { ok: true, json: async () => pool };
    if (String(url).endsWith('/data/rocks/moderation.json')) return { ok: true, json: async () => ({ hidden: ['hiddenone'], blocked_terms: [] }) };
    return { ok: false, status: 404 };
  };
  const mem = memAdapter();
  const origBlob = D.blobAdapter;
  D.blobAdapter = () => mem;                 // R.blobAdapter calls D.blobAdapter at use time
  const savedToken = process.env.BLOB_READ_WRITE_TOKEN;
  process.env.BLOB_READ_WRITE_TOKEN = 'test';
  t.after(() => { global.fetch = realFetch; D.blobAdapter = origBlob; if (savedToken === undefined) delete process.env.BLOB_READ_WRITE_TOKEN; else process.env.BLOB_READ_WRITE_TOKEN = savedToken; R.resetCache(); R.resetLimits(); });
  delete require.cache[require.resolve('../../api/rocks')];
  const handler = require('../../api/rocks');

  let r = await call(handler, 'GET');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual([r.json.ok, r.json.writable, r.json.featured], [true, true, week]);
  assert.deepStrictEqual(r.json.rocks, {});

  r = await call(handler, 'POST', { action: 'suggest', id: week[0], name: 'Sir Pebbles' });
  assert.deepStrictEqual([r.status, r.json.status, r.json.votes, r.json.key], [200, 'created', 1, 'sirpebbles']);
  r = await call(handler, 'POST', { action: 'suggest', id: week[0], name: 'sir pebbles' });
  assert.strictEqual(r.status, 409);                                       // same visitor backing the same name twice
  r = await call(handler, 'POST', { action: 'upvote', id: week[0], key: 'sirpebbles' }, { 'x-real-ip': '8.8.8.8' });
  assert.deepStrictEqual([r.status, r.json.votes], [200, 2]);
  r = await call(handler, 'POST', { action: 'upvote', id: week[0], key: 'sirpebbles' }, { 'x-real-ip': '8.8.8.8' });
  assert.strictEqual(r.status, 409);
  r = await call(handler, 'POST', { action: 'upvote', id: week[0], key: 'nobody' }, { 'x-real-ip': '7.7.7.7' });
  assert.strictEqual(r.status, 400);
  r = await call(handler, 'GET');
  assert.deepStrictEqual(r.json.rocks[week[0]], [{ key: 'sirpebbles', name: 'Sir Pebbles', votes: 2 }]);
  assert.ok(!JSON.stringify(mem.read ? await mem.read() : '').match(/9\.9\.9\.9|8\.8\.8\.8/));   // no IPs in the store

  r = await call(handler, 'POST', { action: 'suggest', id: week[0], name: 'Hidden One' }, { 'x-real-ip': '6.6.6.6' });
  assert.strictEqual(r.status, 400);                                       // moderation list
  r = await call(handler, 'POST', { action: 'suggest', id: week[0], name: 'shit rock' }, { 'x-real-ip': '6.6.6.6' });
  assert.strictEqual(r.status, 400);
  assert.ok(!/shit/.test(JSON.stringify(r.json)));                         // the bad word is not echoed back
  r = await call(handler, 'POST', { action: 'suggest', id: week[0], name: 'x' }, { 'x-real-ip': '6.6.6.6' });
  assert.strictEqual(r.status, 400);
  const notFeatured = pool.rocks.map((x) => x.id).find((x) => week.indexOf(x) < 0);
  r = await call(handler, 'POST', { action: 'suggest', id: notFeatured, name: 'Late Name' }, { 'x-real-ip': '6.6.6.6' });
  assert.strictEqual(r.status, 400);                                       // only this week's rocks take new names
  r = await call(handler, 'POST', { action: 'suggest', id: 'nope', name: 'Late Name' }, { 'x-real-ip': '6.6.6.6' });
  assert.strictEqual(r.status, 400);
  r = await call(handler, 'POST', { action: 'bogus' }, { 'x-real-ip': '6.6.6.6' });
  assert.strictEqual(r.status, 400);
  r = await call(handler, 'POST', { action: 'suggest', id: week[0], name: 'Fine Name' }, { origin: 'https://evil.example' });
  assert.strictEqual(r.status, 403);
  r = await call(handler, 'POST', { action: 'suggest', id: week[0], name: 'y'.repeat(500) }, { 'x-real-ip': '6.6.6.6' });
  assert.strictEqual(r.status, 413);
  r = await call(handler, 'PUT');
  assert.strictEqual(r.status, 405);

  R.resetLimits();
  for (let n = 0; n < R.SUGGEST_MAX; n++) r = await call(handler, 'POST', { action: 'suggest', id: week[1], name: 'Name ' + String.fromCharCode(65 + n) + String.fromCharCode(97 + n) }, { 'x-real-ip': '5.5.5.5' });
  assert.strictEqual(r.status, 200);
  r = await call(handler, 'POST', { action: 'suggest', id: week[1], name: 'Name Zz' }, { 'x-real-ip': '5.5.5.5' });
  assert.strictEqual(r.status, 429);
  assert.ok(r.res.headers['retry-after']);

  delete process.env.BLOB_READ_WRITE_TOKEN;                                // store not connected: reading still works, writing says so
  r = await call(handler, 'GET');
  assert.deepStrictEqual([r.status, r.json.writable], [200, false]);
  r = await call(handler, 'POST', { action: 'suggest', id: week[0], name: 'Fine Name' }, { 'x-real-ip': '4.4.4.4' });
  assert.strictEqual(r.status, 503);
});

test('hidden names are physically dropped from storage on the next write attempt, even a rejected one', async () => {
  const a = memAdapter();
  await R.suggest(a, 'perseverance-1-a', 'Test Entry', 'testentry');
  await R.suggest(a, 'perseverance-1-b', 'Keep Me', 'keepme');
  await R.suggest(a, 'perseverance-1-a', 'Also Keep', 'alsokeep');
  const mod = { hidden: ['testentry'], blocked_terms: [] };
  assert.ok(R.listing(await R.readStore(a), pool, mod, NOW).rocks['perseverance-1-a'].every((n) => n.key !== 'testentry'));   // hidden at once
  assert.ok((await R.readStore(a)).rocks['perseverance-1-a'].names.testentry);                                                   // but still stored
  const r = await R.upvote(a, 'perseverance-1-a', 'testentry', mod);                                                            // refused ...
  assert.ok(r.error);
  const names = (await R.readStore(a)).rocks['perseverance-1-a'].names;                                                          // ... yet it cleaned up
  assert.deepStrictEqual(Object.keys(names).sort(), ['alsokeep']);
  assert.ok((await R.readStore(a)).rocks['perseverance-1-b'].names.keepme);
  // a rock left with no names disappears; a name the filter now refuses goes too; with nothing to prune nothing is written
  await R.suggest(a, 'perseverance-1-c', 'Gone Soon', 'gonesoon');
  await R.upvote(a, 'perseverance-1-c', 'nobody', { hidden: ['perseverance-1-c::gonesoon'] });
  assert.ok(!('perseverance-1-c' in (await R.readStore(a)).rocks));
  await R.suggest(a, 'perseverance-1-a', 'Voldemort Rock', 'voldemortrock');
  await R.upvote(a, 'perseverance-1-a', 'nobody', { hidden: [], blocked_terms: ['voldemort'] });
  assert.ok(!('voldemortrock' in (await R.readStore(a)).rocks['perseverance-1-a'].names));
  let writes = 0;
  const counting = { read: a.read, write: async (d, e) => { writes++; return a.write(d, e); } };
  await R.upvote(counting, 'perseverance-1-a', 'nobody', { hidden: ['zzz'] });
  assert.strictEqual(writes, 0);
});
