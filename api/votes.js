'use strict';
const D = require('./_lib/detective');

/* GET /api/votes  ->  {ok, enabled, images: {<id>: {interesting, rock, tags}}} */
module.exports = async function handler(req, res) {
  D.cors(req, res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET, OPTIONS'); return D.send(res, 405, { ok: false, error: 'GET only' }); }
  if (!D.enabled()) return D.send(res, 200, { ok: true, enabled: false, images: {} }, 'public, s-maxage=60');
  try {
    const votes = await D.readVotes();
    const images = {};
    Object.keys(votes.images || {}).forEach(function (id) { images[id] = D.countsOf(votes.images[id]); });
    return D.send(res, 200, { ok: true, enabled: true, images: images }, 'public, s-maxage=15, stale-while-revalidate=60');
  } catch (e) {
    console.error('votes read failed:', e && e.message);
    return D.send(res, 200, { ok: true, enabled: false, images: {}, error: 'votes_unavailable' });
  }
};
