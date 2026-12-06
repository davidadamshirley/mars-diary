'use strict';
const D = require('./_lib/detective');

/* GET /api/dataset?format=csv|json  ->  the oddities table with Grok's scores and the crowd's votes (CC BY 4.0) */
module.exports = async function handler(req, res) {
  D.cors(req, res);
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return D.send(res, 405, { ok: false, error: 'GET only' }); }
  const url = new URL(req.url, 'https://x.invalid');
  const format = (url.searchParams.get('format') || 'json').toLowerCase();
  if (format !== 'csv' && format !== 'json') return D.send(res, 400, { ok: false, error: 'format must be csv or json' });
  try {
    const odd = await D.loadOddities();
    let votes = D.emptyVotes(), asOf = null;
    if (D.enabled()) { try { votes = await D.readVotes(); asOf = new Date().toISOString(); } catch (e) { console.error('dataset: votes unavailable'); } }
    res.statusCode = 200;
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    res.setHeader('Content-Disposition', 'attachment; filename="mars-oddities.' + format + '"');
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      return res.end(D.datasetCsv(odd, votes));
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify(D.datasetJson(odd, votes, asOf), null, 1));
  } catch (e) {
    console.error('dataset failed:', e && e.message);
    return D.send(res, 502, { ok: false, error: 'dataset unavailable, use /data/oddities/oddities.csv' });
  }
};
