/* Mars Base Planner UI: map picker, assumptions, cards, charts, templated read-out. Physics lives in engine.js. */
(function () {
  'use strict';
  var M = window.MarsBase, C = M.C, ISRU = M.ISRU, NS = M.NS;
  var $ = function (id) { return document.getElementById(id); };
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var KWE_H = C.SOL_S / 3600;                        // hours per sol
  var DATA = null, SITE = null;

  var PRESETS = [
    { id: 'arcadia', name: 'Arcadia Planitia', lat: 47.0, lon: -168.0, note: 'SWIM pilot-study region, mid-latitude ice' },
    { id: 'jezero', name: 'Jezero', lat: 18.44, lon: 77.45, note: 'Perseverance landing site' },
    { id: 'gale', name: 'Gale', lat: -5.4, lon: 137.8, note: 'Curiosity landing site' },
    { id: 'phlegra', name: 'Phlegra Montes', lat: 41.0, lon: 167.0, note: 'Mid-latitude mountains with ice-rich terrain' },
    { id: 'hellas', name: 'Hellas', lat: -42.7, lon: 70.0, note: 'Deepest basin, thickest air' },
    { id: 'np', name: 'North pole', lat: 85.0, lon: 0.0, note: 'Outside SWIM coverage' },
    { id: 'sp', name: 'South pole', lat: -85.0, lon: 0.0, note: 'Outside SWIM coverage' }
  ];
  var WATER = {
    ice: { label: 'Mine local ice: borehole well', kwh: +ISRU.waterKwhKgBorehole.toFixed(2), needsIce: true },
    regolith: { label: 'Mine local ice: heated regolith extraction', kwh: +ISRU.waterKwhKgRegolith.toFixed(2), needsIce: true },
    delivered: { label: 'Water supplied from elsewhere (not counted)', kwh: 0, needsIce: false }
  };
  var DEFAULTS = { lat: 47.0, lon: -168.0, area: 50000, eff: 27.4, tilt: 0, clean: 100, scen: 'median', ls0: 0, fis: 0, ship: ISRU.shipT, of: ISRU.OF,
    ep: +ISRU.plantKwhKg.toFixed(2), ws: 'ice', ew: WATER.ice.kwh, ign: 0 };
  var S = {};            // current state
  var charts = {};

  /* ---------------- helpers ---------------- */
  function fmt(x, d) { return (x === null || x === undefined || x !== x) ? 'n/a' : Number(x).toLocaleString('en-US', { maximumFractionDigits: d === undefined ? 0 : d, minimumFractionDigits: d === undefined ? 0 : d }); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function mean(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s / a.length; }
  function minOf(a) { var m = Infinity; for (var i = 0; i < a.length; i++) if (a[i] < m) m = a[i]; return m; }
  function maxOf(a) { var m = -Infinity; for (var i = 0; i < a.length; i++) if (a[i] > m) m = a[i]; return m; }
  function winMin(a, w) {            // lowest circular w-sol mean
    var s = 0, i, best = Infinity; for (i = 0; i < w; i++) s += a[i];
    for (i = 0; i < a.length; i++) { if (s < best) best = s; s += a[(i + w) % a.length] - a[i]; }
    return best / w;
  }
  function msg(t) { var m = $('msg'); if (!t) { m.hidden = true; return; } m.hidden = false; m.textContent = t; }
  function season(ls) { return ls < 90 ? 'northern spring' : ls < 180 ? 'northern summer' : ls < 270 ? 'northern autumn' : 'northern winter'; }
  function latStr(l) { return Math.abs(l).toFixed(1) + '\u00b0' + (l >= 0 ? 'N' : 'S'); }
  function lonStr(l) { var e = ((l % 360) + 360) % 360; return e.toFixed(1) + '\u00b0E'; }

  /* ---------------- URL state ---------------- */
  function readUrl() {
    var q = new URLSearchParams(location.search), o = Object.assign({}, DEFAULTS);
    Object.keys(DEFAULTS).forEach(function (k) {
      if (!q.has(k)) return;
      var v = q.get(k);
      o[k] = (k === 'scen' || k === 'ws') ? v : parseFloat(v);
      if (o[k] !== o[k]) o[k] = DEFAULTS[k];
    });
    if (!WATER[o.ws]) o.ws = 'ice';
    if (!q.has('ew') && q.has('ws')) o.ew = WATER[o.ws].kwh;
    o.lat = Math.max(-89.9, Math.min(89.9, o.lat)); o.lon = ((o.lon + 180) % 360 + 360) % 360 - 180;
    o.area = Math.max(0, o.area); o.eff = Math.max(1, Math.min(60, o.eff)); o.tilt = Math.max(0, Math.min(90, o.tilt));
    o.clean = Math.max(0, Math.min(400, o.clean)); o.fis = Math.max(0, Math.min(200, Math.round(o.fis)));
    o.ship = Math.max(1, o.ship); o.of = Math.max(0.5, Math.min(10, o.of)); o.ep = Math.max(0.5, o.ep); o.ew = Math.max(0, o.ew);
    o.ls0 = Math.max(0, Math.min(359, o.ls0)); o.ign = o.ign ? 1 : 0;
    return o;
  }
  function writeUrl() {
    var q = new URLSearchParams();
    Object.keys(DEFAULTS).forEach(function (k) {
      var v = S[k], d = DEFAULTS[k];
      if (k === 'lat' || k === 'lon') { q.set(k, (+v).toFixed(2)); return; }
      if (String(v) !== String(d)) q.set(k, v);
    });
    var url = location.pathname + (q.toString() ? '?' + q.toString() : '');
    try { history.replaceState(null, '', url); } catch (e) { /* ignore */ }
  }

  /* ---------------- data ---------------- */
  function gunzip(buf) {
    if (!window.DecompressionStream) return Promise.reject(new Error('This browser cannot unpack the data files (DecompressionStream is missing).'));
    var ds = new DecompressionStream('gzip');
    return new Response(new Response(buf).body.pipeThrough(ds)).arrayBuffer();
  }
  function load(manifest, name, T) {
    return fetch('../data/base/' + manifest[name].file).then(function (r) { if (!r.ok) throw new Error('Could not load ' + name + ' (' + r.status + ')'); return r.arrayBuffer(); })
      .then(gunzip).then(function (b) { return new T(b); });
  }
  function loadAll() {
    return fetch('../data/base/manifest.json').then(function (r) { return r.json(); }).then(function (man) {
      return Promise.all([load(man, 'topo', Int16Array), load(man, 'surf', Uint16Array), load(man, 'ice', Uint8Array), load(man, 'dust', Uint8Array)]).then(function (a) {
        return { topo: a[0], surf: a[1], ice: a[2], dust: a[3], dustYears: man.dust.years, manifest: man };
      });
    });
  }

  /* ---------------- map ---------------- */
  var map, marker, iceLayer = null, iceUrl = null, baseLayers = {}, baseKey = 'viking';
  var TILES = {
    viking: 'https://trek.nasa.gov/tiles/Mars/EQ/Mars_Viking_MDIM21_ClrMosaic_global_232m/1.0.0/default/default028mm/{z}/{y}/{x}.jpg',
    mola: 'https://trek.nasa.gov/tiles/Mars/EQ/Mars_MGS_MOLA_ClrShade_merge_global_463m/1.0.0/default/default028mm/{z}/{y}/{x}.jpg'
  };
  function initMap() {
    if (!window.L) { msg('The map library could not be loaded. You can still type a latitude and longitude.'); return; }
    map = L.map('bmap', { crs: L.CRS.EPSG4326, zoomSnap: 0.25, zoomDelta: 0.5, maxZoom: 8, minZoom: 0, worldCopyJump: false, maxBounds: [[-90, -180], [90, 180]],
      maxBoundsViscosity: 1, zoomControl: false, attributionControl: false, zoomAnimation: !reduceMotion, fadeAnimation: !reduceMotion, markerZoomAnimation: !reduceMotion });
    L.control.zoom({ position: 'topright' }).addTo(map);
    L.control.attribution({ prefix: false, position: 'bottomright' }).addTo(map).addAttribution(
      'Basemap: NASA/JPL/USGS <a href="https://trek.nasa.gov/mars/" rel="noopener">Viking MDIM 2.1 and MGS MOLA via NASA Trek</a>. <a href="https://leafletjs.com" rel="noopener">Leaflet</a>.');
    var errs = 0;
    Object.keys(TILES).forEach(function (k) {
      baseLayers[k] = L.tileLayer(TILES[k], { noWrap: true, bounds: [[-90, -180], [90, 180]], maxNativeZoom: 7, maxZoom: 8, tileSize: 256, keepBuffer: 1, updateWhenIdle: true,
        errorTileUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==' });
      baseLayers[k].on('tileerror', function () { if (++errs === 6) msg('Some basemap tiles could not be loaded. The calculations do not depend on them.'); });
    });
    baseLayers[baseKey].addTo(map);
    map.fitBounds([[-90, -180], [90, 180]]);
    marker = L.marker([S.lat, S.lon], { draggable: true, keyboard: true, title: 'Base location',
      icon: L.divIcon({ className: '', html: '<div class="pin"></div>', iconSize: [44, 44], iconAnchor: [22, 22] }) }).addTo(map);
    marker.on('dragend', function () { var p = marker.getLatLng(); setPoint(p.lat, p.lng, true); });
    map.on('click', function (e) { setPoint(e.latlng.lat, e.latlng.lng, true); });
    document.querySelectorAll('[data-base]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.dataset.base; if (k === baseKey) return;
        map.removeLayer(baseLayers[baseKey]); baseLayers[k].addTo(map); baseKey = k;
        document.querySelectorAll('[data-base]').forEach(function (x) { x.setAttribute('aria-pressed', x.dataset.base === k ? 'true' : 'false'); });
      });
    });
    $('ice-toggle').addEventListener('click', function () {
      var on = this.getAttribute('aria-pressed') !== 'true'; this.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) showIce(); else if (iceLayer) map.removeLayer(iceLayer);
    });
  }
  function showIce() {
    if (!DATA || !map) return;
    if (!iceUrl) {
      var cv = document.createElement('canvas'); cv.width = 1440; cv.height = 480;
      var ctx = cv.getContext('2d'), im = ctx.createImageData(1440, 480), n = 1440 * 480;
      for (var i = 0; i < n; i++) {
        var v = DATA.ice[i], o = i * 4;
        if (v === 255) { im.data[o + 3] = 0; continue; }
        var c = (v - 100) / 100, a = Math.min(1, Math.abs(c) * 1.4 + .12);
        if (c >= 0) { im.data[o] = 60; im.data[o + 1] = 210; im.data[o + 2] = 255; } else { im.data[o] = 255; im.data[o + 1] = 90; im.data[o + 2] = 70; }
        im.data[o + 3] = Math.round(a * 190);
      }
      ctx.putImageData(im, 0, 0); iceUrl = cv.toDataURL('image/png');
    }
    if (!iceLayer) iceLayer = L.imageOverlay(iceUrl, [[-60, -180], [60, 180]], { opacity: 0.85, interactive: false, alt: 'SWIM ice consistency 0 to 1 m: blue = consistent with ice, red = inconsistent' });
    iceLayer.addTo(map);
  }

  /* ---------------- inputs ---------------- */
  var FIELDS = [
    { grp: 'Solar array', f: [
      { k: 'area', label: 'Array area (m\u00b2)', step: 1000, min: 0, src: 'Your choice. 50,000 m\u00b2 = 5 ha.' },
      { k: 'eff', label: 'Cell efficiency (%)', step: 0.1, min: 1, max: 60, src: '27.4% = best Mars-spectrum triple-junction cell reported (WCPEC 2006, doi:10.1109/WCPEC.2006.279843). Packing and wiring losses are not included.' },
      { k: 'tilt', label: 'Tilt toward equator (\u00b0)', step: 5, min: 0, max: 90, src: '0 = flat. Isotropic-sky transposition (Liu & Jordan 1963); the Mars model itself is for horizontal surfaces.' },
      { k: 'clean', label: 'Array cleaned every (sols)', step: 10, min: 0, max: 400, src: 'Dust lowers output about 0.2% per sol (typical; 0.05\u20132%, Lorenz et al. 2020). Mean derate = 1 \u2212 0.002 \u00d7 sols/2. 0 = always clean.' }
    ] },
    { grp: 'Dust and season', f: [
      { k: 'scen', label: 'Dust scenario', type: 'select', src: 'From 13 Mars years of measured dust opacity (MY24\u201336, Montabone et al.). Replay a real year, e.g. the 2018 global storm (MY34).' },
      { k: 'ls0', label: 'Production starts at', type: 'select', src: 'Solar longitude Ls. Ls 0 = northern spring equinox.' }
    ] },
    { grp: 'Propellant plant (ISRU)', f: [
      { k: 'ship', label: 'Ship propellant (t)', step: 50, min: 1, src: 'Starship propellant capacity, about 1,200 t (SpaceX Starship page).' },
      { k: 'of', label: 'O\u2082 : CH\u2084 mass ratio', step: 0.1, min: 0.5, max: 10, src: 'Raptor runs about 3.6:1 by mass (publicly stated; stoichiometric is 4:1).' },
      { k: 'ep', label: 'Plant energy (kWh per kg propellant)', step: 0.1, min: 0.5, src: '8.2 = NASA 2023 kiloton-class plant: about 190 kW for 18.5 kg/h O\u2082 + 4.6 kg/h CH\u2084. TU Delft 2023 modelled 6.5.' },
      { k: 'ws', label: 'Water source', type: 'select', src: 'Needs ice. The SWIM maps decide whether this site has any.' },
      { k: 'ew', label: 'Water mining energy (kWh per kg water)', step: 0.1, min: 0, src: 'Derived from NASA 2023 rig power divided by throughput (peak power, so conservative): borehole 5.35, regolith 11.8.' },
      { k: 'ign', label: 'Ignore SWIM ice evidence (what-if)', type: 'check', src: 'Tick to see what production would be if ice were there.' },
      { k: 'fis', label: 'Fission units (10 kWe each)', step: 1, min: 0, max: 200, src: 'NASA Kilopower, 10 kWe unit, about 1,500 kg. Runs day and night.' }
    ] }
  ];
  function buildInputs() {
    var host = $('assume'), h = '';
    FIELDS.forEach(function (g) {
      h += '<div class="grp">' + g.grp + '</div>';
      g.f.forEach(function (f) {
        var id = 'in-' + f.k;
        if (f.type === 'select') h += '<label>' + f.label + '<select id="' + id + '"></select><span class="src">' + f.src + '</span></label>';
        else if (f.type === 'check') h += '<label class="chk"><input type="checkbox" id="' + id + '"><span>' + f.label + '<span class="src">' + f.src + '</span></span></label>';
        else h += '<label>' + f.label + '<input type="number" id="' + id + '" step="' + (f.step || 1) + '" min="' + (f.min === undefined ? '' : f.min) + '"' + (f.max !== undefined ? ' max="' + f.max + '"' : '') + ' inputmode="decimal"><span class="src">' + f.src + '</span></label>';
      });
    });
    host.innerHTML = h;
    var sc = $('in-scen'), opts = '<option value="median">Typical year (median of 13)</option><option value="p90">Dusty (90th percentile at each season)</option><option value="max">Worst case (highest ever seen at each season)</option><option value="min">Clearest (lowest seen)</option>';
    DATA.dustYears.forEach(function (y) { opts += '<option value="MY' + y + '">Replay Mars Year ' + y + ' (c. ' + Math.floor(1955.32 + (y - 1) * 1.8808) + '\u2013' + Math.floor(1955.32 + y * 1.8808) + ')</option>'; });
    sc.innerHTML = opts;
    var l0 = '', names = ['northern spring equinox', 'northern summer solstice', 'northern autumn equinox', 'northern winter solstice'];
    for (var l = 0; l < 360; l += 30) l0 += '<option value="' + l + '">Ls ' + l + (l % 90 === 0 ? ' (' + names[l / 90] + ')' : '') + '</option>';
    $('in-ls0').innerHTML = l0;
    var ws = ''; Object.keys(WATER).forEach(function (k) { ws += '<option value="' + k + '">' + WATER[k].label + '</option>'; });
    $('in-ws').innerHTML = ws;
    FIELDS.forEach(function (g) { g.f.forEach(function (f) {
      var el = $('in-' + f.k);
      el.addEventListener('change', function () {
        var v = f.type === 'check' ? (el.checked ? 1 : 0) : (f.type === 'select' && f.k !== 'ls0' ? el.value : parseFloat(el.value));
        if (v !== v) return;
        S[f.k] = v;
        if (f.k === 'ws') { S.ew = WATER[v].kwh; }
        syncInputs(); schedule();
      });
    }); });
  }
  function syncInputs() {
    FIELDS.forEach(function (g) { g.f.forEach(function (f) {
      var el = $('in-' + f.k); if (!el) return;
      if (f.type === 'check') el.checked = !!S[f.k]; else el.value = S[f.k];
    }); });
    $('lat').value = (+S.lat).toFixed(2); $('lon').value = (+S.lon).toFixed(2);
  }
  function buildPresets() {
    var host = $('presets');
    host.innerHTML = PRESETS.map(function (p) { return '<button type="button" data-p="' + p.id + '" title="' + esc(p.note) + '">' + esc(p.name) + '</button>'; }).join('');
    host.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-p]'); if (!b) return;
      var p = PRESETS.filter(function (x) { return x.id === b.dataset.p; })[0];
      setPoint(p.lat, p.lon, true, true);
    });
  }
  function setPoint(lat, lon, fromUser, fly) {
    S.lat = Math.max(-89.9, Math.min(89.9, lat)); S.lon = ((lon + 180) % 360 + 360) % 360 - 180;
    if (marker) marker.setLatLng([S.lat, S.lon]);
    if (map && fly) map.panTo([S.lat, S.lon], { animate: !reduceMotion });
    syncInputs(); schedule();
    document.querySelectorAll('#presets button').forEach(function (b) {
      var p = PRESETS.filter(function (x) { return x.id === b.dataset.p; })[0];
      b.setAttribute('aria-pressed', Math.abs(p.lat - S.lat) < 0.02 && Math.abs(p.lon - S.lon) < 0.02 ? 'true' : 'false');
    });
  }

  /* ---------------- compute ---------------- */
  var timer = null, thermalCache = {};
  function schedule() { clearTimeout(timer); timer = setTimeout(run, 60); }

  function run() {
    var t0 = performance.now();
    var site = M.sampleSite(DATA, S.lat, S.lon); site.dustYears = DATA.dustYears; SITE = site;
    var tauSel = M.tauAtSols(M.tauBins(site, S.scen)), tauMed = M.tauAtSols(M.tauBins(site, 'median'));
    var tauMax = M.tauAtSols(M.tauBins(site, 'max')), tauMin = M.tauAtSols(M.tauBins(site, 'min')), tauP90 = M.tauAtSols(M.tauBins(site, 'p90'));
    var opt = { tilt: S.tilt };
    var dustF = Math.max(0, 1 - 0.002 * S.clean / 2), eta = S.eff / 100;
    var solSel = M.solarYear(site, tauSel, opt), solMed = M.solarYear(site, tauMed, opt), solMax = M.solarYear(site, tauMax, opt), solMin = M.solarYear(site, tauMin, opt);
    // per-year annual energy and deepest 10-sol dip
    var years = DATA.dustYears.map(function (y, yi) {
      var tb = M.tauBins(site, 'MY' + y), ts = M.tauAtSols(tb), so = M.solarYear(site, ts, opt);
      return { y: y, tauMax: maxOf(ts), annual: mean(so.plane), dip10: winMin(so.plane, 10) };
    });
    var medAnnual = mean(solMed.plane), medDip = winMin(solMed.plane, 10);
    years.forEach(function (r) { r.dAnnual = r.annual / medAnnual - 1; r.dDip = r.dip10 / medDip - 1; });
    var worstYear = years.slice().sort(function (a, b) { return a.annual - b.annual; })[0];
    var deepYear = years.slice().sort(function (a, b) { return a.dip10 - b.dip10; })[0];
    var thKey = [S.lat.toFixed(2), S.lon.toFixed(2)].join(',');
    var th = thermalCache[thKey] || (thermalCache = {}, thermalCache[thKey] = M.thermalYear(site, tauMed, {}));

    // electrical energy per sol (kWh)
    var fisKwh = S.fis * ISRU.kilopowerKwe * KWE_H;
    function elec(plane) { var o = new Float64Array(NS); for (var i = 0; i < NS; i++) o[i] = plane[i] / 1000 * S.area * eta * dustF + fisKwh; return o; }
    var eSel = elec(solSel.plane), eMed = elec(solMed.plane);
    // ice gating
    var L0 = site.ice.layers[0], L1 = site.ice.layers[1], L2 = site.ice.layers[2];
    var covered = site.ice.covered, anyMapped = L0 !== null || L1 !== null;
    var evidence = Math.max(L0 === null ? -9 : L0, L1 === null ? -9 : L1);
    var needsIce = WATER[S.ws].needsIce, blocked = needsIce && !S.ign && covered && anyMapped && evidence < 0.15;
    var waterKwh = needsIce ? S.ew : 0;
    var io = { shipT: S.ship, OF: S.of, plantKwhKg: S.ep, waterKwhKg: waterKwh, waterSource: needsIce ? 'ice' : 'none', startSol: Math.round(S.ls0 / 360 * NS), years: 4, enabled: !blocked };
    var runSel = M.isruRun(eSel, io), runMed = M.isruRun(eMed, io);
    var fills = blocked ? null : M.fillByStart(eSel, io);
    var res = { site: site, th: th, tauSel: tauSel, tauMed: tauMed, tauMax: tauMax, tauMin: tauMin, tauP90: tauP90, solSel: solSel, solMed: solMed, solMax: solMax, solMin: solMin,
      years: years, worstYear: worstYear, deepYear: deepYear, eSel: eSel, eMed: eMed, dustF: dustF, eta: eta, runSel: runSel, runMed: runMed, fills: fills, blocked: blocked,
      covered: covered, anyMapped: anyMapped, evidence: evidence, io: io, fisKwh: fisKwh, medAnnual: medAnnual, medDip: medDip };
    render(res);
    writeUrl();
    res.ms = performance.now() - t0;
    window.__baseResult = res;
  }

  /* ---------------- rendering ---------------- */
  function iceLabel(c) {
    if (c === null) return 'not mapped';
    if (c >= 0.5) return 'consistent with ice'; if (c >= 0.15) return 'weakly consistent'; if (c > -0.15) return 'inconclusive'; return 'inconsistent';
  }
  function iceCls(c) { return c === null ? '' : c >= 0.15 ? 'good' : c > -0.15 ? 'warn' : 'bad'; }
  function row(dt, dd, cls) { return '<dt>' + dt + '</dt><dd' + (cls ? ' class="' + cls + '"' : '') + '>' + dd + '</dd>'; }
  function card(title, color, body, note) { return '<article class="card"><h3><i style="--c:' + color + '"></i>' + title + '</h3><dl>' + body + '</dl>' + (note ? '<p class="note">' + note + '</p>' : '') + '</article>'; }

  function render(r) {
    var st = r.site, th = r.th, io = r.io, eta = r.eta, kwhKg = r.runSel.kwhPerKg;
    var Hh = mean(r.solSel.horiz) / 1000, planeKwh = mean(r.solSel.plane) / 1000;
    var arrKwhSol = mean(r.eSel) - r.fisKwh, arrKw = arrKwhSol / KWE_H;
    var minWin = winMin(r.eSel, 10) - r.fisKwh, medWin = winMin(r.eMed, 10) - r.fisKwh;
    var tauMedArr = Array.prototype.slice.call(r.tauMed), tmin = minOf(tauMedArr), tmax = maxOf(tauMedArr);
    var yrsOver1 = r.years.filter(function (y) { return y.tauMax > 1; }).length, yrsOver3 = r.years.filter(function (y) { return y.tauMax > 3; }).length;
    var pr = st.pressure, pLo = pr * 4.0 / 6.36, pHi = pr * 8.7 / 6.36;
    var Tmin = minOf(th.Tmin), Tmax = maxOf(th.Tmax), frostMax = maxOf(th.frost);
    var daysFill = r.runSel.fillSols === null ? null : r.runSel.fillSols * C.EARTH_DAY_PER_SOL;
    var tPerMonth = null;
    (function () { var s = io.startSol, sum = 0, days = 30.4375 / C.EARTH_DAY_PER_SOL; var ks = Math.floor(days); for (var k = 0; k < ks; k++) sum += r.eSel[(s + k) % NS]; sum += (days - ks) * r.eSel[(s + ks) % NS]; tPerMonth = io.enabled ? sum / kwhKg / 1000 : 0; })();
    var yearT = mean(r.eSel) * NS / kwhKg / 1000;
    var ch4 = S.ship / (1 + S.of), waterT = ch4 * ISRU.waterPerCH4, co2T = ch4 * ISRU.co2PerCH4;
    // array area to fill the ship within one synodic period (26 months), same start
    var syn = C.SYNODIC_D / C.EARTH_DAY_PER_SOL, needArea = null;
    (function () { var s = io.startSol, sum = 0, n = Math.floor(syn); for (var k = 0; k < n; k++) sum += (r.solSel.plane[(s + k) % NS] / 1000) * eta * r.dustF; var perM2 = sum;
      var e = S.ship * 1000 * kwhKg - r.fisKwh * syn; if (e <= 0) needArea = 0; else needArea = e / perM2; })();
    var worst = r.worstYear, deep = r.deepYear;
    var bestStart = null, worstStart = null;
    if (r.fills) { var f = Array.prototype.slice.call(r.fills); bestStart = minOf(f); worstStart = maxOf(f); }

    // site card
    var elevTxt = fmt(st.elev) + ' m';
    var siteCard = card('Site', '#fff',
      row('Latitude, longitude', latStr(st.lat) + ', ' + lonStr(st.lon)) + row('Elevation (MOLA, 0.5\u00b0 mean)', elevTxt) +
      row('Mean surface pressure', fmt(pr) + ' Pa') + row('Seasonal pressure range', fmt(pLo) + '\u2013' + fmt(pHi) + ' Pa') +
      row('Surface albedo (TES)', fmt(st.albedo, 2)) + row('Thermal inertia (TES, night)', fmt(st.ti) + ' tiu' + (st.tiMissing ? ' (assumed)' : '')),
      'Pressure = 610 Pa \u00d7 exp(\u2212elevation / 11 km); the seasonal range scales NASA\u2019s 4.0\u20138.7 mb at mean radius.');
    // solar card
    var solarCard = card('Solar power', 'var(--sun)',
      '<dd class="big">' + fmt(arrKw / 1000, 2) + '<small>MW average from ' + fmt(S.area) + ' m\u00b2</small></dd>' +
      row('Sunlight on flat ground', fmt(Hh, 2) + ' kWh/m\u00b2/sol') + row('On the array plane', fmt(planeKwh, 2) + ' kWh/m\u00b2/sol') +
      row('Electricity per m\u00b2 of array', fmt(planeKwh * eta * r.dustF * 1000) + ' Wh/sol') + row('Array energy per sol', fmt(arrKwhSol / 1000, 1) + ' MWh') +
      row('Dust derate on array', fmt((1 - r.dustF) * 100, 0) + '%') +
      row('Worst 10-sol stretch', fmt(minWin / KWE_H / 1000, 2) + ' MW', minWin < 0.6 * arrKwhSol ? 'warn' : ''),
      'Scenario: ' + esc(scenLabel(S.scen)) + '. Appelbaum & Flood (1990) surface flux with measured dust opacity; the array makes no power at night and the plant is assumed to have ideal storage.');
    // dust card
    var dustCard = card('Dust storms and power dips', 'var(--mars)',
      row('Typical dust opacity range', fmt(tmin, 2) + '\u2013' + fmt(tmax, 2)) +
      row('Years (of 13) above \u03c4 1', yrsOver1 + ' of 13', yrsOver1 > 6 ? 'warn' : '') + row('Years (of 13) above \u03c4 3', yrsOver3 + ' of 13', yrsOver3 > 1 ? 'bad' : yrsOver3 ? 'warn' : '') +
      row('Peak \u03c4 ever seen here', fmt(maxOf(Array.prototype.slice.call(r.tauMax)), 1) + (maxOf(Array.prototype.slice.call(r.tauMax)) > C.TAU_CLAMP ? ' (model capped at 6)' : '')) +
      row('Worst year for energy', 'MY' + worst.y + ' (' + fmt(worst.dAnnual * 100, 0) + '%)', worst.dAnnual < -0.1 ? 'warn' : '') +
      row('Deepest 10-sol dip', 'MY' + deep.y + ' (' + fmt(deep.dDip * 100, 0) + '%)', deep.dDip < -0.3 ? 'bad' : 'warn'),
      '\u03c4 is visible dust optical depth (IR value \u00d7 2.6, scaled by pressure). Percentages are against the typical year. Opacity above 6 is beyond the flux tables, so storm dips are lower bounds.');
    // temperature card
    var frostTxt = frostMax > 0.5 ? fmt(frostMax, 0) + ' kg/m\u00b2 peak CO\u2082 frost' : 'no CO\u2082 frost';
    var tempCard = card('Temperature (ground)', '#ff8e6e',
      row('Annual low', fmt(Tmin) + ' K (' + fmt(Tmin - 273.15) + ' \u00b0C)') + row('Annual high', fmt(Tmax) + ' K (' + fmt(Tmax - 273.15) + ' \u00b0C)') +
      row('Biggest daily swing', fmt(maxOf(Array.prototype.map.call(th.Tmax, function (v, i) { return v - th.Tmin[i]; }))) + ' K') +
      row('CO\u2082 frost point here', fmt(th.Tfrost) + ' K') + row('Seasonal frost', frostTxt, frostMax > 0.5 ? 'warn' : ''),
      'Bare-surface thermal model (no atmospheric greenhouse), so nights run roughly 15 K colder and days about 10\u201320 K cooler than rover measurements; see validation. Air temperature at 1.5 m is less extreme.');
    // ice card
    var iceBody;
    if (r.covered) {
      iceBody = row('Ice 0\u20131 m', (st.ice.layers[0] === null ? 'not mapped' : fmt(st.ice.layers[0], 2)) + ' <span class="badge-s ' + iceCls(st.ice.layers[0]) + '">' + iceLabel(st.ice.layers[0]) + '</span>') +
        row('Ice 1\u20135 m', (st.ice.layers[1] === null ? 'not mapped' : fmt(st.ice.layers[1], 2)) + ' <span class="badge-s ' + iceCls(st.ice.layers[1]) + '">' + iceLabel(st.ice.layers[1]) + '</span>') +
        row('Ice below 5 m', (st.ice.layers[2] === null ? 'not mapped' : fmt(st.ice.layers[2], 2)) + ' <span class="badge-s ' + iceCls(st.ice.layers[2]) + '">' + iceLabel(st.ice.layers[2]) + '</span>');
    } else {
      iceBody = row('SWIM coverage', 'none poleward of 60\u00b0', 'warn') + row('Known ice', 'Yes, shallow', 'good');
    }
    var iceNote = r.covered ? 'NASA SWIM combined ice consistency (SWIM4MIM, 2025), \u22121 to +1: \u22121 means the data rule ice out, +1 means every dataset is consistent with ice, 0 is inconclusive. It is consistency, not a probability or a depth. Labels are this page\u2019s own bins. This page blocks local water mining where both shallow layers are below 0.15 (its own cut-off; use the what-if box to override).'
      : 'SWIM maps stop at 60\u00b0. Poleward of that, ice was excavated at 68\u00b0N by Phoenix at a depth of a few cm and orbital neutron data show it is widespread (Smith et al. 2009; Boynton et al. 2002). This page does not gate production there.';
    var iceCard = card('Ice access (NASA SWIM)', 'var(--ice)', iceBody, iceNote);
    // propellant card
    var fillTxt = r.blocked ? 'No ice evidence' : daysFill === null ? 'Not within 4 years' : fmt(daysFill) + ' days';
    var propBody = '<dd class="big' + (r.blocked ? ' bad' : '') + '">' + fillTxt + '<small>' + (r.blocked ? 'water source blocked' : 'to fill one ' + fmt(S.ship) + ' t ship') + '</small></dd>' +
      row('Propellant per Earth month', fmt(tPerMonth, 0) + ' t') + row('Propellant per Mars year', fmt(r.blocked ? 0 : yearT) + ' t') +
      row('Energy per kg (plant + water)', fmt(kwhKg, 1) + ' kWh') +
      row('Best / worst start season', r.fills ? fmt(bestStart * C.EARTH_DAY_PER_SOL) + ' / ' + fmt(worstStart * C.EARTH_DAY_PER_SOL) + ' d' : 'n/a') +
      row('Array to fill in 26 months', needArea === null ? 'n/a' : fmt(needArea / 1e4, 1) + ' ha') +
      row('Per ship: methane, oxygen', fmt(ch4) + ' t, ' + fmt(S.ship - ch4) + ' t') + row('Per ship: water, CO\u2082 drawn', fmt(waterT) + ' t, ' + fmt(co2T) + ' t');
    var propNote = 'CO\u2082 + 4H\u2082 \u2192 CH\u2084 + 2H\u2082O, water electrolysed, Sabatier water recycled, so net water is 2.25 kg per kg of methane. Energy figures come from NASA\u2019s 2023 kiloton-class ISRU study. Cold, altitude and plant mass are not modelled. ' + (S.fis ? 'Fission adds ' + fmt(r.fisKwh / KWE_H) + ' kW day and night.' : '');
    var propCard = card('Propellant (methane + oxygen)', 'var(--ok)', propBody, propNote);
    $('cards').innerHTML = siteCard + solarCard + dustCard + tempCard + iceCard + propCard;

    renderCharts(r, { arrKw: arrKw });
    $('narr').innerHTML = narrate(r, { arrKw: arrKw, Hh: Hh, daysFill: daysFill, tPerMonth: tPerMonth, needArea: needArea, Tmin: Tmin, Tmax: Tmax, frostMax: frostMax, yrsOver3: yrsOver3, yearT: yearT, ch4: ch4 });
    $('site-hint').textContent = st.elev + ' m elevation. ' + (r.covered ? 'Inside SWIM ice-map coverage.' : 'Outside SWIM coverage (poleward of 60\u00b0).') +
      (st.ti && st.tiMissing ? ' Thermal inertia missing here; typical value assumed.' : '');
    $('map-note').textContent = latStr(st.lat) + ', ' + lonStr(st.lon);
  }
  function scenLabel(k) {
    return k === 'median' ? 'typical year (median of 13 Mars years)' : k === 'p90' ? 'dusty (90th percentile)' : k === 'max' ? 'worst case (highest opacity ever seen at each season)' : k === 'min' ? 'clearest' : 'replay of Mars Year ' + k.replace('MY', '');
  }

  /* ---------------- narrator (template) ---------------- */
  function narrate(r, k) {
    var st = r.site, io = r.io, p = [];
    var name = (PRESETS.filter(function (x) { return Math.abs(x.lat - st.lat) < 0.02 && Math.abs(x.lon - st.lon) < 0.02; })[0] || {}).name;
    var where = (name ? name + ' (' : '') + latStr(st.lat) + ', ' + lonStr(st.lon) + (name ? ')' : '');
    var sun = k.Hh >= 3.3 ? 'plenty of sunlight for Mars' : k.Hh >= 2.5 ? 'moderate sunlight' : 'weak sunlight';
    p.push('<p><b>' + esc(where) + '</b> sits ' + fmt(st.elev) + ' m ' + (st.elev < 0 ? 'below' : 'above') + ' the Mars datum, where the air pressure averages ' + fmt(st.pressure) + ' Pa (about ' + fmt(st.pressure / 101325 * 100, 1) + '% of Earth sea level). It gets ' + sun + ': ' + fmt(k.Hh, 1) + ' kWh per square metre per sol on flat ground. Your ' + fmt(S.area) + ' m\u00b2 array would average ' + fmt(k.arrKw / 1000, 2) + ' MW over the year (' + esc(scenLabel(S.scen)) + ').</p>');
    var lo = r.worstYear, dd = r.deepYear;
    p.push('<p>Dust is the main risk to power. Across the 13 Mars years on record, the worst year here (MY' + lo.y + ') delivered ' + fmt(Math.abs(lo.dAnnual) * 100, 0) + '% ' + (lo.dAnnual < 0 ? 'less' : 'more') + ' energy than a typical year, and its deepest 10-sol stretch dropped ' + fmt(Math.abs(dd.dDip) * 100, 0) + '% below a typical year\u2019s. ' + (k.yrsOver3 ? 'In ' + k.yrsOver3 + ' of the 13 years dust opacity rose above 3 here.' : 'In none of the 13 years did dust opacity reach 3 here, though storms elsewhere did.') + '</p>');
    p.push('<p>The ground ranges from about ' + fmt(k.Tmin - 273.15) + ' to ' + fmt(k.Tmax - 273.15) + ' \u00b0C' + (k.frostMax > 0.5 ? ', and carbon-dioxide frost forms in winter (up to ' + fmt(k.frostMax) + ' kg per m\u00b2)' : '') + '. This is a bare-surface estimate, a little colder than real rover measurements.</p>');
    var l0 = st.ice.layers[0], l1 = st.ice.layers[1];
    if (!r.covered) p.push('<p>Poleward of 60\u00b0 the SWIM maps stop, but orbital neutron data and the Phoenix lander show water ice within centimetres to metres of the surface at high latitude.</p>');
    else if (r.blocked) p.push('<p><b>Ice is the problem.</b> NASA\u2019s SWIM maps show the data here are ' + iceLabel(Math.max(l0 === null ? -1 : l0, l1 === null ? -1 : l1)) + ' with shallow ice (consistency ' + fmt(l0, 2) + ' at 0\u20131 m and ' + fmt(l1, 2) + ' at 1\u20135 m), so this page makes no propellant from local water. Move poleward, or tick the what-if box to see how much power would buy.</p>');
    else p.push('<p>NASA\u2019s SWIM maps rate shallow ice here as ' + iceLabel(Math.max(l0 === null ? -1 : l0, l1 === null ? -1 : l1)) + ' (consistency ' + fmt(l0, 2) + ' at 0\u20131 m, ' + fmt(l1, 2) + ' at 1\u20135 m), so mining water is plausible.</p>');
    if (r.blocked) p.push('<p>Without water there is no methane, so a ' + fmt(S.ship) + ' t ship cannot be fuelled from this spot.</p>');
    else if (k.daysFill === null) p.push('<p>At this power the plant would not fill a ' + fmt(S.ship) + ' t ship within four Mars years; it needs about ' + fmt(k.needArea / 1e4, 1) + ' ha of array to do it in one 26-month window.</p>');
    else p.push('<p>Making methane and oxygen from that ice and the carbon dioxide in the air (' + fmt(r.runSel.kwhPerKg, 1) + ' kWh per kg all-in), the base would produce about ' + fmt(k.tPerMonth) + ' t of propellant per Earth month and fill one ' + fmt(S.ship) + ' t ship in about <b>' + fmt(k.daysFill) + ' days</b> starting at Ls ' + fmt(S.ls0) + '. To fill it within one 26-month Earth\u2013Mars window you would need about ' + fmt(k.needArea / 1e4, 1) + ' ha of array' + (S.fis ? ', less with the fission units you added' : '') + '.</p>');
    return p.join('');
  }

  /* ---------------- charts ---------------- */
  var NSVG = 'http://www.w3.org/2000/svg';
  function lineChart(o) {
    var W = 640, H = 270, m = { l: 54, r: 14, t: 12, b: 38 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
    var xs = function (x) { return m.l + (x - o.x0) / (o.x1 - o.x0) * iw; }, ys = function (y) { return m.t + ih - (y - o.y0) / (o.y1 - o.y0) * ih; };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.aria) + '">';
    var yt = niceTicks(o.y0, o.y1, 5), xt = o.xticks;
    yt.forEach(function (v) { s += '<line class="grid" x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + ys(v).toFixed(1) + '" y2="' + ys(v).toFixed(1) + '"/><text x="' + (m.l - 6) + '" y="' + (ys(v) + 4).toFixed(1) + '" text-anchor="end">' + fmtTick(v) + '</text>'; });
    xt.forEach(function (v) { s += '<line class="grid" y1="' + m.t + '" y2="' + (H - m.b) + '" x1="' + xs(v.v).toFixed(1) + '" x2="' + xs(v.v).toFixed(1) + '"/><text x="' + xs(v.v).toFixed(1) + '" y="' + (H - m.b + 15) + '" text-anchor="middle">' + v.t + '</text>'; });
    s += '<line class="axis" x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + (H - m.b) + '" y2="' + (H - m.b) + '"/><line class="axis" x1="' + m.l + '" x2="' + m.l + '" y1="' + m.t + '" y2="' + (H - m.b) + '"/>';
    s += '<text x="' + (m.l + iw / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' + esc(o.xlabel) + '</text>';
    s += '<text transform="translate(12 ' + (m.t + ih / 2) + ') rotate(-90)" text-anchor="middle">' + esc(o.ylabel) + '</text>';
    (o.bands || []).forEach(function (b) {
      var d = ''; b.x.forEach(function (x, i) { d += (i ? 'L' : 'M') + xs(x).toFixed(1) + ' ' + ys(b.hi[i]).toFixed(1); });
      for (var i = b.x.length - 1; i >= 0; i--) d += 'L' + xs(b.x[i]).toFixed(1) + ' ' + ys(b.lo[i]).toFixed(1);
      s += '<path d="' + d + 'Z" fill="' + b.color + '" fill-opacity="' + (b.op || .2) + '" stroke="none"/>';
    });
    (o.hlines || []).forEach(function (h) { s += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + ys(h.y).toFixed(1) + '" y2="' + ys(h.y).toFixed(1) + '" stroke="' + h.color + '" stroke-dasharray="5 4"/><text x="' + (W - m.r - 4) + '" y="' + (ys(h.y) - 5).toFixed(1) + '" text-anchor="end" style="fill:' + h.color + '">' + esc(h.label) + '</text>'; });
    (o.series || []).forEach(function (se) {
      var d = ''; se.x.forEach(function (x, i) { d += (i ? 'L' : 'M') + xs(x).toFixed(1) + ' ' + ys(Math.max(o.y0, Math.min(o.y1, se.y[i]))).toFixed(1); });
      s += '<path d="' + d + '" fill="none" stroke="' + se.color + '" stroke-width="' + (se.w || 2) + '"' + (se.dash ? ' stroke-dasharray="' + se.dash + '"' : '') + ' stroke-linejoin="round"/>';
    });
    (o.marks || []).forEach(function (mk) { s += '<circle cx="' + xs(mk.x).toFixed(1) + '" cy="' + ys(mk.y).toFixed(1) + '" r="4.5" fill="' + mk.color + '" stroke="#000"/><text x="' + (xs(mk.x) + (mk.dx || 8)).toFixed(1) + '" y="' + (ys(mk.y) - 8).toFixed(1) + '" text-anchor="' + (mk.anchor || 'start') + '" style="fill:#fff">' + esc(mk.t) + '</text>'; });
    return s + '</svg>';
  }
  function niceTicks(a, b, n) {
    var span = b - a, step = Math.pow(10, Math.floor(Math.log10(span / n))), err = span / n / step;
    step *= err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1;
    var out = [], v = Math.ceil(a / step - 1e-9) * step; for (; v <= b + 1e-9; v += step) out.push(+v.toFixed(6)); return out;
  }
  function fmtTick(v) { return Math.abs(v) >= 1000 ? fmt(v) : String(+v.toFixed(2)); }
  function legend(items) { return '<div class="legend">' + items.map(function (i) { return '<span><i style="background:' + i[0] + '"></i>' + i[1] + '</span>'; }).join('') + '</div>'; }
  function lsTicks() { return [{ v: 0, t: '0' }, { v: 90, t: '90' }, { v: 180, t: '180' }, { v: 270, t: '270' }, { v: 360, t: '360' }]; }
  function sortedLs(ls, arrs) {          // reorder per-sol arrays by Ls so lines run left to right
    var idx = Array.prototype.map.call(ls, function (_, i) { return i; }).sort(function (a, b) { return ls[a] - ls[b]; });
    return { x: idx.map(function (i) { return ls[i]; }), pick: function (a) { return idx.map(function (i) { return a[i]; }); } };
  }
  function renderCharts(r, k) {
    var o = M.buildOrbit(), so = sortedLs(o.ls), kw = function (plane) { return Array.prototype.map.call(plane, function (v) { return v / 1000 * S.area * r.eta * r.dustF / KWE_H; }); };
    var x = so.x, selKw = so.pick(kw(r.solSel.plane)), medKw = so.pick(kw(r.solMed.plane)), maxKw = so.pick(kw(r.solMax.plane)), minKw = so.pick(kw(r.solMin.plane));
    var fisKw = r.fisKwh / KWE_H;
    var addF = function (a) { return a.map(function (v) { return v + fisKw; }); };
    var pTop = Math.max(maxOf(addF(minKw)), maxOf(addF(selKw)), maxOf(addF(medKw))) * 1.08 || 1;
    var power = lineChart({ x0: 0, x1: 360, y0: 0, y1: pTop, xticks: lsTicks(), xlabel: 'Season (Ls, degrees)', ylabel: 'Average power over the sol (kW)',
      aria: 'Power from the array through the Mars year. Selected scenario average ' + fmt(k.arrKw) + ' kilowatts.',
      bands: [{ x: x, lo: addF(maxKw), hi: addF(minKw), color: '#ffd36b', op: .16 }],
      series: (S.scen !== 'median' ? [{ x: x, y: addF(medKw), color: '#8d8d8d', w: 1.4, dash: '4 3' }] : []).concat([{ x: x, y: addF(selKw), color: '#ffd36b', w: 2.4 }]).concat(fisKw ? [{ x: x, y: x.map(function () { return fisKw; }), color: '#5be3a0', w: 1.4, dash: '2 3' }] : []) });
    $('charts').innerHTML = chartBox('Power through the Mars year', 'Array output averaged over each sol. The shaded band spans the clearest to the dustiest conditions ever recorded at each season.', power,
      legend([['#ffd36b', esc(scenLabel(S.scen))]].concat(S.scen !== 'median' ? [['#8d8d8d', 'typical year']] : [], [['rgba(255,211,107,.35)', 'range, clearest to worst']], fisKw ? [['#5be3a0', 'fission']] : [])));
    // dust chart
    var scale = C.IR_TO_VIS * r.site.pressure / C.P_REF;
    var tmin = [], tmed = [], tp90 = [], tmax = [], lsb = [];
    for (var b = 0; b < 72; b++) { lsb.push(b * 5 + 2.5); }
    var bm = M.tauBins(r.site, 'min'), bd = M.tauBins(r.site, 'median'), b9 = M.tauBins(r.site, 'p90'), bx = M.tauBins(r.site, 'max'), bs = M.tauBins(r.site, S.scen);
    var tTop = Math.min(10, Math.max(1.2, maxOf(Array.prototype.slice.call(bx)) * 1.1));
    var dust = lineChart({ x0: 0, x1: 360, y0: 0, y1: tTop, xticks: lsTicks(), xlabel: 'Season (Ls, degrees)', ylabel: 'Dust optical depth (visible)',
      aria: 'Dust optical depth through the Mars year at this site: typical, 90th percentile and worst on record.',
      bands: [{ x: lsb, lo: Array.prototype.slice.call(bm), hi: Array.prototype.slice.call(bx), color: '#ff6a3d', op: .16 }],
      hlines: [{ y: C.TAU_CLAMP, label: 'flux tables end at 6', color: '#ff6b6b' }].filter(function (h) { return h.y < tTop; }),
      series: [{ x: lsb, y: Array.prototype.slice.call(bd), color: '#fff', w: 1.8 }, { x: lsb, y: Array.prototype.slice.call(b9), color: '#ffb347', w: 1.4, dash: '5 3' }].concat(S.scen !== 'median' ? [{ x: lsb, y: Array.prototype.slice.call(bs), color: '#ff6a3d', w: 2.2 }] : []) });
    $('charts').innerHTML += chartBox('Dust-storm season', 'Measured column dust opacity (Montabone et al., Mars Years 24\u201336), scaled to this site\u2019s pressure. Storm season peaks in southern spring and summer (Ls 180\u2013360).', dust,
      legend([['#fff', 'typical'], ['#ffb347', '90th percentile'], ['rgba(255,106,61,.4)', 'range seen in 13 years']].concat(S.scen !== 'median' ? [['#ff6a3d', 'selected scenario']] : [])));
    // temperature
    var tmx = so.pick(r.th.Tmax), tmn = so.pick(r.th.Tmin), tLo = Math.floor(Math.min(minOf(tmn), r.th.Tfrost) / 10) * 10 - 10, tHi = Math.ceil(maxOf(tmx) / 10) * 10 + 10;
    var temp = lineChart({ x0: 0, x1: 360, y0: tLo, y1: tHi, xticks: lsTicks(), xlabel: 'Season (Ls, degrees)', ylabel: 'Ground temperature (K)',
      aria: 'Daily minimum and maximum ground temperature through the Mars year.',
      bands: [{ x: x, lo: tmn, hi: tmx, color: '#ff8e6e', op: .18 }], hlines: [{ y: r.th.Tfrost, label: 'CO\u2082 frost point', color: '#62d4ee' }],
      series: [{ x: x, y: tmx, color: '#ff8e6e', w: 2 }, { x: x, y: tmn, color: '#62a8ff', w: 2 }] });
    $('charts').innerHTML += chartBox('Ground temperature', 'Daily high and low from a 1-D thermal model driven by this site\u2019s albedo and thermal inertia. Reads cold compared with rovers (see validation).', temp,
      legend([['#ff8e6e', 'daily high'], ['#62a8ff', 'daily low'], ['#62d4ee', 'CO\u2082 frost point']]));
    // propellant accumulation
    var run = r.runSel, runM = r.runMed, target = S.ship;
    var maxD = Math.min(4 * 669 * C.EARTH_DAY_PER_SOL, Math.max(120, (run.fillSols === null ? 1.3 * 669 : run.fillSols * 1.35) * C.EARTH_DAY_PER_SOL));
    var step = Math.max(1, Math.floor(maxD / C.EARTH_DAY_PER_SOL / 160)), px = [], py = [], pm = [];
    for (var s = 0; s * C.EARTH_DAY_PER_SOL <= maxD && s < run.cumKg.length; s += step) { px.push(s * C.EARTH_DAY_PER_SOL); py.push(run.cumKg[s] / 1000); pm.push(runM.cumKg[s] / 1000); }
    var yTop = Math.max(target * 1.15, 10), xt = niceTicks(0, maxD, 6).map(function (v) { return { v: v, t: fmt(v) }; });
    var marks = run.fillSols !== null && !r.blocked ? [{ x: run.fillSols * C.EARTH_DAY_PER_SOL, y: target, color: '#5be3a0', t: fmt(run.fillSols * C.EARTH_DAY_PER_SOL) + ' days', anchor: run.fillSols * C.EARTH_DAY_PER_SOL > maxD * .7 ? 'end' : 'start', dx: run.fillSols * C.EARTH_DAY_PER_SOL > maxD * .7 ? -8 : 8 }] : [];
    var prop = lineChart({ x0: 0, x1: maxD, y0: 0, y1: yTop, xticks: xt, xlabel: 'Earth days since production starts (Ls ' + S.ls0 + ')', ylabel: 'Propellant made (tonnes)',
      aria: 'Cumulative propellant produced against Earth days, with the ship capacity marked.', hlines: [{ y: target, label: 'one ship, ' + fmt(target) + ' t', color: '#ffb347' }],
      series: (S.scen !== 'median' ? [{ x: px, y: pm, color: '#8d8d8d', w: 1.3, dash: '4 3' }] : []).concat([{ x: px, y: py, color: '#5be3a0', w: 2.4 }]), marks: marks });
    $('charts').innerHTML += chartBox('Propellant accumulation', r.blocked ? 'No local water, so nothing accumulates. Tick the what-if box to see it with ice.' : 'Cumulative methane + oxygen, assuming the energy is stored so the plant runs steadily.', prop,
      legend([['#5be3a0', esc(scenLabel(S.scen))]].concat(S.scen !== 'median' ? [['#8d8d8d', 'typical year']] : [], [['#ffb347', 'ship capacity']])));
    // fill vs start
    if (r.fills) {
      var fx = x, fy = so.pick(Array.prototype.map.call(r.fills, function (v) { return v * C.EARTH_DAY_PER_SOL; }));
      var fTop = Math.max(10, maxOf(fy) * 1.15);
      var fill = lineChart({ x0: 0, x1: 360, y0: 0, y1: fTop, xticks: lsTicks(), xlabel: 'Season when production starts (Ls, degrees)', ylabel: 'Days to fill one ship',
        aria: 'Days to fill one ship against the season in which production starts.', series: [{ x: fx, y: fy, color: '#5be3a0', w: 2.2 }],
        marks: [{ x: S.ls0, y: (r.runSel.fillSols || 0) * C.EARTH_DAY_PER_SOL, color: '#fff', t: 'your start', anchor: S.ls0 > 270 ? 'end' : 'start', dx: S.ls0 > 270 ? -8 : 8 }] });
      $('charts').innerHTML += chartBox('Best season to start', 'The same plant and array, started at each season of the year. Starting into the dark, dusty months is slower.', fill, '');
    }
  }
  function chartBox(t, sub, svg, leg) { return '<article class="chart"><h3>' + t + '</h3><p class="sub">' + sub + '</p>' + svg + leg + '</article>'; }

  /* ---------------- boot ---------------- */
  function boot() {
    S = readUrl();
    msg('Loading Mars data\u2026');
    loadAll().then(function (d) {
      DATA = d; msg('');
      buildInputs(); buildPresets(); syncInputs(); initMap();
      $('lat').addEventListener('change', function () { var v = parseFloat(this.value); if (v === v) setPoint(v, S.lon, true, true); });
      $('lon').addEventListener('change', function () { var v = parseFloat(this.value); if (v === v) setPoint(S.lat, v, true, true); });
      $('copy').addEventListener('click', function () {
        var b = this, u = location.href;
        (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(function () { b.textContent = 'Link copied'; }, function () { window.prompt('Copy this link', u); });
        setTimeout(function () { b.textContent = 'Copy link to this base'; }, 1800);
      });
      setPoint(S.lat, S.lon, false);
    }).catch(function (e) { msg('Could not load the Mars data: ' + e.message + '. Check your connection and try again.'); if (window.MDUI) MDUI.retry($('msg'), boot); });
  }
  boot();
})();
