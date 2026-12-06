'use strict';
/* Citizen Mars Detective: shared code for the vote functions. CommonJS, one dependency (@vercel/blob).
   Votes are anonymous counts in ONE private blob: { v: 1, images: { <id>: { i: n, r: n, t: { <tag>: n } } } }.
   No IPs, cookies or user ids are stored. The per-IP rate limiter lives only in function memory. */

const VOTES_PATH = 'oddity/votes.json';
const MAX_TAGS = 3;
const MAX_IMAGES = 5000;
const RATE_MAX = 20;            // votes per IP ...
const RATE_WINDOW_MS = 10 * 60 * 1000;   // ... per 10 minutes, per function instance
const ALLOWED_ORIGINS = new Set([
  'https://marsdiary.app', 'https://www.marsdiary.app', 'https://mars-diary.vercel.app',
  'https://davidadamshirley.github.io', 'http://localhost:3000', 'http://127.0.0.1:3000'
]);

function siteOrigin() {
  return 'https://' + (process.env.VERCEL_PROJECT_PRODUCTION_URL || 'marsdiary.app');
}

/* ---------- the oddities list (published by the site build; the source of valid ids and tags) ---------- */
let oddCache = { at: 0, doc: null };
async function loadOddities(fetchImpl) {
  const f = fetchImpl || fetch;
  if (oddCache.doc && Date.now() - oddCache.at < 60000) return oddCache.doc;
  const r = await f(siteOrigin() + '/data/oddities/oddities.json', { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error('oddities.json HTTP ' + r.status);
  const doc = await r.json();
  oddCache = { at: Date.now(), doc };
  return doc;
}
function resetCache() { oddCache = { at: 0, doc: null }; }

/* ---------- vote store on top of an adapter: { read() -> {data, etag}|null, write(data, etag|null) } ---------- */
class Conflict extends Error {}

function blobAdapter(path) {
  const blob = require('@vercel/blob');
  const blobPath = path || VOTES_PATH;      // Name That Rock keeps its own blob in the same store
  return {
    async read() {
      const r = await blob.get(blobPath, { access: 'private', useCache: false });
      if (!r || r.statusCode !== 200) return null;
      const text = await new Response(r.stream).text();
      return { data: JSON.parse(text), etag: r.blob.etag };
    },
    async write(data, etag) {
      const body = JSON.stringify(data);
      try {
        await blob.put(blobPath, body, etag
          ? { access: 'private', contentType: 'application/json', allowOverwrite: true, addRandomSuffix: false, ifMatch: etag }
          : { access: 'private', contentType: 'application/json', allowOverwrite: false, addRandomSuffix: false });
      } catch (e) {
        const msg = String((e && e.message) || e);
        if (e instanceof blob.BlobPreconditionFailedError || /already exists|precondition/i.test(msg)) throw new Conflict(msg);
        throw e;
      }
    }
  };
}
function enabled() { return Boolean(process.env.BLOB_READ_WRITE_TOKEN); }

function emptyVotes() { return { v: 1, images: {} }; }
function countsOf(rec) {
  rec = rec || {};
  return { interesting: rec.i || 0, rock: rec.r || 0, tags: Object.assign({}, rec.t || {}) };
}

async function readVotes(adapter) {
  const cur = await (adapter || blobAdapter()).read();
  return cur ? cur.data : emptyVotes();
}

async function applyVote(adapter, id, vote, tags) {
  adapter = adapter || blobAdapter();
  for (let attempt = 0; attempt < 8; attempt++) {
    const cur = await adapter.read();
    const data = cur ? cur.data : emptyVotes();
    if (!data.images[id] && Object.keys(data.images).length >= MAX_IMAGES) throw new Error('vote store is full');
    const rec = data.images[id] || (data.images[id] = { i: 0, r: 0, t: {} });
    if (vote === 'interesting') rec.i += 1; else rec.r += 1;
    tags.forEach(function (t) { rec.t[t] = (rec.t[t] || 0) + 1; });
    try {
      await adapter.write(data, cur ? cur.etag : null);
      return countsOf(rec);
    } catch (e) {
      if (!(e instanceof Conflict)) throw e;
      await new Promise(function (r) { setTimeout(r, 30 + Math.random() * 120); });
    }
  }
  throw new Error('too many concurrent votes, try again');
}

/* ---------- input validation ---------- */
function parseVote(body, oddities) {
  if (!body || typeof body !== 'object') return { error: 'body must be JSON' };
  const id = body.id, vote = body.vote;
  if (typeof id !== 'string' || id.length > 200 || !(oddities.items || []).some(function (x) { return x.id === id; })) return { error: 'unknown image' };
  if (vote !== 'interesting' && vote !== 'rock') return { error: 'vote must be "interesting" or "rock"' };
  let tags = body.tags === undefined ? [] : body.tags;
  if (!Array.isArray(tags) || tags.length > MAX_TAGS) return { error: 'tags must be a list of at most ' + MAX_TAGS };
  const vocab = oddities.tags || [];
  if (!tags.every(function (t) { return typeof t === 'string' && vocab.indexOf(t) >= 0; })) return { error: 'unknown tag' };
  return { id: id, vote: vote, tags: Array.from(new Set(tags)) };
}

/* ---------- per-IP rate limit (best effort: memory of one warm instance, never persisted) ---------- */
const hits = new Map();
function rateLimited(ip, now) {
  now = now || Date.now();
  const list = (hits.get(ip) || []).filter(function (t) { return now - t < RATE_WINDOW_MS; });
  if (list.length >= RATE_MAX) { hits.set(ip, list); return true; }
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) { for (const k of hits.keys()) { hits.delete(k); if (hits.size < 2500) break; } }
  return false;
}
function clientIp(req) {
  const h = req.headers || {};
  return String(h['x-real-ip'] || h['x-vercel-forwarded-for'] || String(h['x-forwarded-for'] || '').split(',')[0] || 'unknown').trim();
}

/* ---------- http helpers ---------- */
function cors(req, res) {
  const o = (req.headers || {}).origin;
  if (o && ALLOWED_ORIGINS.has(o)) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
  }
}
function send(res, status, obj, cache) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cache || 'no-store');
  res.end(JSON.stringify(obj));
}

/* ---------- dataset (Grok scores + crowd votes) ---------- */
function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;      // spreadsheet formula injection guard
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const BASE_COLUMNS = ['id', 'rover', 'sol', 'earth_date', 'camera', 'grok_score', 'grok_flagged', 'grok_reason',
  'scored_at', 'image_url', 'page_url', 'nasa_url', 'description'];
function tagColumn(t) { return 'tag_' + t.replace(/[^a-z0-9]+/gi, '_').toLowerCase(); }

function mergeDataset(oddities, votes) {
  const tags = oddities.tags || [];
  const rows = (oddities.items || []).map(function (it) {
    const c = countsOf((votes.images || {})[it.id]);
    return Object.assign({}, it, { votes_interesting: c.interesting, votes_just_a_rock: c.rock,
      votes_total: c.interesting + c.rock, tag_counts: c.tags });
  });
  return { tags: tags, rows: rows };
}
function datasetCsv(oddities, votes) {
  const m = mergeDataset(oddities, votes);
  const cols = BASE_COLUMNS.concat(['votes_interesting', 'votes_just_a_rock', 'votes_total'], m.tags.map(tagColumn));
  const lines = [cols.join(',')];
  m.rows.forEach(function (r) {
    const vals = BASE_COLUMNS.map(function (c) { return c === 'grok_flagged' ? (r[c] ? 'true' : 'false') : r[c]; })
      .concat([r.votes_interesting, r.votes_just_a_rock, r.votes_total], m.tags.map(function (t) { return r.tag_counts[t] || 0; }));
    lines.push(vals.map(csvCell).join(','));
  });
  return lines.join('\n') + '\n';
}
function datasetJson(oddities, votes, asOf) {
  const m = mergeDataset(oddities, votes);
  return {
    schema: 1, license: oddities.license, license_url: oddities.license_url, attribution: oddities.attribution,
    grok_flag_min: oddities.flag_min, tags: m.tags, votes_as_of: asOf, count: m.rows.length,
    items: m.rows.map(function (r) {
      const o = Object.assign({}, r);
      o.votes = { interesting: r.votes_interesting, just_a_rock: r.votes_just_a_rock, total: r.votes_total, tags: r.tag_counts };
      ['votes_interesting', 'votes_just_a_rock', 'votes_total', 'tag_counts', 'thumb_url'].forEach(function (k) { delete o[k]; });
      return o;
    })
  };
}

module.exports = {
  VOTES_PATH, ALLOWED_ORIGINS, Conflict, loadOddities, resetCache, blobAdapter, enabled, emptyVotes, countsOf,
  readVotes, applyVote, parseVote, rateLimited, clientIp, cors, send, csvCell, datasetCsv, datasetJson, mergeDataset
};
