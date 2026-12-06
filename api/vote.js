'use strict';
const D = require('./_lib/detective');

/* POST /api/vote  {id, vote: "interesting"|"rock", tags?: [<=3 fixed tags]}  ->  {ok, counts} */
module.exports = async function handler(req, res) {
  D.cors(req, res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST, OPTIONS'); return D.send(res, 405, { ok: false, error: 'POST only' }); }
  const origin = req.headers.origin;
  if (origin && !D.ALLOWED_ORIGINS.has(origin)) return D.send(res, 403, { ok: false, error: 'origin not allowed' });
  if (!D.enabled()) return D.send(res, 503, { ok: false, error: 'voting_unavailable' });
  if (D.rateLimited(D.clientIp(req))) { res.setHeader('Retry-After', '600'); return D.send(res, 429, { ok: false, error: 'too many votes, try again later' }); }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = null; } }
  if (body && JSON.stringify(body).length > 1000) return D.send(res, 413, { ok: false, error: 'body too large' });
  try {
    const odd = await D.loadOddities();
    const v = D.parseVote(body, odd);
    if (v.error) return D.send(res, 400, { ok: false, error: v.error });
    const counts = await D.applyVote(null, v.id, v.vote, v.tags);
    return D.send(res, 200, { ok: true, id: v.id, counts: counts });
  } catch (e) {
    console.error('vote failed:', e && e.message);
    return D.send(res, 500, { ok: false, error: 'could not record the vote' });
  }
};
