/* Mars Base Planner physics engine. Pure functions, no DOM. Works in the browser (window.MarsBase) and Node (module.exports).
 * Every constant carries a source in SOURCES below; see docs/base-planner.md. */
(function (root) {
  'use strict';
  var D2R = Math.PI / 180, SIGMA = 5.670374419e-8;

  /* ---- constants ---- */
  var C = {
    S1AU: 1361.0,            // W/m2, solar irradiance at 1 AU (NASA Mars Fact Sheet, Earth column)
    A_AU: 1.52366231,        // Mars semimajor axis, AU (NASA Fact Sheet, J2000 mean elements)
    ECC: 0.09341233,         // eccentricity (NASA Fact Sheet)
    OBLIQ: 25.19,            // deg (NASA Fact Sheet)
    LS_PERI: 251.0,          // Ls of perihelion, deg (Allison & McEwen 2000, rounded)
    SOLS_PER_YEAR: 668.6,    // sols in a Mars year (NASA Fact Sheet: 686.98 d / 1.0275 d)
    SOL_S: 88775.244,        // seconds in a sol (24.6597 h, NASA Fact Sheet)
    EARTH_DAY_PER_SOL: 1.0274912,
    P_REF: 610.0,            // Pa, MOLA areoid reference pressure (Smith et al. 2001 / MCD datum)
    H_SCALE: 11.0e3,         // m, NASA Fact Sheet scale height
    IR_TO_VIS: 2.6,          // IR(9.3um abs) -> visible(0.67um ext) column dust optical depth ratio (Montabone et al. 2015, Sec. 2.3.4/4)
    CDOD_MAX: 10.2,
    TAU_CLAMP: 6.0,          // Appelbaum & Flood flux tables stop at tau = 6
    Z_MAX: 85.0,             // and at zenith angle 85 deg
    SYNODIC_D: 779.94,       // days, Earth-Mars synodic period (NASA Fact Sheet)
    CO2_LATENT: 5.9e5,       // J/kg (Forget et al. 1999 MGCM value)
    EMISS: 0.98,
    RHOC: 1.2e6              // J/m3/K volumetric heat capacity, assumed (see docs)
  };

  // Appelbaum & Flood 1990 (NASA TM-103621) Table III: f(z,tau,al) = (1-al) * sum_k al^k sum_j zhat^j sum_i P[k][j][i] tau^i, zhat = z/100
  var P = [[
    [1.002800, -.228681, .019613, .000231, -.000130, .000003],
    [-.450073, 1.335955, -1.131691, .402126, -.063967, .003758],
    [5.566705, -16.912405, 13.739701, -4.756079, .743740, -.043159],
    [-22.471579, 64.909973, -52.509470, 17.997548, -2.786548, .160340],
    [36.334497, -101.800319, 79.895539, -26.762885, 4.074117, -.231476],
    [-20.420490, 53.207148, -39.949537, 12.977108, -1.931169, .107837]
  ], [
    [.009814, .226139, -.117733, .030579, -.004090, .000218],
    [-.156701, .396821, -.313648, .099227, -.013508, .000651],
    [1.361122, -3.758111, 3.007907, -.987457, .141693, -.007120],
    [-4.365924, 12.539251, -10.394165, 3.486452, -.513123, .027401],
    [5.991693, -17.498138, 14.291370, -4.765323, .703675, -.037960],
    [-2.915099, 8.275686, -6.593125, 2.173999, -.320308, .017335]
  ]];

  /** Global horizontal irradiance divided by (S cos z): the A&F polynomial without the (1-al) factor. */
  function transmit(zDeg, tau, al) {
    var z = Math.min(zDeg, C.Z_MAX) / 100, t = Math.min(Math.max(tau, 0.05), C.TAU_CLAMP), s = 0;
    for (var k = 0; k < 2; k++) {
      var ak = k ? al : 1;
      for (var j = 0; j < 6; j++) {
        var zj = Math.pow(z, j), row = P[k][j], ti = 1, acc = 0;
        for (var i = 0; i < 6; i++) { acc += row[i] * ti; ti *= t; }
        s += ak * zj * acc;
      }
    }
    return Math.max(s, 0);
  }

  /* ---- orbit: 669 sols starting at Ls = 0 ---- */
  var NS = 669, orbit = null;
  function buildOrbit() {
    if (orbit) return orbit;
    var e = C.ECC, ls = [], r = [], dec = [];
    var nu0 = ((0 - C.LS_PERI) % 360 + 360) % 360 * D2R;
    var E0 = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu0 / 2), Math.sqrt(1 + e) * Math.cos(nu0 / 2));
    var M0 = E0 - e * Math.sin(E0);
    for (var s = 0; s < NS; s++) {
      var M = M0 + 2 * Math.PI * (s + 0.5) / NS, E = M;
      for (var it = 0; it < 30; it++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
      var nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
      var L = ((nu / D2R + C.LS_PERI) % 360 + 360) % 360;
      ls.push(L);
      r.push(C.A_AU * (1 - e * Math.cos(E)));
      dec.push(Math.asin(Math.sin(C.OBLIQ * D2R) * Math.sin(L * D2R)));
    }
    return (orbit = { ls: ls, r: r, dec: dec });
  }

  /* ---- grids: callers pass decoded typed arrays (see data/base/manifest.json) ---- */
  function clampLat(lat) { return Math.max(-89.999, Math.min(89.999, lat)); }
  function wrapLon(lon) { return ((lon + 180) % 360 + 360) % 360 - 180; }

  function sampleSite(data, lat, lon) {
    lat = clampLat(lat); lon = wrapLon(lon);
    var s = { lat: lat, lon: lon };
    var i = Math.min(359, Math.floor((90 - lat) / 0.5)), j = Math.min(719, Math.floor((lon + 180) / 0.5));
    s.elev = data.topo[i * 720 + j];
    s.pressure = C.P_REF * Math.exp(-s.elev / C.H_SCALE);
    i = Math.min(179, Math.floor(90 - lat)); j = Math.min(359, Math.floor(lon + 180));
    s.ti = data.surf[i * 360 + j];
    s.albedo = data.surf[64800 + i * 360 + j] / 500;
    if (!s.ti) s.ti = 250;               // fallback only where the map has no value (flagged in UI)
    s.tiMissing = !data.surf[i * 360 + j];
    s.ice = { covered: Math.abs(lat) <= 60, layers: [null, null, null] };
    if (s.ice.covered) {
      var ii = Math.min(479, Math.floor((60 - lat) / 0.25)), jj = Math.min(1439, Math.floor((lon + 180) / 0.25));
      for (var k = 0; k < 3; k++) { var v = data.ice[k * 691200 + ii * 1440 + jj]; s.ice.layers[k] = v === 255 ? null : (v - 100) / 100; }
    }
    var di = Math.min(59, Math.floor((90 - lat) / 3)), dj = Math.min(59, Math.floor((lon + 180) / 6)), ny = data.dustYears.length;
    s.dust = [];
    for (var y = 0; y < ny; y++) {
      var a = new Float32Array(72);
      for (var b = 0; b < 72; b++) {
        var q = data.dust[(((y * 60 + di) * 60 + dj) * 72) + b];
        a[b] = q === 255 ? NaN : C.CDOD_MAX * Math.pow(q / 254, 2);
      }
      s.dust.push(a);
    }
    return s;
  }

  function quantile(arr, q) {
    var v = arr.filter(function (x) { return x === x; }).sort(function (a, b) { return a - b; });
    if (!v.length) return NaN;
    var p = (v.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p);
    return v[lo] + (v[hi] - v[lo]) * (p - lo);
  }

  /** Visible dust optical depth per 5-degree Ls bin (72 values) for a scenario key: 'median' | 'p90' | 'max' | 'min' | 'MY<nn>'. */
  function tauBins(site, key) {
    var out = new Float32Array(72), scale = C.IR_TO_VIS * site.pressure / C.P_REF;
    for (var b = 0; b < 72; b++) {
      var col = site.dust.map(function (a) { return a[b]; }), v;
      if (key === 'median') v = quantile(col, .5);
      else if (key === 'p90') v = quantile(col, .9);
      else if (key === 'max') v = quantile(col, 1);
      else if (key === 'min') v = quantile(col, 0);
      else { var yi = site.dustYears.indexOf(+String(key).replace('MY', '')); v = site.dust[yi][b]; if (v !== v) v = quantile(col, .5); }
      out[b] = v * scale;
    }
    return out;
  }
  function tauAtSols(bins) {
    var o = buildOrbit(), t = new Float32Array(NS);
    for (var s = 0; s < NS; s++) {
      var x = o.ls[s] / 5 - 0.5, b0 = Math.floor(x), f = x - b0;
      var a = bins[((b0 % 72) + 72) % 72], b = bins[(((b0 + 1) % 72) + 72) % 72];
      t[s] = a + (b - a) * f;
    }
    return t;
  }

  /** Daily solar energy for one Mars year, starting Ls = 0.
   *  opts: tilt (deg, equator-facing), nHour. Returns per-sol arrays (Wh/m2/sol) of horizontal global, array-plane, and the mean/peak. */
  function solarYear(site, tauSols, opts) {
    opts = opts || {};
    var o = buildOrbit(), tilt = (opts.tilt || 0) * D2R, nH = opts.nHour || 48;
    var phi = site.lat * D2R, al = site.albedo, solH = C.SOL_S / 3600 / nH;
    var horiz = new Float32Array(NS), plane = new Float32Array(NS), peak = new Float32Array(NS);
    // equator-facing tilt: mirror to the northern hemisphere
    var sg = phi >= 0 ? 1 : -1, phiN = Math.abs(phi), tiltPhi = phiN - tilt;
    for (var s = 0; s < NS; s++) {
      var d = o.dec[s] * sg, S0 = C.S1AU / (o.r[s] * o.r[s]), tau = tauSols[s], sH = 0, sP = 0, pk = 0;
      for (var h = 0; h < nH; h++) {
        var w = (h + 0.5) / nH * 2 * Math.PI - Math.PI;
        var cz = Math.sin(phiN) * Math.sin(d) + Math.cos(phiN) * Math.cos(d) * Math.cos(w);
        if (cz <= 0.0872) continue;                        // sun below 5 deg: beyond the model (z <= 85)
        var z = Math.acos(cz) / D2R;
        var Gh = S0 * cz * transmit(z, tau, al);
        var Gbn = S0 * Math.exp(-Math.min(Math.max(tau, 0.05), C.TAU_CLAMP) / cz);
        var Gbh = Math.min(Gbn * cz, Gh), Gd = Gh - Gbh;
        var Gp = Gh;
        if (tilt > 0) {
          var ci = Math.sin(d) * Math.sin(tiltPhi) + Math.cos(d) * Math.cos(tiltPhi) * Math.cos(w);
          Gp = Gbn * Math.max(ci, 0) + Gd * (1 + Math.cos(tilt)) / 2 + Gh * al * (1 - Math.cos(tilt)) / 2;
        }
        sH += Gh * solH; sP += Gp * solH; if (Gp > pk) pk = Gp;
      }
      horiz[s] = sH; plane[s] = sP; peak[s] = pk;
    }
    return { horiz: horiz, plane: plane, peak: peak };
  }

  /* ---- CO2 frost point (Forget et al. 1999 MGCM fit), P in Pa ---- */
  function frostPoint(P) { return 3182.48 / (23.3494 - Math.log(P / 100)); }

  /** Bare-surface 1-D thermal model (Kieffer-style) for one year after spin-up. Returns per-sol surface Tmin/Tmax and the CO2 frost cycle.
   *  Surface energy balance: absorbed sunlight = emitted IR + conduction (+ CO2 latent heat when the surface sits at the frost point). */
  function thermalYear(site, tauSols, opts) {
    opts = opts || {};
    var o = buildOrbit(), phi = site.lat * D2R, al = site.albedo, I = site.ti;
    var kc = I * I / C.RHOC, kappa = kc / C.RHOC, dskin = Math.sqrt(kappa * C.SOL_S / Math.PI);
    var N = 22, h = new Float64Array(N), zc = new Float64Array(N), z = 0, h0 = dskin * 0.25;
    for (var n = 0; n < N; n++) { h[n] = h0 * Math.pow(1.35, n); zc[n] = z + h[n] / 2; z += h[n]; }
    var T = new Float64Array(N).fill(opts.T0 || 205), Tn = new Float64Array(N), Tf = frostPoint(site.pressure), frost = 0;
    var nStep = 72, dt = C.SOL_S / nStep, years = opts.spinup === undefined ? 2 : opts.spinup;
    var Tmin = new Float32Array(NS), Tmax = new Float32Array(NS), frostSol = new Float32Array(NS);
    var lw = new Float64Array(N), up = new Float64Array(N), Cn = new Float64Array(N), cp = new Float64Array(N), dp = new Float64Array(N);
    for (n = 0; n < N; n++) { lw[n] = n > 0 ? kc / (zc[n] - zc[n - 1]) : 0; up[n] = n < N - 1 ? kc / (zc[n + 1] - zc[n]) : 0; Cn[n] = C.RHOC * h[n] / dt; }
    var gs = kc / (h[0] / 2), Ts = T[0], cosPhi = Math.cos(phi), sinPhi = Math.sin(phi);
    // implicit conduction step; surface enters layer 0 as flux G0 - G1*T0
    function step(G0, G1) {
      var b0 = Cn[0] + lw[0] + up[0] + G1;
      cp[0] = -up[0] / b0; dp[0] = (Cn[0] * T[0] + G0) / b0;
      for (var n = 1; n < N; n++) {
        var bn = Cn[n] + lw[n] + up[n], m = bn + lw[n] * cp[n - 1];
        cp[n] = -up[n] / m; dp[n] = (Cn[n] * T[n] + lw[n] * dp[n - 1]) / m;
      }
      Tn[N - 1] = dp[N - 1];
      for (n = N - 2; n >= 0; n--) Tn[n] = dp[n] - cp[n] * Tn[n + 1];
    }
    for (var y = 0; y <= years; y++) {
      for (var s = 0; s < NS; s++) {
        var dec = o.dec[s], S0 = C.S1AU / (o.r[s] * o.r[s]), tau = tauSols[s], lo = 1e9, hi = -1e9;
        for (var st = 0; st < nStep; st++) {
          var w = (st + 0.5) / nStep * 2 * Math.PI - Math.PI;
          var cz = sinPhi * Math.sin(dec) + cosPhi * Math.cos(dec) * Math.cos(w);
          var Sabs = cz > 0.0872 ? S0 * cz * transmit(Math.acos(cz) / D2R, tau, al) * (1 - al) : 0;
          var Tp = Ts;
          for (var it = 0; it < 3; it++) {
            var bb = 4 * C.EMISS * SIGMA * Tp * Tp * Tp, rad = C.EMISS * SIGMA * Math.pow(Tp, 4);
            var G0 = gs * (Sabs - rad + bb * Tp) / (bb + gs), G1 = gs * bb / (bb + gs);
            step(G0, G1);
            Tp = (Sabs - rad + bb * Tp + gs * Tn[0]) / (bb + gs);
          }
          var Tsurf = Tp;
          if (Tsurf < Tf || frost > 0) {
            var net = Sabs - C.EMISS * SIGMA * Math.pow(Tf, 4) - gs * (Tf - T[0]);   // W/m2 into frost (negative = condensing)
            if (net < 0 || frost > 0) {
              frost = Math.max(0, frost - net * dt / C.CO2_LATENT);
              if (frost > 0 || net < 0) { step(gs * Tf, gs); Tsurf = Tf; }
            }
          }
          for (n = 0; n < N; n++) T[n] = Tn[n];
          Ts = Tsurf;
          if (Ts < lo) lo = Ts; if (Ts > hi) hi = Ts;
        }
        if (y === years) { Tmin[s] = lo; Tmax[s] = hi; frostSol[s] = frost; }
      }
    }
    return { Tmin: Tmin, Tmax: Tmax, frost: frostSol, Tfrost: Tf };
  }

  /* ---- ISRU (sources in docs) ---- */
  var ISRU = {
    shipT: 1200,            // t, Starship propellant capacity (SpaceX Starship page)
    OF: 3.6,                // O2:CH4 mass ratio (Raptor, as publicly stated; see docs)
    plantKwhKg: 190 / (18.5 + 4.6),  // kWh per kg of CH4+O2: NASA 2023 "Kiloton Class ISRU": ~190 kW continuous for ~18.5 kg/h O2 + ~4.6 kg/h CH4
    waterKwhKgBorehole: 2 * 27.5 / (150000 / (20 * 30.4375 * 24)),  // NASA 2023: 150 t water in 20 months, 2 rigs x 27.5 kWe peak
    waterKwhKgRegolith: 55 / (3400 / (30.4375 * 24)),                  // NASA 2023: Water Extraction Rig, 3.4 t/month, ~55 kWe peak
    kilopowerKwe: 10,       // NASA Kilopower, 10 kWe unit
    waterPerCH4: 36 / 16,   // kg net water per kg CH4: CO2 + 4H2 -> CH4 + 2H2O, with Sabatier water recycled to the electrolyser
    co2PerCH4: 44 / 16
  };

  function isruRun(daily_kWh_per_sol, o) {
    // daily_kWh_per_sol: array (NS) of electrical energy available per sol (kWh). Returns cumulative propellant (t) over two years from start sol,
    // days to fill, and the energy cost per tonne.
    var ch4Frac = 1 / (1 + o.OF), waterPerKgProp = ISRU.waterPerCH4 * ch4Frac;
    var kwhPerKg = o.plantKwhKg + (o.waterSource === 'none' ? 0 : waterPerKgProp * o.waterKwhKg);
    var target = o.shipT * 1000, cum = [0], tot = 0, fillSol = null, start = o.startSol | 0;
    var nYears = o.years || 3;
    for (var k = 0; k < NS * nYears; k++) {
      var e = daily_kWh_per_sol[(start + k) % NS];
      tot += o.enabled === false ? 0 : e / kwhPerKg;     // kg
      cum.push(tot);
      if (fillSol === null && tot >= target) fillSol = k + 1 - (tot - target) / (e / kwhPerKg);
    }
    return { cumKg: cum, fillSols: fillSol, kwhPerKg: kwhPerKg, waterPerKgProp: waterPerKgProp, ch4Frac: ch4Frac };
  }

  /** Sols to fill a ship if production started at each sol of the year (circular, with fixed daily energy). */
  function fillByStart(daily, o) {
    var out = new Float32Array(NS), kwhPerKg = isruRun(daily, Object.assign({}, o, { years: 0 })).kwhPerKg, target = o.shipT * 1000;
    var tot = 0; for (var i = 0; i < NS; i++) tot += daily[i];
    var yrKg = tot / kwhPerKg;
    if (yrKg <= 0) return out.fill(NaN);
    for (var s = 0; s < NS; s++) {
      var acc = 0, k = 0, full = Math.floor(target / yrKg);
      acc = full * yrKg; k = full * NS;
      while (acc < target && k < NS * (full + 2)) { var e = daily[(s + k) % NS] / kwhPerKg; if (acc + e >= target) { k += (target - acc) / e; acc = target; break; } acc += e; k++; }
      out[s] = k;
    }
    return out;
  }

  var api = { C: C, ISRU: ISRU, NS: NS, transmit: transmit, buildOrbit: buildOrbit, sampleSite: sampleSite, tauBins: tauBins, tauAtSols: tauAtSols,
    solarYear: solarYear, thermalYear: thermalYear, frostPoint: frostPoint, isruRun: isruRun, fillByStart: fillByStart, quantile: quantile };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MarsBase = api;
})(typeof window !== 'undefined' ? window : globalThis);
