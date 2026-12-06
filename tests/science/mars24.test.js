// Mars24 (assets/science/mars24.js) against NASA GISS's published worked examples and NASA mission-clock data.
// Run: node --test tests/science/
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const M = require('../../assets/science/mars24.js');

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (tol ${tol})`);
const hours = (s) => { const [h, m, x] = s.split(':').map(Number); return h + m / 60 + x / 3600; };
const clockDiffS = (a, b) => { let d = (a - b) * 3600; if (d > 43200) d -= 86400; if (d < -43200) d += 86400; return Math.abs(d); };

// https://www.giss.nasa.gov/tools/mars24/help/algorithm.html, "Near Coincident Earth and Mars Times"
test('GISS worked example 1: 2000-01-06 00:00:00 UTC at 0°W 0°N', () => {
  const ms = 947116800000;
  assert.strictEqual(M.jdUT(ms), 2451549.5);
  assert.strictEqual(M.ttMinusUtc(ms), 64.184);
  const o = M.orbit(ms);
  near(o.jdTT, 2451549.50074, 1e-5, 'JD TT');
  near(o.dtJ2000, 4.50074, 1e-5, 'dt J2000');
  near(o.M, 21.74558, 1e-5, 'M');
  near(o.aFMS, 272.74566, 1e-5, 'alpha FMS');
  near(o.pbs, 0.00142, 1e-5, 'PBS');
  near(o.nuM, 4.44193, 1e-5, 'nu - M');
  near(o.Ls, 277.18758, 1e-5, 'Ls');
  near(o.eotDeg, -5.18774, 1e-5, 'EOT');
  near(o.mtc, 23.99425, 1e-5, 'MST');
  near(o.subsolarW, 174.72600, 1e-4, 'subsolar longitude');
  near(o.decl, -25.22825, 1e-5, 'declination');
  near(o.rM, 1.39358, 1e-5, 'R_M (Mars-Sun)');
  near(o.lM, 2.26352, 1e-5, 'l_M');
  near(o.bM, -1.35957, 1e-5, 'b_M');
  const s = M.site(ms, 0, 0, o);
  near(s.lmst, 23.99425, 1e-5, 'LMST');
  near(s.ltst, 23.64840, 1e-5, 'LTST');
  near(s.zenith, 154.26182, 1e-3, 'Z');
  near(s.azimuth, 191.03905, 1e-3, 'A');
  assert.strictEqual(M.fmt(o.mtc), '23:59:39');
  assert.strictEqual(M.fmt(s.ltst), '23:38:54');
});

// Same page, "MER-A Spirit Landing"
test('GISS worked example 2: Spirit landing site at 184.702°W 14.640°S', () => {
  const ms = 1073137591000, o = M.orbit(ms), s = M.site(ms, 184.702, -14.640, o);
  near(M.jdUT(ms), 2453008.07397, 1e-5, 'JD UT');
  near(o.Ls, 327.32416, 1e-5, 'Ls');
  near(o.eotDeg, -12.77553, 1e-5, 'EOT');
  near(o.mtc, 13.16537, 1e-5, 'MST');
  near(o.subsolarW, 4.70500, 1e-4, 'subsolar');
  near(o.decl, -13.42065, 5e-4, 'decl');   // D-1 as printed gives -13.42040 here; GISS's table differs by 0.00025 deg
  near(o.rM, 1.47767, 1e-5, 'R_M');
  near(o.lM, 52.37564, 1e-5, 'l_M');
  near(o.bM, 0.08965, 1e-5, 'b_M');
  near(s.lmst, 0.85190, 1e-5, 'LMST');
  near(s.ltst, 0.00025, 1e-4, 'LTST');
  near(s.zenith, 151.93895, 1e-3, 'Z');
  near(s.azimuth, 179.99383, 1e-3, 'A');
});

test('TT-UTC follows the leap-second table', () => {
  assert.strictEqual(M.ttMinusUtc(Date.parse('2016-12-31T23:59:59Z')), 68.184);
  assert.strictEqual(M.ttMinusUtc(Date.parse('2017-01-01T00:00:00Z')), 69.184);
  assert.strictEqual(M.ttMinusUtc(Date.parse('2026-12-06T00:00:00Z')), 69.184);
  assert.strictEqual(M.ttMinusUtc(Date.parse('2012-08-05T00:00:00Z')), 67.184);
});

test('NAIF Sol 0 midnights: the UTC labels in the kernels match the ET values', () => {
  for (const k of ['curiosity', 'perseverance']) {
    const m = M.MISSIONS[k];
    near(M.etSeconds(Date.parse(m.midnightUtc)), m.et0, 0.01, k + ' Sol 0 midnight');
    assert.strictEqual(M.missionClock(Date.parse(m.midnightUtc) + 1000, k).sol, 0, k + ' sol 0 starts at midnight');
    assert.strictEqual(M.missionClock(Date.parse(m.landingUtc), k).sol, 0, k + ' landed on sol 0');
    assert.strictEqual(M.missionClock(Date.parse(m.midnightUtc) - 1000, k).sol, -1);
  }
});

// NASA raw-image captions: the exposure time in UTC and the mission "local mean solar time" printed with it.
test('mission sol and mission LMST match NASA raw-image captions', () => {
  const captions = [
    ['perseverance', 'PIXL sol 2058', '2026-12-04T00:34:35.359Z', '06:09:18.241', 2058],
    ['perseverance', 'Navcam sol 2057', '2026-12-03T06:54:59.386Z', '12:58:02.272', 2057],
    ['perseverance', 'Mastcam-Z sol 2031', '2026-11-06T12:22:45.469Z', '11:37:18.890', 2031],
    ['curiosity', 'ChemCam sol 5095', '2026-12-06T02:57:59.477Z', '11:11:43.309', 5095]
  ];
  for (const [rover, name, utc, lmst, sol] of captions) {
    const c = M.missionClock(Date.parse(utc), rover);
    assert.strictEqual(c.sol, sol, `${name} sol`);
    assert.ok(clockDiffS(c.lmst, hours(lmst)) < 5, `${name}: ${M.fmt(c.lmst)} vs NASA ${lmst}`);
  }
});

test('Curiosity REMS feed: sol 4995 (25 Aug 2026) was at Ls 341', () => {
  const c = M.missionClock(Date.parse('2026-08-25T12:00:00Z'), 'curiosity');
  assert.ok(Math.abs(c.sol - 4995) <= 1, 'sol ' + c.sol);
  near(M.orbit(Date.parse('2026-08-25T12:00:00Z')).Ls, 341, 1, 'Ls');
});

test('Mars Year starts (Ls 0) match the Clancy et al. calendar', () => {
  const DAY = 86400000;
  for (const [from, expect, my] of [['1955-03-01', '1955-04-11', 1], ['2022-11-01', '2022-12-26', 37], ['2024-10-01', '2024-11-12', 38]]) {
    const t = M.nextLs(0, Date.parse(from));
    near(t, Date.parse(expect + 'T12:00:00Z'), DAY, 'MY ' + my + ' start');
    assert.strictEqual(M.marsYear(t + DAY), my);
    near(M.mod(M.orbit(t).Ls + 180, 360) - 180, 0, 1e-4, 'Ls at the found instant');
  }
  assert.strictEqual(M.marsYear(Date.parse('2026-12-06T12:00:00Z')), 39);
});

test('seasons, perihelion and dusty season', () => {
  assert.strictEqual(M.season(10, 'north'), 'spring');
  assert.strictEqual(M.season(10, 'south'), 'autumn');
  assert.strictEqual(M.season(200, 'south'), 'spring');
  assert.strictEqual(M.season(300, 'north'), 'winter');
  near(M.perihelionLs(2026), 251.1687, 1e-3, 'perihelion Ls');
  assert.ok(M.inDustySeason(251) && M.inDustySeason(359.9) && !M.inDustySeason(32) && !M.inDustySeason(179.9));
  // Perihelion is where Mars is closest to the Sun: R_M is lower there than 10° either side.
  const t = M.nextLs(M.perihelionLs(2027), Date.parse('2026-12-06T00:00:00Z'));
  const r = M.orbit(t).rM;
  assert.ok(r < M.orbit(M.nextLs(M.perihelionLs(2027) - 10, t - 60 * 86400000)).rM && r < M.orbit(M.nextLs(M.perihelionLs(2027) + 10, t)).rM);
});

test('formatting', () => {
  assert.strictEqual(M.fmt(23.99425), '23:59:39');
  assert.strictEqual(M.fmt(-0.5), '23:30:00');
  assert.strictEqual(M.fmt(10.5, true), '10:30');
  assert.strictEqual(M.eastToWest(137.4416).toFixed(4), '222.5584');
});
