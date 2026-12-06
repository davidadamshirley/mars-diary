'use strict';
/* Name That Rock: shared code for /api/rocks. CommonJS, reuses the Detective blob adapter and http helpers.
   Names live in ONE private blob (rocks/names.json) in the same Vercel Blob store as the Detective votes:
     { v: 1, rocks: { <imageId>: { names: { <key>: { n: "Display Name", u: upvotes } } } } }
   No IPs, cookies or user ids are stored. Per-IP limits and the "one upvote per name" check live only in function
   memory, keyed by a salted hash of the IP; the salt is random per instance and never persisted. */
const crypto = require('crypto');
const D = require('./detective');

const NAMES_PATH = 'rocks/names.json';
const NAME_MIN = 2, NAME_MAX = 30;
const MAX_NAMES_PER_ROCK = 40, MAX_ROCKS = 300, TOP_NAMES = 12;
const SUGGEST_MAX = 5, UPVOTE_MAX = 30, RATE_WINDOW_MS = 10 * 60 * 1000;
const WEEK_MS = 7 * 24 * 3600 * 1000, MONDAY_EPOCH = Date.UTC(1970, 0, 5);

/* ---------- which rocks are featured (same rule as assets/rocks.js; the pool is data/rocks/rocks.json) ---------- */
function weekIndex(now) { return Math.floor(((now === undefined ? Date.now() : now) - MONDAY_EPOCH) / WEEK_MS); }
function weekStart(now) { return new Date(MONDAY_EPOCH + weekIndex(now) * WEEK_MS).toISOString().slice(0, 10); }
function featuredIds(pool, now) {
  const rocks = (pool && pool.rocks) || [], per = (pool && pool.per_week) || 3, n = rocks.length;
  if (n <= per) return rocks.map(function (r) { return r.id; });
  const start = (weekIndex(now) * per) % n, out = [];
  for (let i = 0; i < per; i++) out.push(rocks[(start + i) % n].id);
  return out;
}

/* ---------- pool + moderation list (published with the site; cached a minute) ---------- */
const cache = { pool: { at: 0, doc: null }, mod: { at: 0, doc: null } };
function origin() { return 'https://' + (process.env.VERCEL_PROJECT_PRODUCTION_URL || 'marsdiary.app'); }
async function loadPool(f) { return fetchJson('/data/rocks/rocks.json', 'pool', f); }
async function loadModeration(f) {
  try { return await fetchJson('/data/rocks/moderation.json', 'mod', f); } catch (e) { return { hidden: [], blocked_terms: [] }; }
}
async function fetchJson(path, slot, fetchImpl) {
  const c = cache[slot];
  if (c.doc && Date.now() - c.at < 60000) return c.doc;
  try {
    const r = await (fetchImpl || fetch)(origin() + path, { headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error(path + ' HTTP ' + r.status);
    cache[slot] = { at: Date.now(), doc: await r.json() };
  } catch (e) {
    if (!c.doc) throw e;
  }
  return cache[slot].doc;
}
function resetCache() { cache.pool = { at: 0, doc: null }; cache.mod = { at: 0, doc: null }; }

/* ---------- names: validation and the profanity / slur filter ---------- */
const ALLOWED = /^[\p{Script=Latin}\p{N} '’\-!?]+$/u;
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '!': 'i', '$': 's', '@': 'a', '+': 't' };
// Matched inside the letters-only text (spaces removed, repeats allowed): terms that are almost never innocent.
const STRONG = ['fuck', 'shit', 'cunt', 'bitch', 'whore', 'slut', 'twat', 'bastard', 'nigg', 'fagg', 'retard', 'pedoph', 'molest',
  'dildo', 'jizz', 'porn', 'blowjob', 'handjob', 'cumshot', 'orgasm', 'penis', 'vagina', 'genital', 'asshole', 'arsehole',
  'tranny', 'hitler', 'nazi', 'killyourself', 'bukake', 'bukkake'];
// Matched only as a whole word (they hide inside harmless words such as "class", "peacock", "grape", "swank").
const WEAK = new Set(['ass', 'asses', 'arse', 'dick', 'dicks', 'cock', 'cocks', 'cum', 'tit', 'tits', 'piss', 'pissed', 'fag', 'fags',
  'coon', 'paki', 'spic', 'chink', 'gook', 'kike', 'dyke', 'tard', 'rape', 'raped', 'rapes', 'rapist', 'sex', 'sexy', 'nude', 'nudes', 'boob', 'boobs',
  'anus', 'kys', 'wank', 'wanker', 'pedo', 'kkk', 'homo', 'shag', 'spastic', 'midget', 'negro']);
// Real words that contain a strong term; removed before the substring check.
const INNOCENT = /shiitake|shitake|scunthorpe|penistone|pennistone/g;
const STRONG_RE = STRONG.map(function (t) { return new RegExp(t.split('').map(function (c) { return c + '+'; }).join('')); });

function foldText(s, bangIsLetter) {
  const re = bangIsLetter ? /[0-9!$@+]/g : /[0-9$@+]/g;      // "!" is a letter ("a!!") only for the squashed check
  return s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(re, function (c) { return LEET[c]; });
}
function isBlocked(name, extraTerms) {
  const folded = foldText(name), foldedBang = foldText(name, true);
  const words = folded.split(/[^a-z]+/).filter(Boolean).map(function (w) { return w.replace(/(.)\1{2,}/g, '$1$1'); });
  if (words.some(function (w) { return WEAK.has(w); })) return true;
  const squashed = foldedBang.replace(INNOCENT, ' ').replace(/[^a-z]/g, '');
  if (STRONG_RE.some(function (re) { return re.test(squashed); })) return true;
  // single letters spelled out: "f u c k", "a s s"
  const spaced = (folded.match(/\b[a-z]\b/g) || []).join('');
  if (spaced.length >= 3 && (WEAK.has(spaced) || STRONG_RE.some(function (re) { return re.test(spaced); }))) return true;
  return (extraTerms || []).some(function (t) {
    const k = foldText(String(t), true).replace(/[^a-z]/g, '');
    return k.length >= 3 && squashed.indexOf(k) >= 0;
  });
}
function keyOf(name) { return name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, ''); }

function cleanName(raw, mod) {
  if (typeof raw !== 'string') return { error: 'name must be text' };
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  const len = Array.from(name).length;
  if (len < NAME_MIN || len > NAME_MAX) return { error: 'names are ' + NAME_MIN + ' to ' + NAME_MAX + ' characters' };
  if (!ALLOWED.test(name)) return { error: 'use letters, numbers, spaces, apostrophes, hyphens, ! or ? only' };
  if ((name.match(/\p{L}/gu) || []).length < 2) return { error: 'names need at least two letters' };
  if ((name.match(/\p{N}/gu) || []).length > 4) return { error: 'too many digits' };
  if (/(.)\1{4,}/u.test(name)) return { error: 'too many repeated characters' };
  const key = keyOf(name);
  if (key.length < 2) return { error: 'names need at least two letters' };
  const m = mod || {};
  if (isBlocked(name, m.blocked_terms)) return { error: 'please pick a friendlier name' };
  if (isHidden(m, null, key)) return { error: 'that name is not available' };
  return { name: name, key: key };
}
function isHidden(mod, rockId, key) {
  const list = (mod && mod.hidden) || [];
  return list.indexOf(key) >= 0 || (rockId !== null && list.indexOf(rockId + '::' + key) >= 0);
}

/* ---------- name store (etag retry, same pattern as the Detective votes) ---------- */
function blobAdapter() { return D.blobAdapter(NAMES_PATH); }
function emptyStore() { return { v: 1, rocks: {} }; }

/* Drops stored names that the moderation list now hides (or the filter now refuses), so "hidden" also means "gone from storage"
   the next time anyone tries to write. Returns true when something was removed. */
function prune(data, mod) {
  let removed = false;
  Object.keys(data.rocks).forEach(function (id) {
    const names = data.rocks[id].names || {};
    Object.keys(names).forEach(function (k) {
      if (isHidden(mod, id, k) || isBlocked(names[k].n, (mod || {}).blocked_terms)) { delete names[k]; removed = true; }
    });
    if (!Object.keys(names).length) { delete data.rocks[id]; removed = true; }
  });
  return removed;
}

/* fn(data) edits the store and returns a result; {error} or {noWrite} results are not saved, except that a prune is. */
async function mutate(adapter, fn, mod) {
  adapter = adapter || blobAdapter();
  for (let attempt = 0; attempt < 8; attempt++) {
    const cur = await adapter.read();
    const data = cur ? cur.data : emptyStore();
    const pruned = mod ? prune(data, mod) : false;
    const result = fn(data);
    if ((result.error || result.noWrite) && !pruned) return result;
    try { await adapter.write(data, cur ? cur.etag : null); return result; }
    catch (e) {
      if (!(e instanceof D.Conflict)) throw e;
      await new Promise(function (r) { setTimeout(r, 30 + Math.random() * 120); });
    }
  }
  throw new Error('too many concurrent changes, try again');
}
function rockRec(data, id) {
  if (!data.rocks[id]) {
    if (Object.keys(data.rocks).length >= MAX_ROCKS) return null;
    data.rocks[id] = { names: {} };
  }
  return data.rocks[id];
}
/* Adds a name with its first upvote, or upvotes the existing one. `created` tells which. */
function suggest(adapter, rockId, name, key, mod) {
  return mutate(adapter, function (data) {
    const rec = rockRec(data, rockId);
    if (!rec) return { error: 'store_full' };
    if (rec.names[key]) { rec.names[key].u += 1; return { created: false, key: key, name: rec.names[key].n, votes: rec.names[key].u }; }
    if (Object.keys(rec.names).length >= MAX_NAMES_PER_ROCK) return { error: 'this rock has plenty of names already' };
    rec.names[key] = { n: name, u: 1 };
    return { created: true, key: key, name: name, votes: 1 };
  }, mod);
}
function upvote(adapter, rockId, key, mod) {
  return mutate(adapter, function (data) {
    const rec = data.rocks[rockId], nm = rec && rec.names[key];
    if (!nm) return { error: 'unknown name' };
    nm.u += 1;
    return { key: key, name: nm.n, votes: nm.u };
  }, mod);
}
async function readStore(adapter) { const cur = await (adapter || blobAdapter()).read(); return cur ? cur.data : emptyStore(); }

/* The public listing: pool rocks only, hidden names removed, best names first. */
function listing(store, pool, mod, now) {
  const inPool = {};
  ((pool && pool.rocks) || []).forEach(function (r) { inPool[r.id] = true; });
  const rocks = {};
  Object.keys((store && store.rocks) || {}).forEach(function (id) {
    if (!inPool[id]) return;
    const names = Object.keys(store.rocks[id].names || {})
      .filter(function (k) { return !isHidden(mod, id, k) && !isBlocked(store.rocks[id].names[k].n, (mod || {}).blocked_terms); })
      .map(function (k) { return { key: k, name: store.rocks[id].names[k].n, votes: store.rocks[id].names[k].u }; })
      .sort(function (a, b) { return b.votes - a.votes || (a.name < b.name ? -1 : 1); })
      .slice(0, TOP_NAMES);
    if (names.length) rocks[id] = names;
  });
  return { week: weekStart(now), featured: featuredIds(pool, now), rocks: rocks };
}

/* ---------- per-IP-hash limits and one upvote per name per visitor (memory only) ---------- */
const SALT = crypto.randomBytes(16);
function ipHash(ip) { return crypto.createHash('sha256').update(SALT).update(String(ip)).digest('hex').slice(0, 16); }
const hits = { suggest: new Map(), upvote: new Map() };
function rateLimited(kind, h, now) {
  now = now || Date.now();
  const max = kind === 'suggest' ? SUGGEST_MAX : UPVOTE_MAX, m = hits[kind];
  const list = (m.get(h) || []).filter(function (t) { return now - t < RATE_WINDOW_MS; });
  if (list.length >= max) { m.set(h, list); return true; }
  list.push(now); m.set(h, list);
  if (m.size > 5000) { for (const k of m.keys()) { m.delete(k); if (m.size < 2500) break; } }
  return false;
}
const voted = new Map();
function alreadyVoted(h, rockId, key, now) {
  now = now || Date.now();
  const k = h + '|' + rockId + '|' + key, t = voted.get(k);
  if (t !== undefined && now - t < 24 * 3600 * 1000) return true;
  voted.set(k, now);
  if (voted.size > 20000) { for (const x of voted.keys()) { voted.delete(x); if (voted.size < 10000) break; } }
  return false;
}
function forgetVote(h, rockId, key) { voted.delete(h + '|' + rockId + '|' + key); }
function resetLimits() { hits.suggest.clear(); hits.upvote.clear(); voted.clear(); }

module.exports = {
  NAMES_PATH, NAME_MIN, NAME_MAX, MAX_NAMES_PER_ROCK, SUGGEST_MAX, UPVOTE_MAX,
  weekIndex, weekStart, featuredIds, loadPool, loadModeration, resetCache, cleanName, isBlocked, isHidden, keyOf,
  emptyStore, prune, suggest, upvote, readStore, listing, ipHash, rateLimited, alreadyVoted, forgetVote, resetLimits, blobAdapter
};
