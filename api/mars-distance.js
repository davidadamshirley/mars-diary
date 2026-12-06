'use strict';
/* GET /api/mars-distance -> Earth-Mars distance and one-way light time from NASA/JPL Horizons.
 *
 * Horizons (https://ssd-api.jpl.nasa.gov/doc/horizons.html) is free and needs no key, but sends no CORS header, so the
 * Mars clock page asks this function instead. Observer = Earth geocentre (500@399), target = Mars (499), quantity 20
 * (observer range "delta" in AU and range-rate "deldot" in km/s). One request per hour per CDN region at most:
 * the response is cached for an hour and covers the current hour plus the next four, so the page can interpolate.
 */
const HORIZONS = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const AU_KM = 149597870.7;      // IAU 2012, as stated in the Horizons header
const C_KM_S = 299792.458;
const HOUR = 3600000;
const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

function stamp(ms) { return new Date(ms).toISOString().slice(0, 16).replace('T', ' '); }

function buildUrl(startMs, hours) {
  const q = {
    format: 'json', COMMAND: "'499'", OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'OBSERVER'", CENTER: "'500@399'",
    START_TIME: `'${stamp(startMs)}'`, STOP_TIME: `'${stamp(startMs + hours * HOUR)}'`, STEP_SIZE: "'1 h'",
    QUANTITIES: "'20'", CSV_FORMAT: "'YES'"
  };
  return HORIZONS + '?' + Object.keys(q).map((k) => k + '=' + encodeURIComponent(q[k])).join('&');
}

/* Parse the CSV block between $$SOE and $$EOE using the header row to find the delta and deldot columns. */
function parseHorizons(result) {
  if (typeof result !== 'string') throw new Error('no result text');
  const soe = result.indexOf('$$SOE'), eoe = result.indexOf('$$EOE');
  if (soe < 0 || eoe < soe) throw new Error('no ephemeris block');
  const before = result.slice(0, soe).split('\n').filter((l) => /delta/.test(l) && /Date/.test(l)).pop();
  if (!before) throw new Error('no header row');
  const head = before.split(',').map((s) => s.trim());
  const iD = head.indexOf('delta'), iR = head.indexOf('deldot');
  if (iD < 0 || iR < 0) throw new Error('missing delta/deldot columns');
  const rows = result.slice(soe + 5, eoe).split('\n').map((l) => l.trim()).filter(Boolean);
  const points = rows.map((line) => {
    const c = line.split(',').map((s) => s.trim());
    const m = /^(\d{4})-([A-Z][a-z]{2})-(\d{2}) (\d{2}):(\d{2})/.exec(c[0]);
    const au = parseFloat(c[iD]), rr = parseFloat(c[iR]);
    if (!m || !(MONTHS[m[2]] >= 0) || !isFinite(au) || !isFinite(rr)) throw new Error('bad row: ' + line.slice(0, 40));
    const t = Date.UTC(+m[1], MONTHS[m[2]], +m[3], +m[4], +m[5]);
    const km = au * AU_KM;
    return { t: new Date(t).toISOString(), au: au, km: Math.round(km), light_s: km / C_KM_S, deldot_km_s: rr };
  });
  if (!points.length) throw new Error('empty ephemeris');
  return points;
}

async function fetchDistance(nowMs, fetchImpl) {
  const start = Math.floor(nowMs / HOUR) * HOUR;
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), 8000) : null;
  try {
    const r = await fetchImpl(buildUrl(start, 4), { signal: ctl ? ctl.signal : undefined, headers: { 'User-Agent': 'marsdiary.app (mars clock)' } });
    if (!r.ok) throw new Error('Horizons HTTP ' + r.status);
    const body = await r.json();
    if (body.error) throw new Error('Horizons error');
    return {
      ok: true,
      source: 'NASA/JPL Horizons API' + (body.signature && body.signature.version ? ' v' + body.signature.version : ''),
      source_url: 'https://ssd.jpl.nasa.gov/horizons/',
      observer: 'Earth geocentre (500@399)', target: 'Mars (499)',
      quantity: 'Observer range (delta, light-time corrected) and range-rate; light time = delta / c',
      au_km: AU_KM, c_km_s: C_KM_S,
      fetched_at: new Date(nowMs).toISOString(),
      points: parseHorizons(body.result)
    };
  } finally { if (timer) clearTimeout(timer); }
}

function send(res, status, obj, cache) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.end(JSON.stringify(obj));
}

async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader('Allow', 'GET, HEAD'); return send(res, 405, { ok: false, error: 'GET only' }, 'no-store'); }
  try {
    const out = await fetchDistance(Date.now(), handler.fetch || fetch);
    return send(res, 200, out, 'public, s-maxage=3600, stale-while-revalidate=3600');
  } catch (e) {
    console.error('horizons failed:', e && e.message);
    return send(res, 502, { ok: false, error: 'horizons_unavailable' }, 'public, s-maxage=60');
  }
}

module.exports = handler;
module.exports.parseHorizons = parseHorizons;
module.exports.buildUrl = buildUrl;
module.exports.fetchDistance = fetchDistance;
