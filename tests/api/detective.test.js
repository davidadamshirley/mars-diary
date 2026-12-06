'use strict';
const test = require('node:test');
const assert = require('node:assert');
const D = require('../../api/_lib/detective');

const odd = { items: [{ id: 'perseverance-1-A', rover: 'perseverance', sol: 1, grok_score: 8, grok_flagged: true, grok_reason: 'Odd, "pitted" rock', description: 'x' },
                      { id: 'curiosity-2-B', grok_score: 7, grok_flagged: true, grok_reason: '=SUM(1)' }],
              tags: ['rock shape', 'layers'], license: 'CC-BY-4.0', flag_min: 6 };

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

test('parseVote validates id, vote and tags', () => {
  assert.deepStrictEqual(D.parseVote({ id: 'curiosity-2-B', vote: 'rock', tags: ['layers', 'layers'] }, odd), { id: 'curiosity-2-B', vote: 'rock', tags: ['layers'] });
  assert.ok(D.parseVote({ id: 'nope', vote: 'rock' }, odd).error);
  assert.ok(D.parseVote({ id: 'curiosity-2-B', vote: 'meh' }, odd).error);
  assert.ok(D.parseVote({ id: 'curiosity-2-B', vote: 'rock', tags: ['<script>'] }, odd).error);
  assert.ok(D.parseVote({ id: 'curiosity-2-B', vote: 'rock', tags: ['layers', 'rock shape', 'layers', 'x'] }, odd).error);
  assert.ok(D.parseVote(null, odd).error);
});

test('concurrent votes are not lost (etag retry)', async () => {
  const a = memAdapter();
  await Promise.all(Array.from({ length: 12 }, (_, n) => D.applyVote(a, 'perseverance-1-A', n % 3 ? 'interesting' : 'rock', n % 2 ? ['layers'] : [])));
  const c = D.countsOf((await D.readVotes(a)).images['perseverance-1-A']);
  assert.strictEqual(c.interesting + c.rock, 12);
  assert.strictEqual(c.rock, 4);
  assert.strictEqual(c.tags.layers, 6);
});

test('rate limiter blocks the 21st vote in a window and recovers', () => {
  const t = 1e9;
  for (let n = 0; n < 20; n++) assert.strictEqual(D.rateLimited('1.2.3.4', t + n), false);
  assert.strictEqual(D.rateLimited('1.2.3.4', t + 21), true);
  assert.strictEqual(D.rateLimited('5.6.7.8', t + 21), false);
  assert.strictEqual(D.rateLimited('1.2.3.4', t + 11 * 60 * 1000), false);
});

test('dataset csv escapes quotes and formula starts, json carries votes and licence', async () => {
  const a = memAdapter();
  await D.applyVote(a, 'curiosity-2-B', 'interesting', ['layers']);
  const votes = await D.readVotes(a);
  const csv = D.datasetCsv(odd, votes);
  const lines = csv.trim().split('\n');
  assert.ok(lines[0].startsWith('id,rover,sol') && lines[0].includes('tag_rock_shape,tag_layers'));
  assert.ok(csv.includes('"Odd, ""pitted"" rock"'));
  assert.ok(csv.includes("'=SUM(1)"));
  const j = D.datasetJson(odd, votes, 'now');
  assert.strictEqual(j.license, 'CC-BY-4.0');
  assert.deepStrictEqual(j.items[1].votes, { interesting: 1, just_a_rock: 0, total: 1, tags: { layers: 1 } });
  assert.strictEqual(j.items[0].votes.total, 0);
});

test('clientIp prefers x-real-ip', () => {
  assert.strictEqual(D.clientIp({ headers: { 'x-real-ip': '9.9.9.9', 'x-forwarded-for': '1.1.1.1, 2.2.2.2' } }), '9.9.9.9');
  assert.strictEqual(D.clientIp({ headers: { 'x-forwarded-for': '1.1.1.1, 2.2.2.2' } }), '1.1.1.1');
});
