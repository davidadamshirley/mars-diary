// Offline checks of assets/mars-time.js against values NASA published. Run: node tests/mars-time.test.js
const assert = require('assert');
const MT = require('../assets/mars-time.js');
const hours = (s) => { const [h, m, x] = s.split(':').map(Number); return h + m / 60 + x / 3600; };
const diffS = (a, b) => { let d = (a - b) * 3600; if (d > 43200) d -= 86400; if (d < -43200) d += 86400; return Math.abs(d); };

// NASA raw-image captions: UTC of the exposure -> "local mean solar time" in the caption (landing-site reference longitude).
const captions = [
  ['perseverance', 'PIXL sol 2058', '2026-12-04T00:34:35.359Z', '06:09:18.241', 77.4509, 52304, 2058],
  ['perseverance', 'Navcam sol 2057', '2026-12-03T06:54:59.386Z', '12:58:02.272', 77.4509, 52304, 2057],
  ['perseverance', 'Mastcam-Z sol 2031', '2026-11-06T12:22:45.469Z', '11:37:18.890', 77.4509, 52304, 2031],
  ['curiosity', 'ChemCam sol 5095', '2026-12-06T02:57:59.477Z', '11:11:43.309', 137.4417, 49269, 5095]
];
for (const [rover, name, utc, lmst, lon, zero, sol] of captions) {
  const r = MT.marsNow(Date.parse(utc), lon, undefined, zero);
  assert(diffS(r.lmst, hours(lmst)) < 15, `${rover} ${name}: ${MT.fmt(r.lmst)} vs NASA ${lmst}`);
  assert.strictEqual(r.sol, sol, `${rover} ${name}: sol`);
}
// Distance: JPL Horizons gave 1.12976716 AU (Earth centre to Mars) at 2026-12-06 11:00 UTC.
const em = MT.earthMars(Date.parse('2026-12-06T11:00:00Z'));
assert(Math.abs(em.au - 1.12976716) < 0.0005, 'Earth-Mars distance ' + em.au);
// Curiosity REMS outreach feed: sol 4995 (Ls 341) sunrise 06:46, sunset 18:51 (local mean solar time).
{
  const md = 49269 + 4995 + 0.5 - 137.4417 / 360, jd = (md - 44796 + 0.0009626) * 1.0274912517 + 2451549.5;
  const r = MT.marsNow((jd - 2440587.5 - 69.184 / 86400) * 86400000, 137.4417, -4.83, 49269);
  assert(Math.abs(r.Ls - 341) < 1, 'Ls ' + r.Ls);
  assert(diffS(r.sunriseLtst - r.eotHours, hours('06:46:00')) < 120 && diffS(r.sunsetLtst - r.eotHours, hours('18:51:00')) < 120, 'sunrise/sunset');
}
console.log('mars-time: all checks passed');
