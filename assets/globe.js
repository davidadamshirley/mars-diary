/* Mars Diary 3D globe: globe.html, #global | #jezero | #gale | #olympus | #valles | ?image=<id>.
   three.js r160 (vendored, MIT) as an ES module. Everything is relative-path and key-free. */
import * as THREE from 'three';
import { OrbitControls } from './vendor/three/OrbitControls.js';

const MD = window.MD;
const el = MD.el;
const $ = (id) => document.getElementById(id);
const R_MARS = 3396190;            // m, reference radius
const H_MIN = -8200, H_RANGE = 29500; // height PNG: 0 = -8200 m, 255 = +21300 m
const COLORS = { perseverance: '#ffd36b', curiosity: '#62d4ee' };
const ROVER = MD.ROVER_NAMES;
const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const params = new URLSearchParams(location.search);
const rad = Math.PI / 180;

/* ---------- quality ---------- */
const lowAuto = (window.matchMedia && matchMedia('(pointer:coarse)').matches) || innerWidth < 800 || (navigator.deviceMemory && navigator.deviceMemory <= 4);
const qParam = params.get('quality');
const LOW = qParam === 'low' ? true : qParam === 'high' ? false : !!lowAuto;
const SEG_W = LOW ? 128 : 256, SEG_H = LOW ? 64 : 128;
const TEX = {
  colorFirst: 'assets/globe/mars-color-2048.jpg',
  colorHigh: LOW ? null : 'assets/globe/mars-color-4096.jpg',
  height: LOW ? 'assets/globe/mars-height-1024.png' : 'assets/globe/mars-height-2048.png'
};

const msg = $('map-msg');
function showMsg(t, retry) {
  msg.hidden = false; msg.textContent = t;
  if (retry) { var b = document.createElement('button'); b.type = 'button'; b.className = 'btn retry'; b.textContent = 'Retry'; b.addEventListener('click', retry); msg.appendChild(document.createTextNode(' ')); msg.appendChild(b); }
}
function fatal(text) {
  const l = $('g-loading'); if (l) l.hidden = true;
  msg.hidden = false; msg.textContent = '';
  msg.appendChild(document.createTextNode(text + ' '));
  msg.appendChild(el('a', { href: 'map.html', text: 'Open the 2D map instead.' }));
}

/* ---------- renderer / scene ---------- */
const stage = $('globe');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: !LOW, alpha: false, powerPreference: 'high-performance' });
} catch (e) { renderer = null; }
if (!renderer) { fatal('Your browser could not start WebGL, which the 3D globe needs.'); throw new Error('no webgl'); }
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, LOW ? 1.5 : 2));
renderer.setClearColor(0x000000, 1);
stage.appendChild(renderer.domElement);
renderer.domElement.setAttribute('aria-hidden', 'true');
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  fatal('The graphics context was lost (the device may be low on memory).');
});
renderer.domElement.addEventListener('webglcontextrestored', () => { msg.hidden = true; draw(); });

const scene = new THREE.Scene();
const FOV = 40;
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.002, 300);
scene.add(camera);

// sun: fixed in camera space (upper left, a bit in front) so relief always reads on the visible disc
const sun = new THREE.DirectionalLight(0xfff1e0, 3.3);
sun.position.set(-1.4, 0.9, 0.8);
camera.add(sun);
scene.add(new THREE.AmbientLight(0xffffff, 0.55));

// stars
(function () {
  const n = LOW ? 900 : 1800, pos = new Float32Array(n * 3);
  let s = 12345;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < n; i++) {
    const z = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z);
    pos[i * 3] = Math.cos(a) * r * 120; pos[i * 3 + 1] = z * 120; pos[i * 3 + 2] = Math.sin(a) * r * 120;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.3, sizeAttenuation: false, transparent: true, opacity: 0.75, depthWrite: false })));
})();

// planet
const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
const geo = new THREE.SphereGeometry(1, SEG_W, SEG_H);
const planet = new THREE.Mesh(geo, mat);
scene.add(planet);

// thin dusty limb glow (additive, back faces of a slightly larger sphere)
const atmo = new THREE.Mesh(new THREE.SphereGeometry(1.17, 64, 32), new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
  vertexShader: 'varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: 'varying vec3 vN; void main(){ float a = clamp(-vN.z, 0.0, 1.0); float g = smoothstep(0.0, 0.52, a); g = pow(g, 2.2) * 0.42; gl_FragColor = vec4(vec3(1.0, 0.56, 0.36) * g, g); }'
}));
scene.add(atmo);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.09;
controls.enablePan = false; controls.minDistance = 1.006; controls.maxDistance = 6;
controls.zoomSpeed = 0.8; controls.autoRotateSpeed = 0.35;

/* ---------- geometry helpers ---------- */
function latLonToVec(lat, lon, r, out) {
  const p = lat * rad, l = lon * rad, c = Math.cos(p);
  return (out || new THREE.Vector3()).set(r * c * Math.cos(l), r * Math.sin(p), -r * c * Math.sin(l));
}
const normLon = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;

const T = { on: true, exag: 6, grid: null, ok: false };
// vertex height grid (0..1), sampled exactly like the GPU samples the displacement map at each sphere vertex
function buildGrid(canvas) {
  const W = canvas.width, H = canvas.height;
  const px = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const at = (x, y) => px[(Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))) * 4] / 255;
  const grid = new Float32Array((SEG_W + 1) * (SEG_H + 1));
  for (let iy = 0; iy <= SEG_H; iy++) {
    const fy = (iy / SEG_H) * H - 0.5, y0 = Math.floor(fy), ty = fy - y0;
    for (let ix = 0; ix <= SEG_W; ix++) {
      const fx = (ix / SEG_W) * W - 0.5, x0 = Math.floor(fx), tx = fx - x0;
      const a = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx, b = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
      grid[iy * (SEG_W + 1) + ix] = a * (1 - ty) + b * ty;
    }
  }
  T.grid = grid; T.ok = true;
}
function heightNorm(lat, lon) {
  if (!T.grid) return 0.28;   // ~0 m
  const gx = ((normLon(lon) + 180) / 360) * SEG_W, gy = ((90 - lat) / 180) * SEG_H;
  const x0 = Math.min(SEG_W - 1, Math.max(0, Math.floor(gx))), y0 = Math.min(SEG_H - 1, Math.max(0, Math.floor(gy)));
  const tx = Math.min(1, Math.max(0, gx - x0)), ty = Math.min(1, Math.max(0, gy - y0)), w = SEG_W + 1, g = T.grid;
  const a = g[y0 * w + x0] * (1 - tx) + g[y0 * w + x0 + 1] * tx, b = g[(y0 + 1) * w + x0] * (1 - tx) + g[(y0 + 1) * w + x0 + 1] * tx;
  return a * (1 - ty) + b * ty;
}
const elevM = (lat, lon) => H_MIN + heightNorm(lat, lon) * H_RANGE;
function surfaceR(lat, lon) { return T.on && T.ok ? 1 + (elevM(lat, lon) / R_MARS) * T.exag : 1; }
const LIFT = 0.0005;
const surfVec = (lat, lon, lift, out) => latLonToVec(lat, lon, surfaceR(lat, lon) + (lift || 0), out);

function applyTerrain() {
  const e = T.on ? T.exag : 0;
  mat.displacementScale = (H_RANGE / R_MARS) * e;
  mat.displacementBias = (H_MIN / R_MARS) * e;
  mat.bumpScale = T.ok ? 0.01 * (T.on ? T.exag : 1) : 0;
  $('exag-out').textContent = T.exag + '×';
  $('exag-note').textContent = T.on ? 'Terrain exaggerated ' + T.exag + '× (real MOLA elevation)' : 'Terrain off: smooth sphere (no elevation shown)';
  $('exag').disabled = !T.on;
  rebuildPositions();
  draw();
}

/* ---------- texture loading with progress ---------- */
const prog = { a: 0, b: 0 };
function showProgress() {
  const p = Math.round(((prog.a + prog.b) / 2) * 100);
  $('g-loading-text').textContent = 'Loading Mars… ' + p + '%';
  $('g-loading-bar').style.width = p + '%';
}
function loadImage(url, onProgress) {
  return fetch(url).then((r) => {
    if (!r.ok) throw new Error(url + ' ' + r.status);
    const total = +r.headers.get('content-length') || 0;
    if (!r.body || !r.body.getReader) return r.blob();
    const reader = r.body.getReader(), chunks = []; let got = 0;
    const pump = () => reader.read().then(({ done, value }) => {
      if (done) return new Blob(chunks, { type: r.headers.get('content-type') || '' });
      chunks.push(value); got += value.length;
      if (total && onProgress) onProgress(Math.min(1, got / total));
      return pump();
    });
    return pump();
  }).then((blob) => new Promise((res, rej) => {
    const u = URL.createObjectURL(blob), im = new Image();
    im.onload = () => { URL.revokeObjectURL(u); onProgress && onProgress(1); res(im); };
    im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('decode ' + url)); };
    im.src = u;
  }));
}
function colorTexture(im) {
  const t = new THREE.Texture(im);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  t.wrapS = THREE.ClampToEdgeWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
let loaded = false;
function loadTextures() {
  const color = loadImage(TEX.colorFirst, (p) => { prog.a = p; showProgress(); }).then((im) => {
    mat.map = colorTexture(im); mat.needsUpdate = true; return true;
  }).catch(() => { showMsg('The Mars imagery could not be loaded. Pins and tracks still work.'); mat.color.set(0x8a4a30); return false; });
  const height = loadImage(TEX.height, (p) => { prog.b = p; showProgress(); }).then((im) => {
    const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    c.getContext('2d').drawImage(im, 0, 0);
    buildGrid(c);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
    mat.displacementMap = t; mat.bumpMap = t; mat.needsUpdate = true;
  }).catch((e) => { console.error("HEIGHT", e && e.stack || e); T.on = false; T.ok = false; const b = $('t-terrain'); b.disabled = true; b.setAttribute('aria-pressed', 'false'); $('exag').disabled = true; });
  return Promise.all([color, height]).then(() => {
    loaded = true; $('g-loading').hidden = true;
    applyTerrain();
    if (TEX.colorHigh) {   // upgrade colour to 4096 in the background
      loadImage(TEX.colorHigh).then((im) => {
        const old = mat.map; mat.map = colorTexture(im); mat.needsUpdate = true; if (old) old.dispose(); draw();
      }).catch(() => {});
    }
  });
}

/* ---------- render loop (on demand) ---------- */
let raf = 0, idle = 0, lastT = 0, pressed = false, flight = null;
const camDir = new THREE.Vector3(), tmpV = new THREE.Vector3();
let userAuto = !reduceMotion;
function viewSize() { return { w: stage.clientWidth || 1, h: stage.clientHeight || 1 }; }
function resize() {
  const { w, h } = viewSize();
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
  camera.aspect = w / h; applyViewOffset();
  draw();
}
// on phones the popup is a bottom sheet: shift the globe into the visible top part
function applyViewOffset() {
  const { w, h } = viewSize();
  if (popupOpen && window.innerWidth < 720) camera.setViewOffset(w, h, 0, Math.round(h * 0.3), w, h);
  else camera.clearViewOffset();
  camera.updateProjectionMatrix();
}
function fitDistance() {
  const { w, h } = viewSize(), vf = FOV * rad, hf = 2 * Math.atan(Math.tan(vf / 2) * (w / h));
  const f = Math.min(vf, hf);
  return Math.min(5.2, (1 / Math.sin(f / 2)) * 1.12);
}
function clampCamera() {
  const d = camera.position.length(); camDir.copy(camera.position).divideScalar(d || 1);
  const lat = Math.asin(camDir.y) / rad, lon = Math.atan2(-camDir.z, camDir.x) / rad;
  const minD = Math.max(1.006, surfaceR(lat, lon) + 0.007);
  if (d < minD) camera.position.copy(camDir).multiplyScalar(minD);
  controls.rotateSpeed = Math.min(1, Math.max(0.06, (d - 1) * 0.75));
  controls.zoomSpeed = d < 1.3 ? 0.55 : 0.9;
  atmo.visible = d > 1.6;
}
function draw() {
  if (!renderer) return;
  clampCamera();
  renderer.render(scene, camera);
  placeOverlays();
}
function kick() { idle = 0; if (!raf) raf = requestAnimationFrame(tick); }
function tick(t) {
  raf = 0;
  const dt = Math.min(0.1, lastT ? (t - lastT) / 1000 : 0.016); lastT = t;
  let moving = false;
  if (flight) { stepFlight(t); moving = true; }
  controls.autoRotate = userAuto && !flight && !popupOpen && camera.position.length() > 1.8;
  const changed = controls.update(controls.autoRotate ? dt : null);
  if (changed || moving) draw();
  if (changed || moving || pressed || controls.autoRotate) idle = 0; else idle++;
  if (idle < 3) raf = requestAnimationFrame(tick); else lastT = 0;
}
controls.addEventListener('start', () => { pressed = true; flight = null; if (userAuto) setAuto(false); kick(); });
controls.addEventListener('end', () => { pressed = false; kick(); });
controls.addEventListener('change', kick);
new ResizeObserver(resize).observe(stage);
document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });

/* ---------- fly-to ---------- */
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
function flyTo(lat, lon, dist, instant) {
  const dir1 = latLonToVec(lat, lon, 1).normalize();
  const d1 = Math.max(dist, surfaceR(lat, lon) + 0.012);
  if (instant || reduceMotion) {
    flight = null; camera.position.copy(dir1).multiplyScalar(d1); camera.lookAt(0, 0, 0); controls.update(); draw(); kick(); return;
  }
  const dir0 = camera.position.clone().normalize(), d0 = camera.position.length();
  const q = new THREE.Quaternion().setFromUnitVectors(dir0, dir1);
  flight = { dir0, q, d0, d1, t0: performance.now(), dur: 1200 };
  kick();
}
function stepFlight(now) {
  const f = flight, k = Math.min(1, (now - f.t0) / f.dur), e = ease(k);
  const qi = new THREE.Quaternion().slerp(f.q, e);
  const d = Math.exp(Math.log(f.d0) * (1 - e) + Math.log(f.d1) * e);
  camera.position.copy(f.dir0).applyQuaternion(qi).multiplyScalar(d);
  camera.lookAt(0, 0, 0);
  if (k >= 1) flight = null;
}

const TRAV_BOUNDS = {};
const PRESETS = {
  global: () => ({ lat: 8, lon: -96, dist: fitDistance() }),
  jezero: () => ({ lat: 18.44, lon: 77.4, dist: 1.05 }),
  gale: () => ({ lat: -4.9, lon: 137.45, dist: 1.05 }),
  olympus: () => ({ lat: 18.65, lon: -133.8, dist: 2.1 }),
  valles: () => ({ lat: -13.9, lon: -59, dist: 2.5 })
};
function goPreset(name, instant) {
  if (!PRESETS[name]) name = 'global';
  const p = PRESETS[name](); if (TRAV_BOUNDS[name]) Object.assign(p, TRAV_BOUNDS[name]);
  flyTo(p.lat, p.lon, p.dist, instant);
  document.querySelectorAll('[data-preset]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.preset === name ? 'true' : 'false'));
}

/* ---------- overlay layer ---------- */
const overlay = $('overlay');
const labelLayer = el('div', { class: 'g-labels' }); overlay.appendChild(labelLayer);
const pinLayer = el('div', { class: 'g-pins' }); overlay.appendChild(pinLayer);
const FEATURES = [
  // [name, lat, lon(east), tier] tier 1 = always when zoomed out, 2 = mid zoom, 3 = close/mid
  ['Olympus Mons', 18.65, 226.2, 1], ['Tharsis Montes', 3.0, 248.0, 1], ['Valles Marineris', -13.9, 301.0, 1],
  ['Hellas Planitia', -42.4, 70.5, 1], ['Argyre Planitia', -49.7, 316.0, 1], ['Utopia Planitia', 46.7, 117.5, 1],
  ['Elysium Mons', 25.0, 147.2, 1], ['Isidis Planitia', 12.9, 88.0, 2], ['Syrtis Major', 8.4, 69.5, 2],
  ['Arabia Terra', 21.0, 6.0, 2], ['Noctis Labyrinthus', -7.0, 258.5, 2], ['Planum Boreum', 86.0, 0, 1], ['Planum Australe', -86.0, 0, 1],
  ['Jezero Crater', 18.44, 77.45, 3], ['Gale Crater', -5.4, 137.8, 3]
].map((f) => {
  const n = el('span', { class: 'g-label t' + f[3], text: f[0] }); labelLayer.appendChild(n);
  return { name: f[0], lat: f[1], lon: f[2], tier: f[3], el: n, pos: new THREE.Vector3() };
});
let labelsOn = true;

/* pins */
const state = { perseverance: true, curiosity: true, grokOnly: false };
let data = null, manifest = null, locs = [], byId = new Map(), highlightKey = null, popupOpen = false;
const nowMarks = {};
const lines = {};

function provText(p) { return p === 'sample' ? 'Sample description, not Grok output' : p === 'xai' ? 'Described by Grok (xAI API)' : 'Described by Grok'; }
function imgVisible(im) { return state[im.rover] && (!state.grokOnly || im.provider !== 'sample'); }

function buildLocs(images) {
  const m = new Map();
  images.forEach((im) => {
    if (!isFinite(im.lat) || !isFinite(im.lon)) return;
    const key = im.rover + '|' + im.lat.toFixed(5) + '|' + im.lon.toFixed(5);
    let l = m.get(key);
    if (!l) { l = { key, rover: im.rover, lat: im.lat, lon: normLon(im.lon), images: [], pos: new THREE.Vector3() }; m.set(key, l); }
    l.images.push(im); byId.set(im.id, l);
  });
  locs = [...m.values()];
  locs.forEach((l) => {
    l.images.sort((a, b) => (a.provider === 'sample') - (b.provider === 'sample') || b.sol - a.sol);
    const b = el('button', { type: 'button', class: 'g-pin g-pin-' + l.rover });
    b.appendChild(el('i', { class: 'dotp' })); b.appendChild(el('b', { class: 'cnt' }));
    b.addEventListener('click', (e) => { e.stopPropagation(); onPinClick(l); });
    l.el = b; l.vis = []; pinLayer.appendChild(b);
  });
  refreshPins();
}
function refreshPins() {
  locs.forEach((l) => {
    l.vis = l.images.filter(imgVisible);
    const hollow = l.vis.length > 0 && l.vis.every((i) => i.provider === 'sample');
    l.el.classList.toggle('hollow', hollow);
    l.el.classList.toggle('hl', l.key === highlightKey);
  });
  const shown = locs.reduce((a, l) => a + l.vis.length, 0);
  const s = $('shown'); if (s) s.textContent = 'Showing ' + shown + '.';
  Object.keys(lines).forEach((r) => { lines[r].visible = state[r]; });
  Object.keys(nowMarks).forEach((r) => { nowMarks[r].el.hidden = !state[r]; });
  draw();
}
function rebuildPositions() {
  locs.forEach((l) => surfVec(l.lat, l.lon, LIFT, l.pos));
  FEATURES.forEach((f) => surfVec(f.lat, f.lon, 0, f.pos));
  Object.keys(nowMarks).forEach((r) => surfVec(nowMarks[r].lat, nowMarks[r].lon, LIFT, nowMarks[r].pos));
  Object.keys(lines).forEach((r) => {
    const L = lines[r];
    L.children.forEach((ln) => {
      const pts = ln.userData.pts, attr = ln.geometry.attributes.position, v = new THREE.Vector3();
      for (let i = 0; i < pts.length; i++) { surfVec(pts[i][1], normLon(pts[i][0]), LIFT, v); attr.setXYZ(i, v.x, v.y, v.z); }
      attr.needsUpdate = true; ln.geometry.computeBoundingSphere();
    });
  });
}

function addTraverse(rover, t) {
  const g = new THREE.Group();
  let minLat = 90, maxLat = -90, minLon = 999, maxLon = -999;
  (t.lines || []).forEach((pts) => {
    if (!pts || pts.length < 2) return;
    pts.forEach((p) => { minLat = Math.min(minLat, p[1]); maxLat = Math.max(maxLat, p[1]); const lo = normLon(p[0]); minLon = Math.min(minLon, lo); maxLon = Math.max(maxLon, lo); });
    const geom = new THREE.BufferGeometry(); geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts.length * 3), 3));
    const ln = new THREE.Line(geom, new THREE.LineBasicMaterial({ color: new THREE.Color(COLORS[rover]) }));
    ln.userData.pts = pts; ln.frustumCulled = false; g.add(ln);
  });
  lines[rover] = g; scene.add(g);
  if (maxLat > minLat) {
    const span = Math.max(maxLat - minLat, (maxLon - minLon) * Math.cos(((minLat + maxLat) / 2) * rad)) * rad;
    TRAV_BOUNDS[rover === 'perseverance' ? 'jezero' : 'gale'] = { lat: (minLat + maxLat) / 2, lon: (minLon + maxLon) / 2, dist: 1 + Math.max(0.016, span * 1.25) };
  }
}

function addNow(rover, cur) {
  if (!cur || !isFinite(cur.lat)) return;
  const label = ROVER[rover] + ': position as of sol ' + cur.sol;
  const b = el('button', { type: 'button', class: 'g-now g-now-' + rover, 'aria-label': label, title: label });
  b.appendChild(el('i', {})); b.appendChild(el('span', { class: 'g-now-tip', text: label }));
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    openPopupNow(rover, cur);
  });
  pinLayer.appendChild(b);
  nowMarks[rover] = { el: b, lat: cur.lat, lon: normLon(cur.lon), pos: new THREE.Vector3() };
}

/* per frame overlay projection + screen-space clustering */
const projV = new THREE.Vector3();
const CL_R = 24;
function placeOverlays() {
  if (!loaded && !locs.length) return;
  const { w, h } = viewSize(), cam = camera.position, d = cam.length();
  camera.updateMatrixWorld();
  const front = (p) => p.dot(cam) > p.lengthSq() + 0.0003;
  const project = (p, out) => { projV.copy(p).project(camera); out.x = (projV.x * 0.5 + 0.5) * w; out.y = (-projV.y * 0.5 + 0.5) * h; return projV.z < 1; };
  // labels
  labelLayer.hidden = !labelsOn;
  if (labelsOn) {
    const o = { x: 0, y: 0 };
    FEATURES.forEach((f) => {
      const n = tmpV.copy(f.pos).normalize(), c = n.dot(camDir.copy(cam).normalize());
      const zoomOk = f.tier === 1 ? d > 1.5 : f.tier === 2 ? d > 1.25 && d < 3.1 : d < 2.4 && d > 1.12;
      const alpha = zoomOk ? Math.min(1, Math.max(0, (c - 0.1) / 0.25)) : 0;
      if (alpha <= 0 || !project(f.pos, o)) { f.el.style.opacity = 0; f.el.style.visibility = 'hidden'; return; }
      f.el.style.visibility = 'visible'; f.el.style.opacity = alpha;
      f.el.style.transform = 'translate(' + o.x.toFixed(1) + 'px,' + o.y.toFixed(1) + 'px) translate(-50%,-50%)';
    });
  }
  // pins
  const items = [];
  locs.forEach((l) => {
    const ok = l.vis.length > 0 && front(l.pos);
    const o = { x: 0, y: 0 };
    if (!ok || !project(l.pos, o)) { l.el.style.display = 'none'; return; }
    l.sx = o.x; l.sy = o.y; l.members = [l]; l.total = l.vis.length; l.lead = true; items.push(l);
  });
  items.sort((a, b) => b.vis.length - a.vis.length);
  const leads = [];
  items.forEach((l) => {
    const host = leads.find((m) => m.rover === l.rover && Math.hypot(m.sx - l.sx, m.sy - l.sy) < CL_R);
    if (host) { host.members.push(l); host.total += l.vis.length; l.lead = false; l.el.style.display = 'none'; } else leads.push(l);
  });
  leads.forEach((l) => {
    l.el.style.display = '';
    l.el.style.transform = 'translate(' + l.sx.toFixed(1) + 'px,' + l.sy.toFixed(1) + 'px)';
    const c = l.el.lastChild; c.textContent = l.total > 1 ? String(l.total) : '';
    l.el.classList.toggle('multi', l.members.length > 1);
    l.el.classList.toggle('hl', l.members.some((m) => m.key === highlightKey));
    l.el.setAttribute('aria-label', ROVER[l.rover] + ': ' + l.total + (l.total === 1 ? ' photo' : ' photos') + (l.members.length > 1 ? ' in ' + l.members.length + ' places, zoom in' : ' at this place'));
  });
  // current position rings
  Object.keys(nowMarks).forEach((r) => {
    const m = nowMarks[r], o = { x: 0, y: 0 };
    if (!state[r] || !front(m.pos) || !project(m.pos, o)) { m.el.style.display = 'none'; return; }
    m.el.style.display = ''; m.el.style.transform = 'translate(' + o.x.toFixed(1) + 'px,' + o.y.toFixed(1) + 'px)';
  });
}

function onPinClick(l) {
  const lead = l.members && l.members.length > 1 ? l : null;
  const d = camera.position.length();
  if (lead && d - surfaceR(l.lat, l.lon) > 0.03) {
    // zoom toward the cluster centre so its places separate
    const c = new THREE.Vector3();
    lead.members.forEach((m) => c.add(tmpV.copy(m.pos).normalize()));
    c.normalize();
    flyTo(Math.asin(c.y) / rad, Math.atan2(-c.z, c.x) / rad, 1 + (d - 1) * 0.3);
    return;
  }
  const group = lead ? lead.members : [l];
  openPopup(group.reduce((a, m) => a.concat(m.vis), []), l);
}

/* ---------- popup ---------- */
const pop = $('g-pop');
let lastFocus = null;
function closePopup() {
  if (pop.hidden) return;
  pop.hidden = true; popupOpen = false; highlightKey = null; applyViewOffset();
  document.body.classList.remove('has-pop');
  if (lastFocus && document.contains(lastFocus)) { try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  refreshPins(); kick();
}
function showPop(children, label) {
  lastFocus = document.activeElement;
  pop.textContent = '';
  pop.setAttribute('aria-label', label);
  const close = el('button', { type: 'button', class: 'g-pop-x', 'aria-label': 'Close', text: '×' });
  close.addEventListener('click', closePopup);
  pop.appendChild(close);
  children.forEach((c) => pop.appendChild(c));
  pop.hidden = false; popupOpen = true; document.body.classList.add('has-pop'); applyViewOffset(); draw();
  pop.scrollTop = 0; close.focus({ preventScroll: true });
}
function detailFor(im) {
  const cam = MD.cameraName(manifest, im.rover, im.camera || '');
  const box = el('div', { class: 'pop-thumb' });
  if (im.thumb) {
    const img = el('img', { src: im.thumb, alt: im.text || 'Rover photo', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', () => { box.hidden = true; });
    box.appendChild(img);
  } else box.hidden = true;
  const site = im.site != null && im.drive != null ? ' (NASA waypoint, site ' + im.site + ' drive ' + im.drive + ')' : ' (NASA waypoint)';
  return el('div', { class: 'pop' }, [
    box,
    el('p', { class: 'pop-meta', text: [ROVER[im.rover] + ', sol ' + im.sol, cam].filter(Boolean).join(' · ') }),
    el('p', { class: 'pop-text', text: im.text || '' }),
    el('p', { class: 'pop-prov pop-' + (im.provider === 'sample' ? 'sample' : 'grok'), text: provText(im.provider) }),
    el('p', { class: 'pop-pos', text: im.q === 'exact' ? 'Exact rover position' + site : 'Approximate position (nearest earlier waypoint)' }),
    el('a', { class: 'pop-link', href: MD.imageHref(im.id), text: 'Open image page' })
  ]);
}
function openPopup(images, loc, selectId) {
  if (!images.length) return;
  highlightKey = loc ? loc.key : null;
  setAuto(false);
  const detail = el('div', { class: 'g-detail' });
  const head = el('p', { class: 'g-pop-head', text: images.length + (images.length === 1 ? ' photo' : ' photos') + ' here' });
  const children = [head, detail];
  const sel = (im, btns) => {
    detail.textContent = ''; detail.appendChild(detailFor(im));
    btns.forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === im.id ? 'true' : 'false'));
  };
  if (images.length > 1) {
    const strip = el('div', { class: 'g-strip', role: 'group', 'aria-label': 'Photos at this location' });
    const btns = images.map((im) => {
      const cam = MD.cameraName(manifest, im.rover, im.camera || '');
      const b = el('button', { type: 'button', class: 'g-th' + (im.provider === 'sample' ? ' sample' : ''), 'data-id': im.id, 'aria-pressed': 'false',
        'aria-label': ROVER[im.rover] + ' sol ' + im.sol + ' ' + cam });
      if (im.thumb) b.appendChild(el('img', { src: im.thumb, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }));
      b.addEventListener('click', () => sel(im, btns));
      strip.appendChild(b); return b;
    });
    children.push(strip);
    sel(images.find((i) => i.id === selectId) || images[0], btns);
  } else sel(images[0], []);
  showPop(children, 'Photos at this location');
  refreshPins();
}
function openPopupNow(rover, cur) {
  setAuto(false);
  showPop([el('div', { class: 'pop' }, [
    el('p', { class: 'pop-meta', text: ROVER[rover] }),
    el('p', { class: 'pop-text', text: 'Last known position: position as of sol ' + cur.sol + ' (the newest photo here was taken then).' }),
    el('p', { class: 'pop-pos', text: 'Site ' + cur.site + ', drive ' + cur.drive + ' · ' + cur.lat.toFixed(4) + '°, ' + cur.lon.toFixed(4) + '°E' })
  ])], ROVER[rover] + ' position');
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePopup(); });
stage.addEventListener('pointerdown', () => { if (popupOpen && matchMedia('(max-width: 719px)').matches) closePopup(); });

/* ---------- panel ---------- */
const panelBody = $('panel-body'), toggle = $('panel-toggle');
function setPanel(open) {
  panelBody.hidden = !open;
  toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  toggle.setAttribute('aria-label', open ? 'Collapse globe controls' : 'Expand globe controls');
  toggle.textContent = open ? '−' : '+';
}
setPanel(window.innerWidth >= 720);
toggle.addEventListener('click', () => setPanel(panelBody.hidden));

function setPressed(id, v) { $(id).setAttribute('aria-pressed', v ? 'true' : 'false'); }
function setAuto(v) { userAuto = v; setPressed('t-rotate', v); if (v) kick(); }
setPressed('t-rotate', userAuto);
$('t-rotate').addEventListener('click', () => { setAuto(!userAuto); });
$('t-labels').addEventListener('click', () => { labelsOn = !labelsOn; setPressed('t-labels', labelsOn); draw(); });
$('t-terrain').addEventListener('click', () => { T.on = !T.on; setPressed('t-terrain', T.on); applyTerrain(); });
$('exag').addEventListener('input', (e) => { T.exag = +e.target.value; applyTerrain(); });
document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
  history.replaceState(null, '', location.pathname + '#' + b.dataset.preset); updateSwitch(); closePopup(); setAuto(false); goPreset(b.dataset.preset);
}));
document.querySelectorAll('[data-rover]').forEach((b) => b.addEventListener('click', () => {
  state[b.dataset.rover] = !state[b.dataset.rover]; setPressed_(b, state[b.dataset.rover]); refreshPins();
}));
function setPressed_(b, v) { b.setAttribute('aria-pressed', v ? 'true' : 'false'); }
$('grok-only').addEventListener('click', (e) => { state.grokOnly = !state.grokOnly; setPressed_(e.currentTarget, state.grokOnly); refreshPins(); });
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (PRESETS[h]) { updateSwitch(); goPreset(h); } });
function updateSwitch() { $('seg-2d').href = 'map.html' + location.search + location.hash; }
updateSwitch();

/* ---------- deep link ---------- */
function openImage(id) {
  const l = byId.get(id);
  if (!l) { showMsg('That photo has no known position on the globe yet.'); goPreset('global', true); return; }
  const im = l.images.find((i) => i.id === id);
  state[im.rover] = true; state.grokOnly = false;
  document.querySelectorAll('[data-rover]').forEach((b) => setPressed_(b, true)); setPressed_($('grok-only'), false);
  setAuto(false);
  document.querySelectorAll('[data-preset]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  flyTo(l.lat, l.lon, surfaceR(l.lat, l.lon) + 0.045, true);
  highlightKey = l.key;
  refreshPins();
  openPopup(l.images, l, id);
}

/* ---------- load ---------- */
function fetchRetry(u) { return MD.fetchJSON(u).catch(() => new Promise((r) => setTimeout(r, 500)).then(() => MD.fetchJSON(u))); }
function start() {
  camera.position.set(0, 0, 4);
  resize();
  goPreset('global', true);
  const texP = loadTextures();
  const manP = fetchRetry('data/index/manifest.json').then((m) => { manifest = m; }).catch(() => {});
  const travP = Promise.all(['perseverance', 'curiosity'].map((r) =>
    fetchRetry('data/map/traverse-' + r + '.json').then((t) => addTraverse(r, t)).catch(() => {})));
  const dataP = fetchRetry('data/index/map.json').then((d) => {
    data = d;
    const grok = Object.keys(d.rovers || {}).reduce((a, r) => a + (d.rovers[r].plotted_grok || 0), 0);
    const c = $('counts'); c.textContent = '';
    c.appendChild(document.createTextNode(d.plotted + ' described photos plotted (' + grok + ' by Grok). ')); c.appendChild(el('span', { id: 'shown' }));
    $('built').textContent = 'Positions as of data built ' + (d.generated_at || 'unknown') + '.';
    buildLocs(d.images || []);
    Object.keys(d.rovers || {}).forEach((r) => addNow(r, d.rovers[r].current));
  }).catch((e) => { console.error('DATA', e && e.stack || e); $('counts').textContent = 'Photo data unavailable.'; showMsg('Could not load the photo data. The globe still works.', () => location.reload()); });
  Promise.all([texP, manP, travP, dataP]).then(() => {
    applyTerrain(); refreshPins();
    const q = params.get('image');
    if (q) { openImage(q); return; }
    const h = location.hash.slice(1);
    goPreset(PRESETS[h] ? h : 'global', true);
    if (PRESETS[h]) setAuto(false);
    draw();
  });
}
setTimeout(start, 0);
