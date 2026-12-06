// /api/mars-distance (JPL Horizons proxy). Offline: uses a saved Horizons response from 6 Dec 2026.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fixture = require(path.join(__dirname, '..', 'fixtures', 'horizons_mars_2026-12-06.json'));
const api = require('../../api/mars-distance.js');

function fakeRes() {
  return { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b || ''; } };
}

test('parses the Horizons CSV block', () => {
  const pts = api.parseHorizons(fixture.result);
  assert.strictEqual(pts.length, 5);
  assert.strictEqual(pts[0].t, '2026-12-06T11:00:00.000Z');
  assert.strictEqual(pts[0].au, 1.12976716108127);
  // Horizons' own one-way light time for this instant is 9.39598697 min (QUANTITIES=21, checked 6 Dec 2026).
  assert.ok(Math.abs(pts[0].light_s / 60 - 9.39598697) < 1e-4, String(pts[0].light_s / 60));
  assert.ok(pts[0].deldot_km_s < 0, 'Earth and Mars were approaching');
  assert.ok(pts[1].au < pts[0].au);
});

test('rejects text without an ephemeris block', () => {
  assert.throws(() => api.parseHorizons('No ephemeris for target'), /ephemeris/);
  assert.throws(() => api.parseHorizons(undefined));
});

test('asks Horizons for geocentric Mars range, hourly, from the start of the hour', () => {
  const u = new URL(api.buildUrl(Date.parse('2026-12-06T11:00:00Z'), 4));
  assert.strictEqual(u.origin + u.pathname, 'https://ssd.jpl.nasa.gov/api/horizons.api');
  assert.strictEqual(u.searchParams.get('COMMAND'), "'499'");
  assert.strictEqual(u.searchParams.get('CENTER'), "'500@399'");
  assert.strictEqual(u.searchParams.get('QUANTITIES'), "'20'");
  assert.strictEqual(u.searchParams.get('START_TIME'), "'2026-12-06 11:00'");
  assert.strictEqual(u.searchParams.get('STOP_TIME'), "'2026-12-06 15:00'");
});

test('handler: 200 with an hour of CDN cache', async () => {
  let asked = '';
  api.fetch = async (url) => { asked = url; return { ok: true, status: 200, json: async () => fixture }; };
  const res = fakeRes();
  await api({ method: 'GET' }, res);
  delete api.fetch;
  assert.strictEqual(res.statusCode, 200);
  assert.match(res.headers['cache-control'], /s-maxage=3600/);
  const j = JSON.parse(res.body);
  assert.strictEqual(j.ok, true);
  assert.strictEqual(j.points.length, 5);
  assert.match(j.source, /Horizons/);
  assert.match(asked, /horizons\.api/);
});

test('handler: 502 and a short cache when Horizons fails; 405 for POST', async () => {
  api.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
  const res = fakeRes();
  await api({ method: 'GET' }, res);
  delete api.fetch;
  assert.strictEqual(res.statusCode, 502);
  assert.match(res.headers['cache-control'], /s-maxage=60/);
  assert.strictEqual(JSON.parse(res.body).ok, false);
  const r2 = fakeRes();
  await api({ method: 'POST' }, r2);
  assert.strictEqual(r2.statusCode, 405);
});
