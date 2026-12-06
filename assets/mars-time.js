/* Mars time, season and Earth-Mars distance for the Live Mars Window.
 *
 * Mars time follows the published NASA GISS "Mars24 Sunclock" algorithm:
 *   Allison, M. & McEwen, M. (2000), Planet. Space Sci. 48, 215-235  (Ls, equation of time, declination)
 *   Allison, M. (1997), Geophys. Res. Lett. 24, 1967                 (coordinated Mars time)
 *   https://www.giss.nasa.gov/tools/mars24/help/algorithm.html
 * Earth-Mars distance uses the JPL approximate Keplerian elements for 1800-2050
 *   (E. M. Standish, "Keplerian Elements for Approximate Positions of the Major Planets").
 * Everything here is computed in the browser; no network needed.
 */
(function (root) {
  'use strict';
  var D2R = Math.PI / 180;
  var TT_MINUS_UTC = 69.184;               // seconds: 37 s leap seconds (TAI-UTC, since 2017) + 32.184 s (TT-TAI)
  var AU_KM = 149597870.7, C_KM_S = 299792.458;

  function rad(d) { return d * D2R; }
  function mod(a, n) { return ((a % n) + n) % n; }

  /* Julian date (TT) from a JS Date or ms timestamp. */
  function jdTT(ms) { return ms / 86400000 + 2440587.5 + TT_MINUS_UTC / 86400; }

  /* Mars Sol Date (Mars24 eq. 34) */
  function msd(jd) { return (jd - 2451549.5) / 1.0274912517 + 44796.0 - 0.0009626; }

  var PBS = [  // [amplitude deg, tau days, phase deg] planetary perturbers (Allison & McEwen 2000 table 4)
    [0.0071, 2.2353, 49.409], [0.0057, 2.7543, 168.173], [0.0039, 1.1177, 191.837], [0.0037, 15.7866, 21.736],
    [0.0021, 2.1354, 15.704], [0.0020, 2.4694, 95.528], [0.0018, 32.8493, 49.095]];

  /* Ls, equation of time (hours) and solar declination (deg) at a given instant. */
  function solar(jd) {
    var dt = jd - 2451545.0;
    var M = mod(19.3871 + 0.52402073 * dt, 360);              // mean anomaly
    var aFMS = mod(270.3863 + 0.52403840 * dt, 360);          // fictitious mean sun angle
    var pbs = 0, i;
    for (i = 0; i < PBS.length; i++) pbs += PBS[i][0] * Math.cos(rad(0.985626 * dt / PBS[i][1] + PBS[i][2]));
    var nuM = (10.691 + 3.0e-7 * dt) * Math.sin(rad(M)) + 0.623 * Math.sin(rad(2 * M)) + 0.050 * Math.sin(rad(3 * M)) +
      0.005 * Math.sin(rad(4 * M)) + 0.0005 * Math.sin(rad(5 * M)) + pbs;   // equation of center, degrees
    var Ls = mod(aFMS + nuM, 360);
    var eotDeg = 2.861 * Math.sin(rad(2 * Ls)) - 0.071 * Math.sin(rad(4 * Ls)) + 0.002 * Math.sin(rad(6 * Ls)) - nuM;
    var decl = Math.asin(0.42565 * Math.sin(rad(Ls))) / D2R + 0.25 * Math.sin(rad(Ls));
    return { Ls: Ls, eotHours: eotDeg / 15, decl: decl };
  }

  function hms(h) {
    h = mod(h, 24);
    var s = Math.floor(h * 3600 + 1e-6);
    return { h: Math.floor(s / 3600) % 24, m: Math.floor(s / 60) % 60, s: s % 60 };
  }
  function fmt(h) { var t = hms(h); return p2(t.h) + ':' + p2(t.m) + ':' + p2(t.s); }
  function p2(n) { return (n < 10 ? '0' : '') + n; }

  /* lonEast: planetographic east longitude of the rover, degrees. Returns local mean/true solar time and solar geometry. */
  function marsNow(ms, lonEast, lat, solZeroMsd) {
    var jd = jdTT(ms), sun = solar(jd), md = msd(jd);
    var mtc = mod(md, 1) * 24;                                // Coordinated Mars Time (Airy mean time), hours
    var lmst = mod(mtc + lonEast / 15, 24);                   // local mean solar time
    var ltst = mod(lmst + sun.eotHours, 24);                  // local true solar time
    var localDate = md + lonEast / 360;                       // Mars solar date at the site
    var out = { msd: md, mtc: mtc, lmst: lmst, ltst: ltst, Ls: sun.Ls, decl: sun.decl, eotHours: sun.eotHours, localDate: localDate };
    if (typeof solZeroMsd === 'number') out.sol = Math.floor(localDate) - solZeroMsd;
    if (typeof lat === 'number') {
      var phi = rad(lat), del = rad(sun.decl), H = rad((ltst - 12) * 15);
      out.sunAlt = Math.asin(Math.sin(phi) * Math.sin(del) + Math.cos(phi) * Math.cos(del) * Math.cos(H)) / D2R;
      var c = -Math.tan(phi) * Math.tan(del);
      if (c >= 1) out.polar = 'night'; else if (c <= -1) out.polar = 'day';
      else { var h0 = Math.acos(c) / D2R / 15; out.sunriseLtst = 12 - h0; out.sunsetLtst = 12 + h0; }
    }
    return out;
  }

  function season(ls) {   // northern-hemisphere names; the southern season is the opposite
    var q = Math.floor(mod(ls, 360) / 90);
    return { north: ['spring', 'summer', 'autumn', 'winter'][q], south: ['autumn', 'winter', 'spring', 'summer'][q] };
  }

  /* Standish approximate elements, 1800-2050: [value at J2000, rate per Julian century] */
  var EL = {
    earth: { a: [1.00000261, 0.00000562], e: [0.01671123, -0.00004392], I: [-0.00001531, -0.01294668], L: [100.46457166, 35999.37244981], w: [102.93768193, 0.32327364], O: [0.0, 0.0] },
    mars: { a: [1.52371034, 0.00001847], e: [0.09339410, 0.00007882], I: [1.84969142, -0.00813131], L: [-4.55343205, 19140.30268499], w: [-23.94362959, 0.44441088], O: [49.55953891, -0.29257343] }
  };
  function helio(el, T) {
    function v(k) { return el[k][0] + el[k][1] * T; }
    var a = v('a'), e = v('e'), I = rad(v('I')), L = v('L'), w = v('w'), O = rad(v('O'));
    var om = rad(w) - O, M = rad(mod(L - w + 180, 360) - 180), E = M + e * Math.sin(M), k;
    for (k = 0; k < 12; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    var x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E);
    var co = Math.cos(om), so = Math.sin(om), cO = Math.cos(O), sO = Math.sin(O), cI = Math.cos(I);
    return [(co * cO - so * sO * cI) * x + (-so * cO - co * sO * cI) * y,
            (co * sO + so * cO * cI) * x + (-so * sO + co * cO * cI) * y,
            (so * Math.sin(I)) * x + (co * Math.sin(I)) * y];
  }
  /* Distance between the Earth-Moon barycentre and Mars at a given time. */
  function earthMars(ms) {
    var T = (jdTT(ms) - 2451545.0) / 36525;
    var e = helio(EL.earth, T), m = helio(EL.mars, T);
    var d = Math.sqrt(Math.pow(m[0] - e[0], 2) + Math.pow(m[1] - e[1], 2) + Math.pow(m[2] - e[2], 2));
    return { au: d, km: d * AU_KM, lightSeconds: d * AU_KM / C_KM_S };
  }

  var api = { jdTT: jdTT, msd: msd, solar: solar, marsNow: marsNow, season: season, earthMars: earthMars, fmt: fmt, hms: hms, mod: mod };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MarsTime = api;
})(typeof window !== 'undefined' ? window : this);
