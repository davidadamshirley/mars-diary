// Mars Diary: Earth to Mars trip planner UI. Physics lives in trip-core.js.
import * as THREE from "three";
import { OrbitControls } from "./vendor/three/OrbitControls.js";
import * as C from "./trip-core.js";

const $ = (id) => document.getElementById(id);
const DEF = C.DEFAULT_SHIP;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDate = (jd) => { const d = new Date(C.msFromJd(jd)); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const fmtShort = (jd) => { const d = new Date(C.msFromJd(jd)); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };
const n1 = (x) => x.toFixed(1), n2 = (x) => x.toFixed(2), n0 = (x) => Math.round(x).toLocaleString("en-US");
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const roundJd = (jd) => Math.round(jd - 0.5) + 0.5;      // snap to 00:00 UTC

const st = {
  win: null, dep: 0, arr: 0, ship: { ...DEF }, metric: "c3", feas: true, trip: null, grid: null, contours: {},
  playing: true, scrub: 0, speed: 1, lastT: 0, holdUntil: 0, view: "tilt",
};

// ------------------------------------------------------------------ URL state
const SHIP_KEYS = { dry: "dry", payload: "pay", prop: "prop", isp: "isp", mcc: "mcc", edl: "edl", reserve: "res", entryMax: "emax", leoAlt: "leo", tanker: "tk" };
function readURL() {
  const q = new URLSearchParams(location.search), out = {};
  const w = parseInt(q.get("w"), 10); if (C.WINDOWS.some((x) => x.id === w)) out.w = w;
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (iso.test(q.get("dep") || "")) out.dep = C.jdFromISO(q.get("dep"));
  if (iso.test(q.get("arr") || "")) out.arr = C.jdFromISO(q.get("arr"));
  for (const [k, p] of Object.entries(SHIP_KEYS)) { const v = parseFloat(q.get(p)); if (Number.isFinite(v)) st.ship[k] = v; }
  if (["c3", "vinf", "dv", "vent"].includes(q.get("m"))) st.metric = q.get("m");
  return out;
}
function writeURL() {
  const q = new URLSearchParams();
  q.set("w", st.win.id); q.set("dep", C.isoFromJd(st.dep)); q.set("arr", C.isoFromJd(st.arr));
  for (const [k, p] of Object.entries(SHIP_KEYS)) if (st.ship[k] !== DEF[k]) q.set(p, st.ship[k]);
  if (st.metric !== "c3") q.set("m", st.metric);
  history.replaceState(null, "", `${location.pathname}?${q}`);
}

// ------------------------------------------------------------------ windows, grid, presets
function pickWindow(depJd) {
  let best = C.WINDOWS[0], bd = 1e9;
  for (const w of C.WINDOWS) { const d = Math.abs(C.jdFromISO(w.centre) - depJd); if (d < bd) { bd = d; best = w; } }
  return best;
}
function gridFor(w) { return { ...C.windowGrid(w), nx: 130, ny: 130 }; }
function computeGrid() {
  const g = gridFor(st.win);
  st.grid = C.porkchop({ ...g, ship: st.ship });
  st.contours = {};
}
const inGrid = (dep) => dep >= st.grid.depStart && dep <= st.grid.depStart + st.grid.depSpan;

function minEnergy(typeI = null) {
  const g = st.grid;
  return C.minimiseC3(g.depStart + 2, g.depStart + g.depSpan - 2, 100, 440, { typeI, steps: 5 });
}
function bestForTof(tof) {
  const g = st.grid, s = st.ship; let best = null;
  for (let d = g.depStart; d <= g.depStart + g.depSpan; d += 1) {
    const t = C.evalTrip(d, d + tof, s); if (!t) continue;
    if (Math.abs(t.transferAngle - 180) < C.SINGULAR_BAND_DEG) continue;
    const score = Math.max(t.ship.dvReq / t.ship.dvAvail, t.vEntry / s.entryMax);
    if (!best || score < best.score) best = { t, score };
  }
  return best;
}
function fastestFeasible() {
  const g = st.grid; let best = null;
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
    const k = j * g.nx + i; if (!g.ok[k]) continue;
    const dep = g.depStart + (g.depSpan * i) / (g.nx - 1), arr = g.arrStart + (g.arrSpan * j) / (g.ny - 1), tof = arr - dep;
    if (!best || tof < best.tof) best = { dep, arr, tof };
  }
  return best;
}

// ------------------------------------------------------------------ selection
function selectTrip(dep, arr, { keepWindow = false, silent = false } = {}) {
  dep = roundJd(dep); arr = roundJd(arr);
  if (arr - dep < 60) arr = dep + 60;
  if (!keepWindow && (!st.win || !inGrid(dep))) {
    const w = pickWindow(dep);
    if (w !== st.win) { st.win = w; $("win").value = w.id; computeGrid(); buildPresets(); }
  }
  st.dep = dep; st.arr = arr;
  const trip = C.evalTrip(dep, arr, st.ship);
  st.trip = trip;
  $("dep").value = C.isoFromJd(dep); $("arr").value = C.isoFromJd(arr);
  const msg = $("msg");
  if (!trip) { msg.textContent = "No zero-revolution transfer exists for these dates (the arc would need more time or sits on the 180° singularity). Try a different arrival date."; msg.hidden = false; }
  else if (Math.abs(trip.transferAngle - 180) < C.SINGULAR_BAND_DEG * 1.5) { msg.textContent = "This trip sits near a 180° transfer, where the transfer plane is undefined and the real cost depends on out-of-plane steering. The numbers are unreliable here."; msg.hidden = false; }
  else if (dep < C.jdFromISO("1800-01-01") || arr > C.jdFromISO("2050-12-31")) { msg.textContent = "Outside 1800–2050, the range the JPL element fit covers. Treat results as rough."; msg.hidden = false; }
  else msg.hidden = true;
  if (!silent) { render(); writeURL(); }
}

// ------------------------------------------------------------------ text panels
function render() {
  const t = st.trip;
  $("tof-out").textContent = t ? `${Math.round(t.tof)} days · ${n1(t.tof / 30.4375)} months` : "—";
  renderCards(); renderNarrator(); renderShip(); drawPork(); drawTof(); build3D(); updateHud(true);
  $("pork").setAttribute("aria-label", t ? `Porkchop plot. Selected trip departs ${fmtDate(t.depJd)} and arrives ${fmtDate(t.arrJd)}, C3 ${n1(t.c3)}. Arrow keys change the dates.` : "Porkchop plot");
}
function card(label, value, unit, sub, cls = "") {
  return `<div class="card ${cls}"><dl><dt>${label}</dt><dd>${value}${unit ? `<small>${unit}</small>` : ""}</dd></dl><span class="sub">${sub}</span></div>`;
}
function arcLength(t) { const pts = C.transferArc(t, 120); let L = 0; for (let i = 1; i < pts.length; i++) L += C.V.norm(C.V.sub(pts[i], pts[i - 1])); return L; }
function renderCards() {
  const t = st.trip, el = $("cards");
  if (!t) { el.innerHTML = ""; return; }
  const marsAt = C.planetState("mars", t.arrJd), earthAt = C.planetState("earth", t.arrJd);
  const dist = C.V.norm(C.V.sub(marsAt.r, earthAt.r)), delay = dist / 299792.458 / 60;
  t.arcKm = arcLength(t); t.delayMin = delay; t.distArr = dist;
  const s = t.ship;
  el.innerHTML = [
    card("Trip time", Math.round(t.tof), "days", `${n1(t.tof / 30.4375)} months · ${t.typeI ? "Type I" : "Type II"} arc, ${n0(t.transferAngle)}° around the Sun`),
    card("Departure C3", n1(t.c3), "km²/s²", `leave Earth at ${n2(t.vInfDep)} km/s relative to it`),
    card("Burn from LEO", n2(t.dvDep), "km/s", `from a ${st.ship.leoAlt} km circular orbit, impulsive`),
    card("Arrival v∞", n2(t.vInfArr), "km/s", "speed relative to Mars before it pulls you in"),
    card("Mars entry speed", n2(t.vEntry), "km/s", `at ${st.ship.entryAlt} km altitude · Perseverance 5.33 km/s`, t.vEntry > st.ship.entryMax ? "bad" : t.vEntry > 6.2 ? "warn" : ""),
    card("Distance flown", n0(t.arcKm / 1e6), "million km", `Earth–Mars ${n0(t.distArr / 1e6)} million km at arrival · signal ${n1(t.delayMin)} min one way`),
    card("Propellant needed", n0(s.propNeeded), "t", `of ${n0(st.ship.prop)} t loaded · margin ${n0(s.margin)} t`, s.margin < 0 ? "bad" : ""),
  ].join("");
}
function renderNarrator() {
  const t = st.trip; if (!t) { $("narr").textContent = ""; return; }
  const s = t.ship, months = t.tof / 30.4375;
  const speedWord = t.vEntry < 5.8 ? "about the same as" : t.vEntry < 6.5 ? "a little faster than" : "much faster than";
  const rel = t.tof < 170 ? "a fast transit" : t.tof < 240 ? "a quicker-than-usual trip" : "a classic low-energy trip";
  let ship;
  if (s.feasible) ship = `A Starship-class ship with your settings (${n0(st.ship.dry)} t dry, ${n0(st.ship.prop)} t of propellant, ${n0(st.ship.payload)} t of payload) can fly this: it needs about ${n0(s.propNeeded)} t of propellant and has about ${n0(s.margin)} t to spare.`;
  else if (!s.entryOk && s.dvOk) ship = `The propellant is not the problem here (about ${n0(s.propNeeded)} t of ${n0(st.ship.prop)} t), but arriving at ${n1(t.vEntry)} km/s is above the ${n1(st.ship.entryMax)} km/s entry limit you set, so the ship would not survive entry as modelled.`;
  else if (!s.dvOk) ship = `A ship with your settings cannot fly this: it needs ${n1(s.dvReq)} km/s of burn but a full tank gives ${n1(s.dvAvail)} km/s, short by ${n1(-s.marginDv)} km/s.${s.entryOk ? "" : ` It would also arrive faster than your ${n1(st.ship.entryMax)} km/s entry limit.`}`;
  $("narr").textContent = `Leave Earth on ${fmtDate(t.depJd)} and you reach Mars on ${fmtDate(t.arrJd)}: ${Math.round(t.tof)} days, about ${n1(months)} months, ${rel}. The ship follows a Type ${t.typeI ? "I" : "II"} arc of ${n0(t.transferAngle)}° around the Sun and covers roughly ${n0(t.arcKm / 1e6)} million km. To get onto that path it must leave Earth with a speed of ${n2(t.vInfDep)} km/s relative to Earth (C3 ${n1(t.c3)} km²/s²), which costs ${n2(t.dvDep)} km/s from a ${st.ship.leoAlt} km parking orbit. At Mars it arrives with ${n2(t.vInfArr)} km/s of speed relative to the planet and meets the atmosphere at ${n2(t.vEntry)} km/s, ${speedWord} Perseverance’s 5.33 km/s. Mars is ${n0(t.distArr / 1e6)} million km from Earth then, so a radio message takes ${n1(t.delayMin)} minutes each way. ${ship}`;
}

function shipVerdict(s, t) {
  if (s.feasible) return ["good", `<b>Feasible.</b> Needs ${n2(s.dvReq)} km/s of the ${n2(s.dvAvail)} km/s a full ship can give, and arrives at ${n2(t.vEntry)} km/s, within the ${n1(st.ship.entryMax)} km/s entry limit.`];
  const why = [];
  if (!s.dvOk) why.push(`needs ${n2(s.dvReq)} km/s but a full ship gives ${n2(s.dvAvail)} km/s`);
  if (!s.entryOk) why.push(`entry at ${n2(t.vEntry)} km/s is above the ${n1(st.ship.entryMax)} km/s limit`);
  return ["bad", `<b>Not feasible as set:</b> ${why.join("; ")}.`];
}
function renderShip() {
  const t = st.trip, el = $("ship-out"); if (!t) { el.innerHTML = ""; return; }
  const s = t.ship, [cls, text] = shipVerdict(s, t);
  el.innerHTML = `<div class="verdict ${cls}">${text}</div>` + [
    card("Δv needed", n2(s.dvReq), "km/s", `burn from LEO ${n2(t.dvDep)} + mid-course ${n2(st.ship.mcc)} + landing ${n2(st.ship.edl)}`),
    card("Δv available", n2(s.dvAvail), "km/s", `Isp ${st.ship.isp} s, ${n0(s.usable)} t usable propellant`, s.dvOk ? "good" : "bad"),
    card("Propellant margin", n0(s.margin), "t", `${n0(s.propNeeded)} t used of ${n0(s.usable)} t usable`, s.margin >= 0 ? "good" : "bad"),
    card("Max payload", Math.max(0, Math.round(s.payMax)).toLocaleString("en-US"), "t", `to Mars surface on this trip with these tanks (set: ${n0(st.ship.payload)} t)`),
    card("Tanker flights", s.tankers, "", `about ${s.tankers} to fill ${n0(st.ship.prop)} t at ${n0(st.ship.tanker)} t each (rough)`),
  ].join("");
  renderFast();
}
let fastCache = null;
function renderFast() {
  const el = $("fast"); const out = [];
  const ff = fastestFeasible();
  const key = JSON.stringify([st.win.id, st.ship]);
  const rows = (fastCache && fastCache.key === key) ? fastCache.rows : [90, 120, 150, 180].map((d) => ({ d, b: bestForTof(d) }));
  fastCache = { key, rows };
  out.push(ff
    ? `<button type="button" class="whole yes" data-dep="${ff.dep}" data-arr="${ff.arr}"><b>Fastest this ship can fly in the ${st.win.id} window</b>${Math.round(ff.tof)} days, departing ${fmtDate(ff.dep)} and arriving ${fmtDate(ff.arr)}. Tap to load it.</button>`
    : `<button type="button" class="whole no" disabled><b>No trip in the ${st.win.id} window is feasible</b>with these settings. Raise the entry limit, tank size or Isp, or cut the payload.</button>`);
  for (const { d, b } of rows) {
    if (!b) continue;
    const t = b.t, s = t.ship, ok = s.feasible;
    const detail = ok ? `Best: depart ${fmtDate(t.depJd)}. Needs ${n1(s.dvReq)} of ${n1(s.dvAvail)} km/s, entry ${n1(t.vEntry)} km/s.`
      : `Best: depart ${fmtDate(t.depJd)}. Needs ${n1(s.dvReq)} km/s (have ${n1(s.dvAvail)}), entry ${n1(t.vEntry)} km/s (limit ${n1(st.ship.entryMax)}).`;
    out.push(`<button type="button" class="${ok ? "yes" : "no"}" data-dep="${t.depJd}" data-arr="${t.arrJd}"><b>${d} days (${n1(d / 30.4375)} mo): ${ok ? "achievable" : "not achievable"}</b>${detail}</button>`);
  }
  el.innerHTML = out.join("");
}

// ------------------------------------------------------------------ presets
function buildPresets() {
  const el = $("presets"); el.innerHTML = "";
  const add = (label, cb, cls = "") => { const b = document.createElement("button"); b.type = "button"; b.className = "chip " + cls; b.textContent = label; b.addEventListener("click", cb); el.appendChild(b); };
  const m = minEnergy(), mi = minEnergy(true);
  if (m) add("Lowest energy", () => selectTrip(m.depJd, m.arrJd, { keepWindow: true }));
  if (mi && (!m || Math.abs(mi.depJd - m.depJd) > 3 || Math.abs(mi.tof - m.tof) > 5)) add("Shorter low-energy (Type I)", () => selectTrip(mi.depJd, mi.arrJd, { keepWindow: true }));
  add("Fastest the ship can fly", () => { const f = fastestFeasible(); if (f) selectTrip(f.dep, f.arr, { keepWindow: true }); }, "ok");
  for (const d of [90, 120, 150, 180]) add(`~${d} days`, () => { const b = bestForTof(d); if (b) selectTrip(b.t.depJd, b.t.arrJd, { keepWindow: true }); });
  st.presetMin = m;
}

// ------------------------------------------------------------------ porkchop drawing
const STOPS = [[0, [238, 251, 255]], [0.1, [120, 216, 255]], [0.3, [56, 128, 242]], [0.6, [104, 58, 206]], [1, [22, 9, 56]]];
function ramp(t) {
  t = clamp(t, 0, 1);
  for (let i = 1; i < STOPS.length; i++) if (t <= STOPS[i][0]) {
    const [t0, c0] = STOPS[i - 1], [t1, c1] = STOPS[i], u = (t - t0) / (t1 - t0);
    return [c0[0] + (c1[0] - c0[0]) * u, c0[1] + (c1[1] - c0[1]) * u, c0[2] + (c1[2] - c0[2]) * u];
  }
  return STOPS[STOPS.length - 1][1];
}
const METRICS = {
  c3: { key: "c3", name: "C3 (km²/s²)", lo: 7, hi: 80, levels: [8, 10, 12, 15, 20, 30, 40, 60], sec: "vinf", secLevels: [3, 4, 5, 6, 8, 10] },
  vinf: { key: "vinf", name: "Arrival v∞ (km/s)", lo: 2, hi: 12, levels: [3, 4, 5, 6, 8, 10], sec: "c3", secLevels: [10, 15, 20, 30, 50] },
  dv: { key: "dv", name: "Total Δv needed (km/s)", lo: 3.5, hi: 12, levels: [4, 5, 6, 7, 8, 10], sec: "c3", secLevels: [10, 15, 20, 30, 50] },
  vent: { key: "vent", name: "Mars entry speed (km/s)", lo: 5, hi: 16, levels: [5.5, 6, 7, 7.5, 8, 10, 12], sec: "c3", secLevels: [10, 15, 20, 30, 50] },
};
const scaleT = (m, v) => Math.sqrt(clamp((v - m.lo) / (m.hi - m.lo), 0, 1));
function setupCanvas(cv) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5), r = cv.getBoundingClientRect();
  const W = Math.max(50, Math.round(r.width)), H = Math.max(50, Math.round(r.height));
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const ctx = cv.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, W, H };
}
function contourSegs(vals, nx, ny, L) {
  const segs = [];
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const va = vals[j * nx + i], vb = vals[j * nx + i + 1], vc = vals[(j + 1) * nx + i + 1], vd = vals[(j + 1) * nx + i];
    if (!(va === va && vb === vb && vc === vc && vd === vd)) continue;
    const idx = (va >= L ? 1 : 0) | (vb >= L ? 2 : 0) | (vc >= L ? 4 : 0) | (vd >= L ? 8 : 0);
    if (idx === 0 || idx === 15) continue;
    const e = [
      () => [i + (L - va) / (vb - va), j], () => [i + 1, j + (L - vb) / (vc - vb)],
      () => [i + 1 - (L - vc) / (vd - vc), j + 1], () => [i, j + 1 - (L - vd) / (va - vd)],
    ];
    const tbl = { 1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]], 5: [[3, 0], [1, 2]], 6: [[0, 2]], 7: [[3, 2]], 8: [[2, 3]], 9: [[0, 2]], 10: [[0, 1], [2, 3]], 11: [[1, 2]], 12: [[1, 3]], 13: [[0, 1]], 14: [[0, 3]] };
    for (const [p, q] of tbl[idx]) segs.push([e[p](), e[q]()]);
  }
  return segs;
}
function getContours(key, levels) {
  const ck = key + levels.join(","); if (st.contours[ck]) return st.contours[ck];
  const g = st.grid, out = levels.map((L) => ({ L, segs: contourSegs(g[key], g.nx, g.ny, L) }));
  return (st.contours[ck] = out);
}
let porkGeom = null;
function drawPork() {
  const cv = $("pork"), g = st.grid; if (!g) return;
  const { ctx, W, H } = setupCanvas(cv);
  const L = W < 520 ? 54 : 62, B = 40, T = 8, R = 12, pw = W - L - R, ph = H - T - B;
  porkGeom = { L, T, pw, ph, W, H };
  const M = METRICS[st.metric];
  ctx.clearRect(0, 0, W, H); ctx.fillStyle = "#05060a"; ctx.fillRect(L, T, pw, ph);
  const vals = g[M.key === "dv" ? "dv" : M.key];
  // heatmap
  const off = document.createElement("canvas"); off.width = g.nx; off.height = g.ny;
  const octx = off.getContext("2d"), img = octx.createImageData(g.nx, g.ny), feas = octx.createImageData(g.nx, g.ny);
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
    const v = vals[j * g.nx + i], p = ((g.ny - 1 - j) * g.nx + i) * 4;
    if (v !== v) continue;
    const c = ramp(scaleT(M, v)); img.data[p] = c[0]; img.data[p + 1] = c[1]; img.data[p + 2] = c[2]; img.data[p + 3] = 255;
    if (g.ok[j * g.nx + i]) { feas.data[p] = 91; feas.data[p + 1] = 227; feas.data[p + 2] = 160; feas.data[p + 3] = 255; }
  }
  octx.putImageData(img, 0, 0);
  ctx.save(); ctx.beginPath(); ctx.rect(L, T, pw, ph); ctx.clip();
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  const hx = pw / (g.nx - 1) / 2, hy = ph / (g.ny - 1) / 2;
  ctx.drawImage(off, L - hx, T - hy, pw + 2 * hx, ph + 2 * hy);
  if (st.feas) {
    const f2 = document.createElement("canvas"); f2.width = g.nx; f2.height = g.ny; f2.getContext("2d").putImageData(feas, 0, 0);
    ctx.globalAlpha = 0.28; ctx.drawImage(f2, L - hx, T - hy, pw + 2 * hx, ph + 2 * hy); ctx.globalAlpha = 1;
  }
  const gx = (gi) => L + (gi / (g.nx - 1)) * pw, gy = (gj) => T + ph - (gj / (g.ny - 1)) * ph;
  const dateX = (jd) => L + ((jd - g.depStart) / g.depSpan) * pw, dateY = (jd) => T + ph - ((jd - g.arrStart) / g.arrSpan) * ph;
  const strokeSet = (set, style, width, dash, label) => {
    ctx.strokeStyle = style; ctx.lineWidth = width; ctx.setLineDash(dash);
    for (const { L: lv, segs } of set) {
      if (!segs.length) continue;
      ctx.beginPath(); for (const [a, b] of segs) { ctx.moveTo(gx(a[0]), gy(a[1])); ctx.lineTo(gx(b[0]), gy(b[1])); } ctx.stroke();
      if (label && segs.length > 14) {
        const s = segs[Math.floor(segs.length / 2)], x = gx((s[0][0] + s[1][0]) / 2), y = gy((s[0][1] + s[1][1]) / 2);
        ctx.setLineDash([]); ctx.font = "500 10px Barlow, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,.8)"; ctx.strokeText(label(lv), x, y); ctx.fillStyle = "#fff"; ctx.fillText(label(lv), x, y);
        ctx.strokeStyle = style; ctx.lineWidth = width; ctx.setLineDash(dash);
      }
    }
    ctx.setLineDash([]);
  };
  if (st.feas) {
    const okf = new Float32Array(g.nx * g.ny); for (let k = 0; k < okf.length; k++) okf[k] = g.vinf[k] === g.vinf[k] ? g.ok[k] : NaN;
    const segs = contourSegs(okf, g.nx, g.ny, 0.5); ctx.strokeStyle = "rgba(91,227,160,.95)"; ctx.lineWidth = 1.6; ctx.beginPath();
    for (const [a, b] of segs) { ctx.moveTo(gx(a[0]), gy(a[1])); ctx.lineTo(gx(b[0]), gy(b[1])); } ctx.stroke();
  }
  strokeSet(getContours(M.sec, M.secLevels), "rgba(255,255,255,.45)", 1, [4, 3], null);
  strokeSet(getContours(M.key, M.levels), "rgba(255,255,255,.85)", 1, [], (v) => String(v));
  // time-of-flight diagonals
  ctx.strokeStyle = "rgba(255,255,255,.28)"; ctx.setLineDash([1, 4]); ctx.lineWidth = 1; ctx.fillStyle = "rgba(255,255,255,.7)"; ctx.font = "400 10px Barlow, sans-serif"; ctx.textAlign = "right"; ctx.textBaseline = "bottom";
  for (let tof = 100; tof <= 450; tof += 50) {
    const x0 = dateX(g.depStart), x1 = dateX(g.depStart + g.depSpan), y0 = dateY(g.depStart + tof), y1 = dateY(g.depStart + g.depSpan + tof);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    if (y1 > T + 10 && y1 < T + ph) { ctx.setLineDash([]); ctx.fillText(`${tof} d`, x1 - 3, y1 - 2); ctx.setLineDash([1, 4]); }
  }
  ctx.setLineDash([]);
  // min-energy marker
  if (st.presetMin) { const m = st.presetMin; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.strokeRect(dateX(m.depJd) - 4, dateY(m.arrJd) - 4, 8, 8); }
  // selection
  if (st.trip) {
    const x = dateX(st.dep), y = dateY(st.arr);
    ctx.strokeStyle = "rgba(255,255,255,.6)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, T + ph); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, 2.5, 0, 7); ctx.fillStyle = "#fff"; ctx.fill();
  }
  ctx.restore();
  // frame + axes
  ctx.strokeStyle = "rgba(255,255,255,.4)"; ctx.lineWidth = 1; ctx.strokeRect(L + .5, T + .5, pw, ph);
  ctx.fillStyle = "#cfcfcf"; ctx.font = "400 11px Barlow, sans-serif";
  const ticks = (start, span, px, horiz) => {
    const out = []; const d0 = new Date(C.msFromJd(start));
    const minGap = horiz ? 62 : 34; let last = -1e9;
    // month starts
    let cy = d0.getUTCFullYear(), cm = d0.getUTCMonth();
    for (let k = 0; k < 60; k++) {
      cm++; if (cm > 11) { cm = 0; cy++; }
      const jd = C.jdFromMs(Date.UTC(cy, cm, 1)); if (jd > start + span) break;
      const pos = ((jd - start) / span) * px; if (pos - last < minGap) continue; last = pos;
      out.push({ jd, pos, label: `${MON[cm]}${cm === 0 || out.length === 0 ? (horiz ? " " + cy : " ’" + String(cy).slice(2)) : ""}` });
    }
    return out;
  };
  ctx.textAlign = "center"; ctx.textBaseline = "top";
  for (const tk of ticks(g.depStart, g.depSpan, pw, true)) { const x = L + tk.pos; ctx.fillRect(x, T + ph, 1, 4); ctx.fillText(tk.label, x, T + ph + 6); }
  ctx.textAlign = "right"; ctx.textBaseline = "middle";
  for (const tk of ticks(g.arrStart, g.arrSpan, ph, false)) { const y = T + ph - tk.pos; ctx.fillRect(L - 4, y, 4, 1); ctx.fillText(tk.label, L - 7, y); }
  ctx.fillStyle = "#9a9a9a"; ctx.font = "400 10px Barlow, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "bottom";
  ctx.fillText("DEPARTURE FROM EARTH", L + pw / 2, H - 2);
  ctx.save(); ctx.translate(11, T + ph / 2); ctx.rotate(-Math.PI / 2); ctx.fillText("ARRIVAL AT MARS", 0, 0); ctx.restore();
  // colour bar
  const stops = []; for (let i = 0; i <= 10; i++) { const v = (i / 10) ** 2; const c = ramp(v); stops.push(`rgb(${c.map(Math.round)}) ${i * 10}%`); }
  $("bar").style.background = `linear-gradient(90deg, ${stops.join(",")})`;
  $("bar-lo").textContent = M.lo; $("bar-hi").textContent = `${M.hi}+`; $("bar-name").textContent = M.name;
}
function pork2dates(ev) {
  const r = $("pork").getBoundingClientRect(), pg = porkGeom, g = st.grid; if (!pg) return null;
  const x = clamp(ev.clientX - r.left, pg.L, pg.L + pg.pw), y = clamp(ev.clientY - r.top, pg.T, pg.T + pg.ph);
  return { dep: g.depStart + ((x - pg.L) / pg.pw) * g.depSpan, arr: g.arrStart + ((pg.T + pg.ph - y) / pg.ph) * g.arrSpan, x: ev.clientX - r.left, y: ev.clientY - r.top };
}
function wirePork() {
  const cv = $("pork"), tip = $("tip"); let dragging = false;
  const inside = (ev) => { const r = cv.getBoundingClientRect(), pg = porkGeom; const x = ev.clientX - r.left, y = ev.clientY - r.top; return pg && x >= pg.L - 4 && x <= pg.L + pg.pw + 4 && y >= pg.T - 4 && y <= pg.T + pg.ph + 4; };
  const pick = (ev) => { const p = pork2dates(ev); if (p) selectTrip(p.dep, p.arr, { keepWindow: true }); };
  cv.addEventListener("pointerdown", (ev) => { if (!inside(ev)) return; if (ev.pointerType === "mouse") { dragging = true; cv.setPointerCapture(ev.pointerId); pick(ev); } });
  cv.addEventListener("pointerup", (ev) => { if (ev.pointerType !== "mouse" && inside(ev)) pick(ev); dragging = false; });
  cv.addEventListener("pointercancel", () => { dragging = false; });
  cv.addEventListener("pointermove", (ev) => {
    if (dragging) { pick(ev); }
    if (ev.pointerType !== "mouse" || !inside(ev)) { tip.hidden = true; return; }
    const p = pork2dates(ev), t = p && C.evalTrip(roundJd(p.dep), roundJd(p.arr), st.ship);
    if (!t || p.arr - p.dep < 60) { tip.hidden = true; return; }
    tip.innerHTML = `${fmtDate(t.depJd)} → ${fmtDate(t.arrJd)} · <b>${Math.round(t.tof)} d</b><br>C3 ${n1(t.c3)} · arrival v∞ ${n1(t.vInfArr)} · entry ${n1(t.vEntry)} km/s${t.ship.feasible ? " · ship OK" : ""}`;
    tip.hidden = false;
    const wrap = $("pork-wrap").getBoundingClientRect(), w = tip.offsetWidth;
    tip.style.left = clamp(p.x + 14, 4, wrap.width - w - 4) + "px"; tip.style.top = (p.y < 70 ? p.y + 18 : p.y - 52) + "px";
  });
  cv.addEventListener("pointerleave", () => { tip.hidden = true; });
  cv.addEventListener("keydown", (ev) => {
    const step = ev.shiftKey ? 10 : 1; let d = st.dep, a = st.arr;
    if (ev.key === "ArrowLeft") d -= step; else if (ev.key === "ArrowRight") d += step; else if (ev.key === "ArrowUp") a += step; else if (ev.key === "ArrowDown") a -= step; else return;
    ev.preventDefault(); selectTrip(d, a, { keepWindow: false });
  });
}

// ------------------------------------------------------------------ transit-time chart
let tofData = null;
function drawTof() {
  const cv = $("tofc"), { ctx, W, H } = setupCanvas(cv), s = st.ship;
  const L = W < 520 ? 38 : 48, R = 12, T = 12, B = 34, pw = W - L - R, ph = H - T - B, t0 = 60, t1 = 460, Y = 18;
  ctx.clearRect(0, 0, W, H); ctx.fillStyle = "#05060a"; ctx.fillRect(L, T, pw, ph);
  const pts = [];
  for (let tof = t0; tof <= t1; tof += 2) {
    const t = C.evalTrip(st.dep, st.dep + tof, s); if (!t || Math.abs(t.transferAngle - 180) < C.SINGULAR_BAND_DEG) { pts.push(null); continue; }
    pts.push({ tof, dv: t.ship.dvReq, vent: t.vEntry, ok: t.ship.feasible, dvOk: t.ship.dvOk, eOk: t.ship.entryOk });
  }
  tofData = { pts, L, T, pw, ph, t0, t1 };
  const X = (tof) => L + ((tof - t0) / (t1 - t0)) * pw, Yp = (v) => T + ph - (clamp(v, 0, Y) / Y) * ph;
  ctx.fillStyle = "rgba(91,227,160,.16)";
  pts.forEach((p, i) => { if (p && p.ok) ctx.fillRect(X(p.tof) - 1, T, X(2 + p.tof) - X(p.tof) + 2.5, ph); });
  ctx.strokeStyle = "rgba(255,255,255,.1)"; ctx.fillStyle = "#9a9a9a"; ctx.font = "400 10px Barlow, sans-serif"; ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.lineWidth = 1;
  for (let v = 0; v <= Y; v += 3) { ctx.beginPath(); ctx.moveTo(L, Yp(v)); ctx.lineTo(L + pw, Yp(v)); ctx.stroke(); ctx.fillText(v, L - 6, Yp(v)); }
  ctx.textAlign = "center"; ctx.textBaseline = "top";
  for (let tof = 100; tof <= 450; tof += 50) { ctx.beginPath(); ctx.moveTo(X(tof), T); ctx.lineTo(X(tof), T + ph); ctx.stroke(); ctx.fillText(tof, X(tof), T + ph + 5); }
  ctx.fillText("TRIP TIME (DAYS)", L + pw / 2, T + ph + 19);
  ctx.save(); ctx.translate(10, T + ph / 2); ctx.rotate(-Math.PI / 2); ctx.textBaseline = "bottom"; ctx.fillText("KM/S", 0, 0); ctx.restore();
  const hline = (v, col, label, dash, below) => { ctx.strokeStyle = col; ctx.setLineDash(dash); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(L, Yp(v)); ctx.lineTo(L + pw, Yp(v)); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = col; ctx.textAlign = "right"; ctx.textBaseline = below ? "top" : "bottom"; ctx.fillText(label, L + pw - 4, Yp(v) + (below ? 3 : -3)); };
  const sel = st.trip && st.trip.ship;
  hline(sel ? sel.dvAvail : 0, "#5be3a0", "Δv the ship has", [6, 4], true);
  hline(s.entryMax, "#ffb347", "entry-speed limit", [6, 4]);
  const line = (key, col) => { ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath(); let pen = false; for (const p of pts) { if (!p) { pen = false; continue; } const x = X(p.tof), y = Yp(p[key]); if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; } } ctx.stroke(); };
  line("dv", "#ffffff"); line("vent", "#ff6a3d");
  ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.font = "500 10px Barlow, sans-serif";
  ctx.fillStyle = "#fff"; ctx.fillText("Δv needed (burn from LEO + margins)", L + 8, T + 10); ctx.fillStyle = "#ff6a3d"; ctx.fillText("Mars entry speed", L + 8, T + 24);
  if (st.trip) { const x = X(st.trip.tof); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, T + ph); ctx.stroke(); }
}
function wireTof() {
  const cv = $("tofc");
  cv.addEventListener("pointerdown", (ev) => {
    const d = tofData; if (!d) return; const r = cv.getBoundingClientRect(); const x = clamp(ev.clientX - r.left, d.L, d.L + d.pw);
    const tof = d.t0 + ((x - d.L) / d.pw) * (d.t1 - d.t0); selectTrip(st.dep, st.dep + tof, { keepWindow: true });
  });
}

// ------------------------------------------------------------------ 3D scene
const AUS = 10 / C.AU;
const toW = (p) => new THREE.Vector3(p[0] * AUS, p[2] * AUS, -p[1] * AUS);
let three = null;
function glowTexture(rgb) {
  const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d");
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, `rgba(${rgb},1)`); g.addColorStop(0.25, `rgba(${rgb},.45)`); g.addColorStop(1, `rgba(${rgb},0)`);
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function labelSprite(text, color = "#fff", size = 1) {
  const c = document.createElement("canvas"); c.width = 512; c.height = 96; const x = c.getContext("2d");
  x.font = "500 44px Barlow, Arial, sans-serif"; x.fillStyle = color; x.textBaseline = "middle"; x.shadowColor = "#000"; x.shadowBlur = 8; x.fillText(text.toUpperCase(), 8, 48);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false })); sp.scale.set(5.3 * size, 1 * size, 1); sp.center.set(0, 0.5); sp.renderOrder = 10; return sp;
}
function initThree() {
  const cv = $("scene");
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 600);
  const controls = new OrbitControls(camera, cv); controls.enableDamping = true; controls.dampingFactor = 0.08; controls.minDistance = 4; controls.maxDistance = 90; controls.maxPolarAngle = Math.PI * 0.98;
  const rm = (n, c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, metalness: 0, emissive: c, emissiveIntensity: 0.25 });
  // stars
  const sg = new THREE.BufferGeometry(), sp = new Float32Array(1800 * 3);
  for (let i = 0; i < 1800; i++) { const u = Math.random() * 2 - 1, th = Math.random() * 6.2832, r = 260 + Math.random() * 60, s = Math.sqrt(1 - u * u); sp[i * 3] = r * s * Math.cos(th); sp[i * 3 + 1] = r * u; sp[i * 3 + 2] = r * s * Math.sin(th); }
  sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.9, sizeAttenuation: false, transparent: true, opacity: 0.6 })));
  // sun
  const sun = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 16), new THREE.MeshBasicMaterial({ color: 0xffe9b0 })); scene.add(sun);
  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture("255,214,140"), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); sunGlow.scale.set(5, 5, 1); scene.add(sunGlow);
  scene.add(new THREE.PointLight(0xfff2dd, 2.4, 0, 0)); scene.add(new THREE.AmbientLight(0x404858, 1.2));
  // ecliptic grid
  const grid = new THREE.PolarGridHelper(18, 6, 6, 128, 0x1c2230, 0x1c2230); grid.material.transparent = true; grid.material.opacity = 0.6; scene.add(grid);
  // planets
  const earth = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), rm("e", 0x3d8bff)), mars = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 16), rm("m", 0xe0603a));
  const earthL = labelSprite("Earth", "#7fbcff"), marsL = labelSprite("Mars", "#ff8f6b");
  earth.add(earthL); earthL.position.set(0.3, 0.25, 0); marsL.position.set(0.28, 0.22, 0); mars.add(marsL);
  const earthGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture("74,163,255"), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); earthGlow.scale.set(1.1, 1.1, 1); earth.add(earthGlow);
  const marsGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture("255,106,61"), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); marsGlow.scale.set(1.0, 1.0, 1); mars.add(marsGlow);
  scene.add(earth, mars);
  // ship
  const ship = new THREE.Group();
  ship.add(new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff })));
  const sg2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture("255,255,255"), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); sg2.scale.set(0.9, 0.9, 1); ship.add(sg2);
  scene.add(ship);
  three = { renderer, scene, camera, controls, earth, mars, ship, dyn: new THREE.Group(), cv };
  scene.add(three.dyn);
  let lastAspect = 0;
  const resize = () => { const r = $("scene-wrap").getBoundingClientRect(); renderer.setSize(r.width, r.height, false); camera.aspect = r.width / r.height; camera.updateProjectionMatrix(); if (Math.abs(camera.aspect - lastAspect) > 0.25 && three) { lastAspect = camera.aspect; setView(st.view, true); } };
  new ResizeObserver(resize).observe($("scene-wrap")); resize(); setView("tilt", true);
  // touch devices: page scroll by default, 3D drag on demand
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  if (coarse) {
    const b = $("touch-toggle"); b.hidden = false; controls.enabled = false; cv.style.touchAction = "pan-y";
    b.addEventListener("click", () => { const on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", on); b.textContent = on ? "Done exploring" : "Tap to explore 3D"; controls.enabled = on; cv.style.touchAction = on ? "none" : "pan-y"; });
  }
  document.addEventListener("visibilitychange", () => { st.lastT = 0; });
  requestAnimationFrame(tick);
}
function setView(v, instant) {
  st.view = v; if (!three) return;
  const cam = three.camera; three.controls.target.set(0, 0, 0);
  const k = Math.max(1, 0.9 / Math.max(0.3, cam.aspect));          // narrow screens: pull back so the orbits fit the width
  if (v === "top") cam.position.set(0.001, 46 * k, 0.01); else cam.position.set(0, 24 * k, 31 * k);
  three.controls.update();
  $("view-top").setAttribute("aria-pressed", v === "top"); $("view-tilt").setAttribute("aria-pressed", v === "tilt");
}
function disposeGroup(g) { for (const o of [...g.children]) { g.remove(o); o.traverse?.((n) => { n.geometry?.dispose(); if (n.material) { n.material.map?.dispose(); n.material.dispose(); } }); } }
function polyline(pts, color, opacity) {
  const geo = new THREE.BufferGeometry().setFromPoints(pts.map(toW));
  return new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
}
function build3D() {
  if (!three || !st.trip) return; const t = st.trip, g = three.dyn; disposeGroup(g);
  g.add(polyline(C.orbitLine("mercury", t.depJd, 120), 0x555a66, 0.25), polyline(C.orbitLine("venus", t.depJd, 160), 0x777d8a, 0.3));
  g.add(polyline(C.orbitLine("earth", t.depJd), 0x4aa3ff, 0.55), polyline(C.orbitLine("mars", t.depJd), 0xff6a3d, 0.55));
  // planet paths during flight
  const seg = (name) => { const p = []; for (let i = 0; i <= 80; i++) p.push(C.planetPos(name, t.depJd + (t.tof * i) / 80)); return p; };
  const ep = polyline(seg("earth"), 0x7fbcff, 1), mp = polyline(seg("mars"), 0xff8f6b, 1); g.add(ep, mp);
  // transfer arc: dim full tube + bright progress tube
  const arc = C.transferArc(t, 240).map(toW), curve = new THREE.CatmullRomCurve3(arc, false, "centripetal");
  const full = new THREE.Mesh(new THREE.TubeGeometry(curve, 240, 0.014, 5, false), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22 }));
  const prog = new THREE.Mesh(new THREE.TubeGeometry(curve, 240, 0.03, 6, false), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  g.add(full, prog); three.prog = prog; three.progIdx = prog.geometry.index.count;
  // ghosts
  const ring = (pos, col, text, dy = 0.5) => {
    const r = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.34, 48), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })); r.rotation.x = -Math.PI / 2; r.position.copy(pos); g.add(r);
    const l = labelSprite(text, "#" + col.toString(16).padStart(6, "0"), 0.9); l.position.copy(pos).add(new THREE.Vector3(0.4, dy, 0)); g.add(l);
  };
  ring(toW(t.r1), 0x7fbcff, `Launch ${fmtShort(t.depJd)}`, -0.9); ring(toW(t.r2), 0xff8f6b, `Arrive ${fmtShort(t.arrJd)}`);
  const m0 = toW(C.planetPos("mars", t.depJd)), md = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff8f6b })); md.position.copy(m0); g.add(md);
  // scrubber range
  const sc = $("scrub"); sc.min = -20; sc.max = Math.round(t.tof + 20); sc.step = 0.05;
  if (!three.keepScrub) { st.scrub = -20; st.holdUntil = performance.now() + 400; }
  three.keepScrub = false;
  sc.value = st.scrub;
}
function updatePositions(day) {
  if (!three || !st.trip) return; const t = st.trip, jd = t.depJd + day;
  three.earth.position.copy(toW(C.planetPos("earth", jd))); three.mars.position.copy(toW(C.planetPos("mars", jd)));
  let sp, vel;
  if (day <= 0) { sp = C.planetPos("earth", jd); vel = [0, 0, 0]; }
  else if (day >= t.tof) { sp = C.planetPos("mars", jd); vel = [0, 0, 0]; }
  else { const s = C.propagate(t.r1, t.v1, day * 86400); sp = s.r; vel = s.v; }
  three.ship.position.copy(toW(sp));
  const frac = clamp(day / t.tof, 0, 1);
  if (three.prog) three.prog.geometry.setDrawRange(0, Math.floor((three.progIdx * frac) / 36) * 36);
  three.shipState = { sp, vel, day, jd };
}
let lastHud = -1e9;
function updateHud(force) {
  const s = three && three.shipState, t = st.trip; if (!s || !t) return;
  if (!force && Math.abs(s.day - lastHud) < 0.4) return; lastHud = s.day;
  const r = C.V.norm(s.sp) / C.AU, v = C.V.norm(s.vel);
  const mars = C.planetPos("mars", s.jd), dM = C.V.norm(C.V.sub(mars, s.sp)), earth = C.planetPos("earth", s.jd), dE = C.V.norm(C.V.sub(earth, s.sp));
  const phase = s.day < 0 ? "Before launch" : s.day >= t.tof ? "Arrived" : `Day ${Math.floor(s.day)} of ${Math.round(t.tof)}`;
  $("hud").innerHTML = `<b>${fmtDate(s.jd)}</b> · ${phase}<br>Sun <b>${r.toFixed(2)}</b> AU${v ? ` · <b>${v.toFixed(1)}</b> km/s` : ""}<br><span class="e">Earth ${n0(dE / 1e6)} M km</span> · <span class="m">Mars ${n0(dM / 1e6)} M km</span>`;
  $("scrub-out").textContent = `${fmtDate(s.jd)}`;
}
function tick(now) {
  requestAnimationFrame(tick);
  if (!three || !st.trip) return;
  const t = st.trip;
  if (st.playing && now > st.holdUntil) {
    if (st.lastT) {
      const dt = Math.min(0.1, (now - st.lastT) / 1000), span = t.tof + 20, rate = (span / 20) * st.speed; // 1x = whole trip in ~20 s
      st.scrub += dt * rate;
      if (st.scrub > t.tof + 20) { st.scrub = t.tof + 20; st.holdUntil = now + 1800; st.wrap = true; }
    }
  } else if (st.wrap && now > st.holdUntil) { st.wrap = false; st.scrub = -20; st.holdUntil = now + 500; }
  st.lastT = now;
  if (st.playing) $("scrub").value = st.scrub;
  updatePositions(st.scrub); updateHud(false);
  three.controls.update(); three.renderer.render(three.scene, three.camera);
}

// ------------------------------------------------------------------ live validation table
function renderValidation() {
  const rows = C.NASA_TM_ROWS.map(([w, type, dep, arr, c3, v]) => {
    const sh = C.NASA_TM_DATE_SHIFT[w] || 0, p = (s) => { const [m, d, y] = s.split("/").map(Number); return C.jdFromISO(`${2000 + y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`) + sh; };
    const t = C.evalTrip(p(dep), p(arr)); return { w, type, dep, arr, c3, v, ours: t, sh };
  });
  const j = C.jdFromISO("2020-07-30T11:50:00Z"), ent = C.jdFromISO("2021-02-18T20:36:50Z"), p = C.evalTrip(j, ent);
  const maxC = Math.max(...rows.map((r) => Math.abs(r.ours.c3 - r.c3))), maxV = Math.max(...rows.map((r) => Math.abs(r.ours.vInfArr - r.v)));
  const mins = [2026, 2028, 2031, 2033].map((w) => { const win = C.WINDOWS.find((x) => x.id === w), c = C.jdFromISO(win.centre); const b = C.minimiseC3(c - 40, c + 40, 150, 420, { steps: 5 }); return { w, ours: b.c3, nasa: win.tm, dep: b.depJd }; });
  const sum = `<div class="val-sum">
    ${card("Mars 2020 launch C3", n2(p.c3), "km²/s²", `published 14.49 (ULA Atlas V booklet) · launch 30 Jul 2020, entry 18 Feb 2021 after ${n1(p.tof)} days`, "good")}
    ${card("Mars 2020 entry speed", n2(p.vEntry), "km/s", "inertial; published planet-relative 5.32 km/s (Way et al. 2021). Mars rotation accounts for the ~0.2 km/s gap")}
    ${mins.map((m) => card(`Minimum C3, ${m.w} window`, n2(m.ours), "km²/s²", `NASA handbook ${m.nasa} · ours departs ${fmtDate(m.dep)}`, "good")).join("")}
    ${card("NASA handbook rows, 40 trips", `±${maxC.toFixed(2)}`, "km²/s²", `largest C3 difference; arrival v∞ within ±${maxV.toFixed(3)} km/s`, "good")}
  </div>`;
  const tbl = `<details><summary>All ${rows.length} trips from NASA/TM-2010-216764, Tables 2–11</summary><table><thead><tr><th>Window</th><th>Row</th><th>Departure → arrival (as printed)</th><th>NASA C3</th><th>Ours</th><th>NASA v∞</th><th>Ours</th></tr></thead><tbody>${rows.map((r, i) => `<tr><td>${r.w}${r.sh ? ` <span class="shift">(dates +${r.sh} d)</span>` : ""}</td><td>Type ${r.type}, ${i % 4 < 2 ? "min C3" : "min v∞"}</td><td>${r.dep} → ${r.arr}</td><td>${r.c3}</td><td>${n2(r.ours.c3)}</td><td>${r.v}</td><td>${n2(r.ours.vInfArr)}</td></tr>`).join("")}</tbody></table><p class="fine">For the 2035, 2037 and 2039 tables the printed dates are a constant number of days away from the ephemeris (marked), while C3 and v∞ agree once shifted; the cause looks like a date offset in the handbook tables. See the documentation.</p></details>`;
  $("val-body").innerHTML = sum + tbl;
}

// ------------------------------------------------------------------ controls wiring
const FIELDS = { dry: "s-dry", payload: "s-pay", prop: "s-prop", isp: "s-isp", mcc: "s-mcc", edl: "s-edl", reserve: "s-res", entryMax: "s-emax", leoAlt: "s-leo", tanker: "s-tank" };
function syncShipInputs() { for (const [k, id] of Object.entries(FIELDS)) $(id).value = st.ship[k]; }
let shipTimer = 0;
function onShipInput() {
  for (const [k, id] of Object.entries(FIELDS)) { const v = parseFloat($(id).value); if (Number.isFinite(v) && v >= 0) st.ship[k] = v; }
  clearTimeout(shipTimer);
  shipTimer = setTimeout(() => { computeGrid(); buildPresets(); selectTrip(st.dep, st.arr, { keepWindow: true }); }, 220);
}
function wire() {
  const wsel = $("win");
  for (const w of C.WINDOWS) { const o = document.createElement("option"); o.value = w.id; o.textContent = `${w.id}${w.id >= 2048 ? " (edge of ephemeris)" : ""} · ${fmtShort(C.jdFromISO(w.centre))} ${new Date(C.msFromJd(C.jdFromISO(w.centre))).getUTCFullYear()}`; wsel.appendChild(o); }
  wsel.addEventListener("change", () => {
    st.win = C.WINDOWS.find((w) => w.id === +wsel.value); computeGrid(); buildPresets();
    const m = st.presetMin; if (m) selectTrip(m.depJd, m.arrJd, { keepWindow: true });
  });
  $("dep").addEventListener("change", () => { const d = C.jdFromISO($("dep").value); if (Number.isFinite(d)) selectTrip(d, d + (st.arr - st.dep)); });
  $("arr").addEventListener("change", () => { const a = C.jdFromISO($("arr").value); if (Number.isFinite(a)) selectTrip(st.dep, a, { keepWindow: true }); });
  document.querySelectorAll(".seg button").forEach((b) => b.addEventListener("click", () => {
    st.metric = b.dataset.metric; document.querySelectorAll(".seg button").forEach((x) => x.setAttribute("aria-pressed", x === b)); drawPork(); writeURL();
  }));
  $("feas").addEventListener("change", (e) => { st.feas = e.target.checked; drawPork(); });
  $("play").addEventListener("click", () => { st.playing = !st.playing; st.lastT = 0; $("play").textContent = st.playing ? "Pause" : "Play"; });
  $("scrub").addEventListener("input", (e) => { st.playing = false; $("play").textContent = "Play"; st.scrub = parseFloat(e.target.value); });
  $("speed").addEventListener("change", (e) => { st.speed = parseFloat(e.target.value); });
  $("view-top").addEventListener("click", () => setView("top")); $("view-tilt").addEventListener("click", () => setView("tilt"));
  $("copy").addEventListener("click", async () => {
    writeURL(); const b = $("copy"), old = b.textContent;
    try { await navigator.clipboard.writeText(location.href); b.textContent = "Link copied"; } catch { b.textContent = "Copy from address bar"; }
    setTimeout(() => (b.textContent = old), 1800);
  });
  for (const id of Object.values(FIELDS)) $(id).addEventListener("input", onShipInput);
  $("s-reset").addEventListener("click", () => { st.ship = { ...DEF }; syncShipInputs(); onShipInput(); });
  $("s-big").addEventListener("click", () => { st.ship.prop = 1600; syncShipInputs(); onShipInput(); });
  $("fast").addEventListener("click", (e) => { const b = e.target.closest("button[data-dep]"); if (b) selectTrip(+b.dataset.dep, +b.dataset.arr, { keepWindow: true }); });
  let rt = 0; window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { drawPork(); drawTof(); }, 80); });
  wirePork(); wireTof();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { st.playing = false; $("play").textContent = "Play"; }
}

function boot() {
  const u = readURL();
  wire(); syncShipInputs();
  document.querySelectorAll(".seg button").forEach((x) => x.setAttribute("aria-pressed", x.dataset.metric === st.metric));
  const now = Date.now() / 86400000 + 2440587.5;
  const def = C.WINDOWS.find((w) => C.jdFromISO(w.centre) >= now - 45) || C.WINDOWS[C.WINDOWS.length - 1];
  st.win = C.WINDOWS.find((w) => w.id === u.w) || (u.dep ? pickWindow(u.dep) : def);
  $("win").value = st.win.id;
  computeGrid(); buildPresets();
  try { initThree(); } catch (e) { $("scene-wrap").insertAdjacentHTML("beforeend", `<p class="trip-msg" style="position:absolute;left:12px;right:12px;top:50%">3D view needs WebGL, which this browser did not provide. The numbers and plots below still work.</p>`); console.error(e); }
  const m = st.presetMin;
  if (u.dep && u.arr) selectTrip(u.dep, u.arr, { keepWindow: !!u.w });
  else if (m) selectTrip(m.depJd, m.arrJd, { keepWindow: true });
  renderValidation();
}
boot();
window.marsTrip = { state: st, core: C };   // handy for debugging in the console
