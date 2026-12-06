/* Mars24 time and season maths for the Mars Diary science pages.
 *
 * Follows NASA GISS "Mars24 Sunclock: Algorithm and Worked Examples" (page updated 2025-01-07),
 *   https://www.giss.nasa.gov/tools/mars24/help/algorithm.html
 * which implements Allison & McEwen (2000), Planet. Space Sci. 48, 215-235, and Allison (1997), GRL 24, 1967,
 * with GISS's later corrections. Step labels (A-1 ... D-6) match that page.
 *
 * Mission sol numbers use the NAIF mission-clock kernels (Sol 0 midnight, mission LMST):
 *   MSL:  https://naif.jpl.nasa.gov/pub/naif/MSL/kernels/sclk/msl_lmst_gc120806_v3.tsc
 *   M2020: https://naif.jpl.nasa.gov/pub/naif/MARS2020/kernels/sclk/m2020_lmst_jez_v3.tsc
 *
 * Everything here is computed from the time; nothing is fetched. R_M (D-2) is the Mars-Sun distance and must never be
 * shown as the Earth-Mars distance (that comes from JPL Horizons via /api/mars-distance).
 */
(function (root) {
  'use strict';
  var D2R = Math.PI / 180;
  var SOL_DAYS = 1.0274912517;                       // mean solar day, Earth days (C-2)
  var J2000_UTC_MS = Date.UTC(2000, 0, 1, 12, 0, 0);  // 2000-01-01 12:00 (used with TT-UTC to get seconds past J2000 TT)

  /* TAI-UTC (s) from IERS Bulletin C; dates are when each value took effect. No leap second since 2017-01-01. */
  var LEAPS = [[1972, 0, 10], [1972, 6, 11], [1973, 0, 12], [1974, 0, 13], [1975, 0, 14], [1976, 0, 15], [1977, 0, 16],
    [1978, 0, 17], [1979, 0, 18], [1980, 0, 19], [1981, 6, 20], [1982, 6, 21], [1983, 6, 22], [1985, 6, 23], [1988, 0, 24],
    [1990, 0, 25], [1991, 0, 26], [1992, 6, 27], [1993, 6, 28], [1994, 6, 29], [1996, 0, 30], [1997, 6, 31], [1999, 0, 32],
    [2006, 0, 33], [2009, 0, 34], [2012, 6, 35], [2015, 6, 36], [2017, 0, 37]].map(function (r) { return [Date.UTC(r[0], r[1], 1), r[2]]; });

  function mod(a, n) { return ((a % n) + n) % n; }
  function sin(d) { return Math.sin(d * D2R); }
  function cos(d) { return Math.cos(d * D2R); }

  /* A-2 */
  function jdUT(ms) { return 2440587.5 + ms / 86400000; }

  /* A-3, A-4: TT - UTC in seconds. Table after 1972, GISS polynomial before. */
  function ttMinusUtc(ms) {
    if (ms < LEAPS[0][0]) {
      var T = (jdUT(ms) - 2451545.0) / 36525;
      return 64.184 + 59 * T - 51.2 * T * T - 67.1 * T * T * T - 16.4 * T * T * T * T;
    }
    var tai = LEAPS[0][1];
    for (var i = 0; i < LEAPS.length && LEAPS[i][0] <= ms; i++) tai = LEAPS[i][1];
    return tai + 32.184;
  }

  /* A-5 */
  function jdTT(ms) { return jdUT(ms) + ttMinusUtc(ms) / 86400; }

  /* Seconds past J2000 on the TT scale (ET differs from TT by < 2 ms). */
  function etSeconds(ms) { return (ms - J2000_UTC_MS) / 1000 + ttMinusUtc(ms); }

  var PBS = [[0.0071, 2.2353, 49.409], [0.0057, 2.7543, 168.173], [0.0039, 1.1177, 191.837], [0.0037, 15.7866, 21.736],
    [0.0021, 2.1354, 15.704], [0.0020, 2.4694, 95.528], [0.0018, 32.8493, 49.095]];

  /* B-1 ... D-4 for an instant. Angles in degrees. */
  function orbit(ms) {
    var jd = jdTT(ms), dt = jd - 2451545.0;                       // A-6
    var M = mod(19.3871 + 0.52402073 * dt, 360);                   // B-1
    var aFMS = mod(270.3871 + 0.524038496 * dt, 360);              // B-2
    var pbs = 0;
    for (var i = 0; i < PBS.length; i++) pbs += PBS[i][0] * cos(0.985626 * dt / PBS[i][1] + PBS[i][2]);  // B-3
    var nuM = (10.691 + 3.0e-7 * dt) * sin(M) + 0.623 * sin(2 * M) + 0.050 * sin(3 * M) + 0.005 * sin(4 * M) +
      0.0005 * sin(5 * M) + pbs;                                   // B-4
    var Ls = mod(aFMS + nuM, 360);                                 // B-5
    var eot = 2.861 * sin(2 * Ls) - 0.071 * sin(4 * Ls) + 0.002 * sin(6 * Ls) - nuM;   // C-1, degrees
    var msd = (jd - 2451549.5) / SOL_DAYS + 44796.0 - 0.0009626;   // Mars Sol Date
    var mst = mod(24 * msd, 24);                                   // C-2, Airy Mean Time = MTC, hours
    var decl = Math.asin(0.42565 * sin(Ls)) / D2R + 0.25 * sin(Ls);           // D-1
    var rM = 1.52367934 * (1.00436 - 0.09309 * cos(M) - 0.004336 * cos(2 * M) - 0.00031 * cos(3 * M) - 0.00003 * cos(4 * M)); // D-2 (Mars-Sun)
    var lM = mod(Ls + 85.061 - 0.015 * sin(71 + 2 * Ls) - 5.5e-6 * dt, 360);  // D-3
    var bM = -(1.8497 - 2.23e-5 * dt) * sin(Ls - 144.50 + 2.57e-6 * dt);       // D-4
    var subsolar = mod(mst * 15 + eot + 180, 360);                 // C-5, degrees west
    return { jdTT: jd, dtJ2000: dt, M: M, aFMS: aFMS, pbs: pbs, nuM: nuM, Ls: Ls, eotDeg: eot, eotHours: eot / 15,
      msd: msd, mtc: mst, decl: decl, rM: rM, lM: lM, bM: bM, subsolarW: subsolar };
  }

  /* C-3, C-4, D-5, D-6 at a site. lonWest: planetographic longitude in degrees WEST; latN: planetographic latitude. */
  function site(ms, lonWest, latN, o) {
    o = o || orbit(ms);
    var lmst = mod(o.mtc - lonWest / 15, 24);
    var ltst = mod(lmst + o.eotHours, 24);
    var out = { lmst: lmst, ltst: ltst, localMsd: o.msd - lonWest / 360 };
    if (typeof latN === 'number') {
      var H = lonWest - o.subsolarW;
      var cz = sin(o.decl) * sin(latN) + cos(o.decl) * cos(latN) * cos(H);
      out.zenith = Math.acos(Math.max(-1, Math.min(1, cz))) / D2R;
      out.elevation = 90 - out.zenith;
      out.azimuth = mod(Math.atan2(sin(H), cos(latN) * Math.tan(o.decl * D2R) - sin(latN) * cos(H)) / D2R, 360);
    }
    return out;
  }

  function eastToWest(lonEast) { return mod(360 - lonEast, 360); }

  /* Mission clocks from the NAIF LMST kernels: ET (s past J2000) of Sol 0 midnight, and ET seconds per mission sol. */
  var MISSIONS = {
    curiosity: { name: 'Curiosity', et0: 397446666.183, midnightUtc: '2012-08-05T13:49:59Z', secPerSol: 88775.244,
      landingUtc: '2012-08-06T05:17:55Z', site: 'Bradbury Landing, Gale crater', lonEast: 137.4416, latN: -4.5895, hemisphere: 'south' },
    perseverance: { name: 'Perseverance', et0: 666894324.991, midnightUtc: '2021-02-18T04:24:15.806Z', secPerSol: 88775.244,
      landingUtc: '2021-02-18T20:32:16.064Z', site: 'Octavia E. Butler Landing, Jezero crater', lonEast: 77.4509, latN: 18.4447, hemisphere: 'north' }
  };
  function missionClock(ms, key) {
    var m = MISSIONS[key], x = (etSeconds(ms) - m.et0) / m.secPerSol, sol = Math.floor(x);
    return { sol: sol, lmst: (x - sol) * 24 };
  }

  /* Seasons. Ls 0/90/180/270 = northern spring equinox / summer solstice / autumn equinox / winter solstice (GISS notes). */
  var NORTH = ['spring', 'summer', 'autumn', 'winter'], SOUTH = ['autumn', 'winter', 'spring', 'summer'];
  function season(Ls, hemisphere) {
    var q = Math.floor(mod(Ls, 360) / 90);
    return hemisphere === 'south' ? SOUTH[q] : NORTH[q];
  }
  function perihelionLs(year) { return 251.0 + 0.0064891 * (year - 2000); }
  function aphelionLs(year) { return mod(perihelionLs(year) + 180, 360); }
  /* Dusty season: southern spring and summer, Ls ~180-360 (NASA). Not a guarantee of storms. */
  function inDustySeason(Ls) { return mod(Ls, 360) >= 180; }

  /* Next instant (ms) after fromMs when Ls reaches target (degrees). Ls rises monotonically, ~0.4-0.7 deg/day. */
  function nextLs(target, fromMs) {
    var DAY = 86400000, gap = function (t) { return mod(target - orbit(t).Ls, 360); };
    var a = fromMs, ga = gap(a);
    if (ga < 1e-9) { a += DAY; ga = gap(a); }
    var b = a;
    for (var i = 0; i < 800; i++) { var t = b + DAY, g = gap(t); if (g > ga + 180) { break; } b = t; ga = g; }
    var lo = b, hi = b + DAY;                  // gap wraps from ~0 to ~360 between lo and hi
    for (var k = 0; k < 40; k++) { var mid = (lo + hi) / 2; if (gap(mid) > 180) hi = mid; else lo = mid; }
    return Math.round((lo + hi) / 2);
  }

  /* Mars Year number (Clancy et al. 2000 convention: MY 1 began at Ls 0 on 11 April 1955). */
  var MY1_MS = Date.UTC(1955, 3, 11, 0, 0, 0), MARS_YEAR_DAYS = 686.9711;
  function marsYear(ms) {
    var n = (ms - MY1_MS) / 86400000 / MARS_YEAR_DAYS;
    return 1 + Math.round(n - orbit(ms).Ls / 360);
  }

  function hms(h) {
    h = mod(h, 24);
    var s = Math.floor(h * 3600 + 1e-7);
    return { h: Math.floor(s / 3600) % 24, m: Math.floor(s / 60) % 60, s: s % 60 };
  }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function fmt(h, noSeconds) { var t = hms(h); return p2(t.h) + ':' + p2(t.m) + (noSeconds ? '' : ':' + p2(t.s)); }

  var api = { jdUT: jdUT, jdTT: jdTT, ttMinusUtc: ttMinusUtc, etSeconds: etSeconds, orbit: orbit, site: site, eastToWest: eastToWest,
    MISSIONS: MISSIONS, missionClock: missionClock, season: season, perihelionLs: perihelionLs, aphelionLs: aphelionLs,
    inDustySeason: inDustySeason, nextLs: nextLs, marsYear: marsYear, hms: hms, fmt: fmt, mod: mod, SOL_DAYS: SOL_DAYS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Mars24 = api;
})(typeof window !== 'undefined' ? window : this);
