// Mars Diary - Earth to Mars trip planner: physics core (no DOM, runs in the browser and in Node).
//
// Ephemerides: E. M. Standish, "Keplerian Elements for Approximate Positions of the Major Planets",
// JPL Solar System Dynamics, Table 1 (valid 1800 AD - 2050 AD), https://ssd.jpl.nasa.gov/planets/approx_pos.html
// Transfer: Lambert problem, universal-variable method (Bate, Mueller & White 1971; Curtis, "Orbital
// Mechanics for Engineering Students", Alg. 5.2), zero-revolution, prograde, patched conics.
// Everything is a two-body, impulsive, heliocentric approximation: good for mission-concept numbers, not for navigation.

export const MU_SUN = 1.32712440018e11;        // km^3/s^2 (IAU 2015 / DE440)
export const AU = 149597870.7;                 // km
export const EARTH = { mu: 398600.4418, R: 6378.137 };   // km^3/s^2, km
export const MARS = { mu: 42828.375816, R: 3389.5 };     // km^3/s^2, km
export const G0 = 9.80665;                     // m/s^2
const D2R = Math.PI / 180;
const TAU = 2 * Math.PI;

// [a0, adot, e0, edot, I0, Idot, L0, Ldot, varpi0, varpidot, Omega0, Omegadot]  (au, deg, per Julian century)
export const ELEMENTS = {
  earth: [1.00000261, 0.00000562, 0.01671123, -0.00004392, -0.00001531, -0.01294668, 100.46457166, 35999.37244981, 102.93768193, 0.32327364, 0.0, 0.0], // EM barycentre
  mars:  [1.52371034, 0.00001847, 0.09339410, 0.00007882, 1.84969142, -0.00813131, -4.55343205, 19140.30268499, -23.94362959, 0.44441088, 49.55953891, -0.29257343],
  venus: [0.72333566, 0.00000390, 0.00677672, -0.00004107, 3.39467605, -0.00078890, 181.97909950, 58517.81538729, 131.60246718, 0.00268329, 76.67984255, -0.27769418],
  mercury: [0.38709927, 0.00000037, 0.20563593, 0.00001906, 7.00497902, -0.00594749, 252.25032350, 149472.67411175, 77.45779628, 0.16047689, 48.33076593, -0.12534081],
};

export const jdFromMs = (ms) => ms / 86400000 + 2440587.5;
export const msFromJd = (jd) => (jd - 2440587.5) * 86400000;
export const jdFromISO = (s) => jdFromMs(Date.parse(s.length <= 10 ? s + "T00:00:00Z" : s));
export const isoFromJd = (jd) => new Date(msFromJd(jd)).toISOString().slice(0, 10);

const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vscale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const vnorm = (a) => Math.sqrt(vdot(a, a));
export const V = { sub: vsub, add: vadd, scale: vscale, dot: vdot, cross: vcross, norm: vnorm };

/** Heliocentric ecliptic-J2000 position (km) of a planet at Julian date jd (TDB ~ UT, difference < 70 s). */
export function planetPos(name, jd) {
  const el = ELEMENTS[name];
  const T = (jd - 2451545.0) / 36525;
  const a = (el[0] + el[1] * T) * AU, e = el[2] + el[3] * T, I = (el[4] + el[5] * T) * D2R;
  const L = el[6] + el[7] * T, varpi = el[8] + el[9] * T, Om = (el[10] + el[11] * T) * D2R;
  const w = varpi * D2R - Om;
  let M = ((L - varpi) % 360 + 540) % 360 - 180; M *= D2R;
  let E = M + e * Math.sin(M);
  for (let i = 0; i < 30; i++) {
    const dE = (M - (E - e * Math.sin(E))) / (1 - e * Math.cos(E));
    E += dE;
    if (Math.abs(dE) < 1e-12) break;
  }
  const xp = a * (Math.cos(E) - e), yp = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const cw = Math.cos(w), sw = Math.sin(w), cO = Math.cos(Om), sO = Math.sin(Om), cI = Math.cos(I), sI = Math.sin(I);
  return [
    (cw * cO - sw * sO * cI) * xp + (-sw * cO - cw * sO * cI) * yp,
    (cw * sO + sw * cO * cI) * xp + (-sw * sO + cw * cO * cI) * yp,
    (sw * sI) * xp + (cw * sI) * yp,
  ];
}

/** Position (km) and velocity (km/s): velocity by central difference of the same ephemeris (dt = 0.05 d). */
export function planetState(name, jd) {
  const h = 0.05, p0 = planetPos(name, jd - h), p1 = planetPos(name, jd + h);
  return { r: planetPos(name, jd), v: vscale(vsub(p1, p0), 1 / (2 * h * 86400)) };
}

// ---------------------------------------------------------------- Stumpff + Lambert
function stumpff(z) {
  if (z > 1e-9) { const s = Math.sqrt(z); return [(1 - Math.cos(s)) / z, (s - Math.sin(s)) / (s * s * s)]; }
  if (z < -1e-9) { const s = Math.sqrt(-z); return [(Math.cosh(s) - 1) / -z, (Math.sinh(s) - s) / (s * s * s)]; }
  return [0.5 - z / 24, 1 / 6 - z / 120];
}

/**
 * Lambert's problem, prograde (about +z, the ecliptic north), zero revolutions.
 * r1, r2 in km, tofSec in s. Returns {v1, v2} in km/s or null if no solution (e.g. 180-degree singularity).
 */
export function lambert(r1, r2, tofSec, mu = MU_SUN) {
  const n1 = vnorm(r1), n2 = vnorm(r2);
  const cosd = Math.max(-1, Math.min(1, vdot(r1, r2) / (n1 * n2)));
  let dth = Math.acos(cosd);
  if (vcross(r1, r2)[2] < 0) dth = TAU - dth;
  const sind = Math.sin(dth);
  if (Math.abs(sind) < 1e-7) return null;
  const A = sind * Math.sqrt((n1 * n2) / (1 - cosd));
  const sm = Math.sqrt(mu);
  const yOf = (z, C, S) => n1 + n2 + (A * (z * S - 1)) / Math.sqrt(C);
  const F = (z) => {
    const [C, S] = stumpff(z); const y = yOf(z, C, S);
    if (y < 0) return -Infinity;
    return Math.pow(y / C, 1.5) * S + A * Math.sqrt(y) - sm * tofSec;
  };
  let lo = -300, hi = 4 * Math.PI * Math.PI - 1e-6;
  if (!(F(hi) > 0)) return null;           // would need more than the zero-revolution maximum time
  for (let i = 0; i < 200; i++) {
    const mid = 0.5 * (lo + hi);
    if (F(mid) < 0) lo = mid; else hi = mid;
    if (hi - lo < 1e-13) break;
  }
  const z = 0.5 * (lo + hi);
  const [C, S] = stumpff(z); const y = yOf(z, C, S);
  if (!(y > 0)) return null;
  const f = 1 - y / n1, g = A * Math.sqrt(y / mu), gd = 1 - y / n2;
  const v1 = vscale(vsub(r2, vscale(r1, f)), 1 / g);
  const v2 = vscale(vsub(vscale(r2, gd), r1), 1 / g);
  return { v1, v2, dtheta: dth, z };
}

/** Two-body propagation (universal variables, Curtis Alg. 3.3/3.4). Returns {r, v}. */
export function propagate(r0, v0, dtSec, mu = MU_SUN) {
  const R0 = vnorm(r0), V0 = vnorm(v0), vr0 = vdot(r0, v0) / R0, alpha = 2 / R0 - (V0 * V0) / mu, sm = Math.sqrt(mu);
  let chi = sm * Math.abs(alpha) * dtSec;
  if (Math.abs(alpha) < 1e-18) chi = sm * dtSec / R0;
  for (let i = 0; i < 60; i++) {
    const z = alpha * chi * chi, [C, S] = stumpff(z);
    const Fv = (R0 * vr0 / sm) * chi * chi * C + (1 - alpha * R0) * chi ** 3 * S + R0 * chi - sm * dtSec;
    const dF = (R0 * vr0 / sm) * chi * (1 - z * S) + (1 - alpha * R0) * chi * chi * C + R0;
    const d = Fv / dF; chi -= d;
    if (Math.abs(d) < 1e-9) break;
  }
  const z = alpha * chi * chi, [C, S] = stumpff(z);
  const f = 1 - chi * chi / R0 * C, g = dtSec - chi ** 3 * S / sm;
  const r = vadd(vscale(r0, f), vscale(v0, g)), Rn = vnorm(r);
  const fd = sm / (Rn * R0) * (z * S - 1) * chi, gd = 1 - chi * chi / Rn * C;
  return { r, v: vadd(vscale(r0, fd), vscale(v0, gd)) };
}

// ---------------------------------------------------------------- trip evaluation
export const DEFAULT_SHIP = {
  dry: 120,          // t, ship dry mass (public estimates 100-130 t; editable)
  payload: 100,      // t delivered to Mars
  prop: 1200,        // t of propellant in the ship after LEO refuelling
  isp: 380,          // s, Raptor Vacuum (SpaceX-stated ~380 s; DLR analysis ~375 s)
  mcc: 0.05,         // km/s of mid-course corrections / margin
  edl: 0.8,          // km/s of propulsive Mars landing burn after aero-entry
  reserve: 5,        // % of loaded propellant held back (boil-off, residuals)
  entryMax: 7.5,     // km/s maximum Mars entry speed assumed survivable (SpaceX figure cited in Sci. Rep. 2024)
  leoAlt: 300,       // km parking-orbit altitude
  tanker: 100,       // t propellant delivered to LEO per tanker flight
  entryAlt: 125,     // km entry-interface altitude at Mars
};

/** Burn from a circular parking orbit to hyperbolic excess speed vinf (km/s). Returns km/s. */
export function departureDv(vinf, altKm = 300) {
  const r = EARTH.R + altKm, vc = Math.sqrt(EARTH.mu / r);
  return Math.sqrt(vinf * vinf + 2 * EARTH.mu / r) - vc;
}
/** Inertial speed at the Mars entry interface given arrival v-infinity (km/s). */
export function entrySpeed(vinf, altKm = 125) {
  return Math.sqrt(vinf * vinf + 2 * MARS.mu / (MARS.R + altKm));
}

/** Ideal rocket equation budget for the ship. Masses in tonnes, dv in km/s. */
export function shipBudget(ship, dvDep, vEntry) {
  const s = { ...DEFAULT_SHIP, ...ship };
  const ve = s.isp * G0 / 1000;                       // km/s
  const mFinal = s.dry + s.payload;
  const usable = s.prop * (1 - s.reserve / 100);
  const dvAvail = ve * Math.log((mFinal + usable) / mFinal);
  const dvReq = dvDep + s.mcc + s.edl;
  const propNeeded = mFinal * (Math.exp(dvReq / ve) - 1);
  const payMax = usable / (Math.exp(dvReq / ve) - 1) - s.dry;
  const dvOk = dvReq <= dvAvail, entryOk = vEntry <= s.entryMax;
  return { dvAvail, dvReq, propNeeded, usable, margin: usable - propNeeded, marginDv: dvAvail - dvReq,
           payMax, dvOk, entryOk, feasible: dvOk && entryOk, tankers: Math.ceil(s.prop / s.tanker) };
}

/** Full evaluation of one (departure, arrival) pair, JD values. Returns null if unsolvable. */
export function evalTrip(depJd, arrJd, ship = DEFAULT_SHIP, eph) {
  const E = eph?.dep ?? planetState("earth", depJd), M = eph?.arr ?? planetState("mars", arrJd);
  const sol = lambert(E.r, M.r, (arrJd - depJd) * 86400);
  if (!sol) return null;
  const s = { ...DEFAULT_SHIP, ...ship };
  const vInfDep = vnorm(vsub(sol.v1, E.v)), vInfArr = vnorm(vsub(sol.v2, M.v));
  const dvDep = departureDv(vInfDep, s.leoAlt), vEntry = entrySpeed(vInfArr, s.entryAlt);
  const out = {
    depJd, arrJd, tof: arrJd - depJd, c3: vInfDep * vInfDep, vInfDep, vInfArr, dvDep, vEntry,
    typeI: sol.dtheta < Math.PI, transferAngle: sol.dtheta / D2R, v1: sol.v1, v2: sol.v2, r1: E.r, r2: M.r,
    vE: E.v, vM: M.v,
  };
  out.ship = shipBudget(s, dvDep, vEntry);
  return out;
}

/** Heliocentric transfer-arc points (km) sampled over the flight, for drawing. */
export function transferArc(trip, n = 240) {
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(propagate(trip.r1, trip.v1, (trip.tof * 86400 * i) / n).r);
  return pts;
}

/** Closed orbit polyline (km) of a planet around the given date. */
export function orbitLine(name, jd, n = 360) {
  const el = ELEMENTS[name], per = 36525 * 360 / el[7];   // days
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(planetPos(name, jd + (per * i) / n));
  return pts;
}

// ---------------------------------------------------------------- porkchop grid
/**
 * Evaluate a departure x arrival grid. depStart/depSpan/arrStart/arrSpan in JD/days.
 * Returns typed arrays indexed [row*nx + col], row = arrival index.
 */
export function porkchop({ depStart, depSpan, arrStart, arrSpan, nx = 150, ny = 150, ship = DEFAULT_SHIP, minTof = 60 }) {
  const N = nx * ny, c3 = new Float32Array(N).fill(NaN), vinf = new Float32Array(N).fill(NaN),
    dvt = new Float32Array(N).fill(NaN), vent = new Float32Array(N).fill(NaN), ok = new Uint8Array(N), t1 = new Uint8Array(N);
  const s = { ...DEFAULT_SHIP, ...ship };
  const dep = [], arr = [];
  for (let i = 0; i < nx; i++) { const jd = depStart + (depSpan * i) / (nx - 1); dep.push({ jd, st: planetState("earth", jd) }); }
  for (let j = 0; j < ny; j++) { const jd = arrStart + (arrSpan * j) / (ny - 1); arr.push({ jd, st: planetState("mars", jd) }); }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const tof = arr[j].jd - dep[i].jd;
    if (tof < minTof) continue;
    const sol = lambert(dep[i].st.r, arr[j].st.r, tof * 86400);
    if (!sol || Math.abs(sol.dtheta / D2R - 180) < SINGULAR_BAND_DEG) continue;
    const vd = vnorm(vsub(sol.v1, dep[i].st.v)), va = vnorm(vsub(sol.v2, arr[j].st.v)), k = j * nx + i;
    c3[k] = vd * vd; vinf[k] = va; t1[k] = sol.dtheta < Math.PI ? 1 : 0;
    const dvd = departureDv(vd, s.leoAlt), ve = entrySpeed(va, s.entryAlt);
    vent[k] = ve; dvt[k] = dvd + s.mcc + s.edl;
    ok[k] = shipBudget(s, dvd, ve).feasible ? 1 : 0;
  }
  return { nx, ny, c3, vinf, dv: dvt, vent, ok, typeI: t1, depStart, depSpan, arrStart, arrSpan };
}

/** Narrowed minimisation of C3 near a seed (Nelder-Mead-free: coarse-to-fine grid refinement). */
export const SINGULAR_BAND_DEG = 1.5;   // transfer angles within this many degrees of 180 are masked (plane undefined)
export function minimiseC3(depLo, depHi, tofLo, tofHi, { typeI = null, steps = 5 } = {}) {
  let best = null;
  let [dl, dh, tl, th] = [depLo, depHi, tofLo, tofHi];
  for (let it = 0; it < steps; it++) {
    const nd = 41, nt = 41; best = null;
    for (let i = 0; i < nd; i++) for (let j = 0; j < nt; j++) {
      const d = dl + ((dh - dl) * i) / (nd - 1), t = tl + ((th - tl) * j) / (nt - 1);
      const tr = evalTrip(d, d + t);
      if (!tr || Math.abs(tr.transferAngle - 180) < SINGULAR_BAND_DEG || (typeI !== null && tr.typeI !== typeI)) continue;
      if (!best || tr.c3 < best.c3) best = tr;
    }
    if (!best) return null;
    const wd = (dh - dl) / 8, wt = (th - tl) / 8;
    dl = best.depJd - wd; dh = best.depJd + wd; tl = Math.max(30, best.tof - wt); th = best.tof + wt;
  }
  return best;
}

// ---------------------------------------------------------------- published reference data
/**
 * Rows of NASA/TM-2010-216764 (Burke, Falck & McGuire, "Interplanetary Mission Design Handbook: Earth-to-Mars Mission
 * Opportunities 2026 to 2045", NASA Glenn, Oct 2010), Tables 2-11, as printed:
 * [opportunity, transfer type (1|2), departure m/d/yy, arrival m/d/yy, C3 km2/s2, Mars arrival v-infinity km/s].
 * Each opportunity lists: Type 1 min C3, Type 2 min C3, Type 1 min v-inf, Type 2 min v-inf (in that order).
 */
export const NASA_TM_ROWS = [
  [2026, 1, "11/14/26", "8/9/27", 11.11, 2.915],
  [2026, 2, "10/31/26", "8/19/27", 9.144, 2.729],
  [2026, 1, "11/14/26", "8/9/27", 11.11, 2.915],
  [2026, 2, "11/6/26", "9/8/27", 9.646, 2.565],
  [2028, 1, "12/10/28", "7/20/29", 9.048, 4.892],
  [2028, 2, "12/2/28", "10/16/29", 8.928, 3.261],
  [2028, 1, "1/17/29", "9/2/29", 24.12, 3.593],
  [2028, 2, "11/20/28", "9/18/29", 9.315, 2.966],
  [2031, 1, "1/28/31", "8/6/31", 9.0, 5.541],
  [2031, 2, "2/23/31", "1/9/32", 8.237, 5.53],
  [2031, 1, "3/1/31", "9/27/31", 17.89, 3.777],
  [2031, 2, "12/13/30", "9/25/31", 12.48, 3.445],
  [2033, 1, "4/6/33", "10/1/33", 8.412, 3.956],
  [2033, 2, "4/28/33", "1/27/34", 7.781, 4.377],
  [2033, 1, "4/20/33", "11/6/33", 9.266, 3.311],
  [2033, 2, "1/26/33", "10/17/33", 17.78, 3.831],
  [2035, 1, "4/21/35", "11/3/35", 10.19, 2.692],
  [2035, 2, "6/12/35", "7/28/36", 17.52, 4.063],
  [2035, 1, "5/7/35", "11/23/35", 11.8, 2.6],
  [2035, 2, "3/12/35", "11/7/35", 19.33, 2.697],
  [2037, 1, "6/2/37", "12/17/37", 17.07, 3.344],
  [2037, 2, "6/18/37", "7/19/38", 14.84, 3.356],
  [2037, 1, "6/30/37", "2/19/38", 28.33, 2.334],
  [2037, 2, "4/13/37", "2/7/38", 31.13, 2.422],
  [2039, 1, "7/19/39", "2/16/40", 18.65, 4.03],
  [2039, 2, "7/15/39", "7/9/40", 12.17, 2.701],
  [2039, 1, "8/12/39", "5/4/40", 29.07, 2.361],
  [2039, 2, "6/11/39", "5/10/40", 19.29, 2.384],
  [2041, 1, "10/31/41", "6/20/42", 14.86, 4.016],
  [2041, 2, "10/19/41", "8/31/42", 9.818, 2.49],
  [2041, 1, "11/12/41", "8/31/42", 15.84, 2.489],
  [2041, 2, "10/21/41", "9/4/42", 9.819, 2.483],
  [2043, 1, "11/23/43", "7/20/44", 9.032, 4.263],
  [2043, 2, "11/15/43", "9/16/44", 8.969, 2.793],
  [2043, 1, "12/31/43", "8/29/44", 22.88, 3.386],
  [2043, 2, "11/13/43", "9/14/44", 9.006, 2.793],
  [2045, 1, "1/8/46", "7/27/46", 9.061, 5.512],
  [2045, 2, "1/22/46", "12/18/46", 8.587, 5.119],
  [2045, 1, "2/11/46", "9/17/46", 20.71, 3.767],
  [2045, 2, "12/3/45", "9/21/46", 10.84, 3.256],
];
/** For the 2035, 2037 and 2039 tables the printed dates are offset from the ephemeris by a constant (C3 and v-inf agree after the shift). */
export const NASA_TM_DATE_SHIFT = { 2035: 63, 2037: 81, 2039: 75 };

/** Launch windows: centre = departure date of our minimum C3 (global, both transfer types); tm = NASA/TM Table 1 minimum C3. */
export const WINDOWS = [
  { id: 2026, centre: "2026-10-30", tm: 9.144 },
  { id: 2028, centre: "2028-12-01", tm: 8.928 },
  { id: 2031, centre: "2031-02-23", tm: 8.237 },
  { id: 2033, centre: "2033-04-28", tm: 7.781 },
  { id: 2035, centre: "2035-06-23", tm: 10.19 },
  { id: 2037, centre: "2037-09-06", tm: 14.84 },
  { id: 2039, centre: "2039-09-27", tm: 12.17 },
  { id: 2041, centre: "2041-10-20", tm: 9.818 },
  { id: 2043, centre: "2043-11-15", tm: 8.969 },
  { id: 2046, centre: "2046-01-23", tm: 8.587, tmName: "2045" },
  { id: 2048, centre: "2048-04-04", tm: null },
];
/** Porkchop grid extent for a window. */
export function windowGrid(w) {
  const c = jdFromISO(w.centre), depStart = c - 90;
  return { depStart, depSpan: 210, arrStart: depStart + 70, arrSpan: 500 };
}
