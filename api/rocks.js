'use strict';
const D = require('./_lib/detective');
const R = require('./_lib/rocks');

/* Name That Rock.
   GET  /api/rocks                                  -> {ok, writable, week, featured: [ids], rocks: {id: [{key, name, votes}]}}
   POST /api/rocks {action:"suggest", id, name}     -> {ok, status:"created"|"upvoted", key, name, votes}
   POST /api/rocks {action:"upvote", id, key}       -> {ok, key, name, votes}
   Names are unofficial fun nicknames; see docs/name-that-rock.md for the limits and the moderation list. */
module.exports = async function handler(req, res) {
  D.cors(req, res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method === 'GET') return get(req, res);
  if (req.method === 'POST') return post(req, res);
  res.setHeader('Allow', 'GET, POST, OPTIONS');
  return D.send(res, 405, { ok: false, error: 'GET or POST only' });
};

async function get(req, res) {
  try {
    const pool = await R.loadPool(), mod = await R.loadModeration();
    let store = R.emptyStore(), writable = false;
    if (D.enabled()) { store = await R.readStore(); writable = true; }
    const out = R.listing(store, pool, mod);
    return D.send(res, 200, Object.assign({ ok: true, writable: writable }, out), 'public, s-maxage=15, stale-while-revalidate=60');
  } catch (e) {
    console.error('rocks list failed:', e && e.message);
    return D.send(res, 502, { ok: false, error: 'names unavailable' });
  }
}

async function post(req, res) {
  const origin = req.headers.origin;
  if (origin && !D.ALLOWED_ORIGINS.has(origin)) return D.send(res, 403, { ok: false, error: 'origin not allowed' });
  if (!D.enabled()) return D.send(res, 503, { ok: false, error: 'naming_unavailable' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = null; } }
  if (!body || typeof body !== 'object') return D.send(res, 400, { ok: false, error: 'body must be JSON' });
  if (JSON.stringify(body).length > 400) return D.send(res, 413, { ok: false, error: 'body too large' });
  const action = body.action;
  if (action !== 'suggest' && action !== 'upvote') return D.send(res, 400, { ok: false, error: 'action must be "suggest" or "upvote"' });
  const h = R.ipHash(D.clientIp(req));
  if (R.rateLimited(action, h)) { res.setHeader('Retry-After', '600'); return D.send(res, 429, { ok: false, error: 'too many tries, please wait a few minutes' }); }
  let touched = null;
  try {
    const pool = await R.loadPool(), mod = await R.loadModeration();
    const id = body.id;
    const known = typeof id === 'string' && (pool.rocks || []).some(function (r) { return r.id === id; });
    if (!known) return D.send(res, 400, { ok: false, error: 'unknown rock' });
    let r, status;
    if (action === 'suggest') {
      if (R.featuredIds(pool).indexOf(id) < 0) return D.send(res, 400, { ok: false, error: 'this rock is not up for naming this week' });
      const c = R.cleanName(body.name, mod);
      if (c.error) return D.send(res, 400, { ok: false, error: c.error });
      if (R.alreadyVoted(h, id, c.key)) return D.send(res, 409, { ok: false, error: 'you already backed that name' });
      touched = [h, id, c.key];
      r = await R.suggest(null, id, c.name, c.key);
      status = r.created ? 'created' : 'upvoted';
    } else {
      const key = body.key;
      if (typeof key !== 'string' || !/^[a-z0-9]{2,60}$/.test(key) || R.isHidden(mod, id, key)) return D.send(res, 400, { ok: false, error: 'unknown name' });
      if (R.alreadyVoted(h, id, key)) return D.send(res, 409, { ok: false, error: 'you already upvoted that name' });
      touched = [h, id, key];
      r = await R.upvote(null, id, key);
      status = 'upvoted';
    }
    if (r.error) { R.forgetVote.apply(null, touched); return D.send(res, r.error === 'store_full' ? 503 : 400, { ok: false, error: r.error }); }
    return D.send(res, 200, { ok: true, status: status, id: id, key: r.key, name: r.name, votes: r.votes });
  } catch (e) {
    if (touched) R.forgetVote.apply(null, touched);
    console.error('rocks write failed:', e && e.message);
    return D.send(res, 500, { ok: false, error: 'could not save that' });
  }
}
