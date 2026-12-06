/* Starship Landing Site Scout: scoring, heatmap, ranked cards, compare. No dependencies except Leaflet. */
(function () {
  'use strict';
  var D = '../data/plan/landing/';
  var TILES = {
    viking: 'https://trek.nasa.gov/tiles/Mars/EQ/Mars_Viking_MDIM21_ClrMosaic_global_232m/1.0.0/default/default028mm/{z}/{y}/{x}.jpg',
    mola: 'https://trek.nasa.gov/tiles/Mars/EQ/Mars_MGS_MOLA_ClrShade_merge_global_463m/1.0.0/default/default028mm/{z}/{y}/{x}.jpg'
  };
  var ATTR = 'Basemap: NASA/JPL/USGS <a href="https://trek.nasa.gov/mars/" rel="noopener">Viking MDIM 2.1 and MGS MOLA via NASA Trek</a>. <a href="https://leafletjs.com" rel="noopener">Leaflet</a>.';
  var GROUPS = {
    'starship-primary': { tag: 'Starship prime site', color: '#ffb000' },
    'starship-secondary': { tag: 'Starship secondary site', color: '#ffe3a0' },
    'human-ez': { tag: 'NASA 2015 human EZ proposal', color: '#62d4ee' },
    'reference': { tag: 'Past lander', color: '#b5b5b5' }
  };
  var LAYERS = ['elevation', 'slope', 'relief', 'ice', 'power'];
  var SUBS = ['elevation', 'slope', 'relief'];
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var clamp = function (x) { return x < 0 ? 0 : x > 1 ? 1 : x; };
  var fmt = function (v, d, u) { return v == null ? 'n/a' : (+v).toFixed(d) + (u || ''); };

  var sites = [], sources = {}, grok = {}, state = {}, cards = {}, markers = {}, selected = [];
  var order = [];

  /* ---------- weights and scoring ---------- */
  function W() {
    var w = { groups: {}, subs: {} };
    ['safety', 'ice', 'power', 'study'].forEach(function (k) { w.groups[k] = +$('w-' + k).value; });
    SUBS.forEach(function (k) { w.subs[k] = +$('s-' + k).value; });
    return w;
  }
  function safetyOf(sc, ws) {
    var n = 0, d = 0;
    SUBS.forEach(function (k) { if (sc[k] != null && ws[k] > 0) { n += ws[k] * sc[k]; d += ws[k]; } });
    return d > 0 ? n / d : null;
  }
  function scoreSite(s, w) {
    var g = { safety: safetyOf(s.scores, w.subs), ice: s.scores.ice, power: s.scores.power, study: s.scores.study };
    var n = 0, d = 0;
    Object.keys(g).forEach(function (k) { if (g[k] != null) { n += w.groups[k] * g[k]; d += w.groups[k]; } });
    return { g: g, total: d > 0 ? Math.round(n / d * 1000) / 10 : 0 };
  }
  function missing(s) {
    var m = [];
    SUBS.concat(['ice', 'power', 'study']).forEach(function (k) { if (s.scores[k] == null) m.push(k === 'ice' ? 'ice (outside SWIM coverage)' : k); });
    return m;
  }

  /* ---------- map ---------- */
  var map = null, base = {}, heat = null, heatCanvas, heatCtx, grid = {}, gridReady = false, heatPending = false;
  function initMap() {
    var msg = $('map-msg');
    if (!window.L) { msg.hidden = false; msg.textContent = 'The map library could not be loaded. The ranking below still works.'; return; }
    map = L.map('map', {
      crs: L.CRS.EPSG4326, zoomSnap: 0.25, zoomDelta: 0.5, maxZoom: 10, minZoom: 0, worldCopyJump: false,
      maxBounds: [[-90, -180], [90, 180]], maxBoundsViscosity: 1, zoomControl: false, attributionControl: false,
      zoomAnimation: !reduce, fadeAnimation: !reduce, markerZoomAnimation: !reduce
    });
    L.control.zoom({ position: 'topright' }).addTo(map);
    L.control.attribution({ prefix: false, position: 'bottomright' }).addTo(map).addAttribution(ATTR);
    var errs = 0;
    Object.keys(TILES).forEach(function (k) {
      base[k] = L.tileLayer(TILES[k], { noWrap: true, bounds: [[-90, -180], [90, 180]], maxNativeZoom: 7, maxZoom: 10, tileSize: 256, crossOrigin: false });
      base[k].on('tileerror', function () { if (++errs === 4) { msg.hidden = false; msg.textContent = 'Some map tiles could not load. Markers and the heatmap still work.'; } });
    });
    base.viking.addTo(map);
    [[60, 90], [-90, -60]].forEach(function (b) {
      L.rectangle([[b[0], -180], [b[1], 180]], { interactive: false, stroke: true, weight: 1, color: '#fff', opacity: .35, dashArray: '4 6', fillColor: '#000', fillOpacity: .45 }).addTo(map);
    });
    fit(null, false);
    $('map').addEventListener('keydown', function () {});
  }
  function pad() { var wide = window.innerWidth > 720; return { tl: [wide ? 330 : 20, 20], br: [20, 20] }; }
  function fit(prefix, anim) {
    var pts = sites.filter(function (s) { return prefix && s.id.indexOf(prefix + '-') === 0; }).map(function (s) { return [s.lat, s.lon]; });
    var p = pad();
    if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(.35), { paddingTopLeft: p.tl, paddingBottomRight: p.br, maxZoom: 7, animate: anim && !reduce });
    else map.fitBounds([[-62, -180], [62, 180]], { paddingTopLeft: [0, 0], paddingBottomRight: [0, 0], animate: false });
  }
  function fly(s) {
    if (!map) return;
    var z = Math.max(map.getZoom(), 5);
    if (reduce) map.setView([s.lat, s.lon], z, { animate: false }); else map.flyTo([s.lat, s.lon], z, { duration: 1.1 });
  }
  function makeMarker(s) {
    var c = GROUPS[s.group].color;
    var icon = L.divIcon({ className: 'sm-wrap', iconSize: [44, 44], iconAnchor: [22, 22], html: '<span class="sm g-' + s.group + '" style="--c:' + c + '"></span>' });
    var m = L.marker([s.lat, s.lon], { icon: icon, title: s.name, keyboard: true, riseOnHover: true, alt: s.name });
    m.on('click', function () { select(s.id, true); });
    return m;
  }
  function syncMarkers() {
    if (!map) return;
    var showRef = $('show-ref').checked;
    sites.forEach(function (s) {
      var m = markers[s.id]; if (!m) m = markers[s.id] = makeMarker(s);
      var on = s.group !== 'reference' || showRef;
      if (on && !map.hasLayer(m)) m.addTo(map); else if (!on && map.hasLayer(m)) map.removeLayer(m);
      var el = m.getElement && m.getElement();
      if (el) { var sp = el.firstChild; if (sp) sp.textContent = state[s.id] ? state[s.id].label : ''; }
    });
  }
  function select(id, fromMarker) {
    var s = sites.filter(function (x) { return x.id === id; })[0]; if (!s) return;
    Object.keys(cards).forEach(function (k) { cards[k].el.classList.toggle('hl', k === id); });
    Object.keys(markers).forEach(function (k) { var e = markers[k].getElement && markers[k].getElement(); if (e) e.classList.toggle('sel', k === id); });
    var box = $('map-sel'), st = state[id];
    box.hidden = false;
    box.innerHTML = '<strong>' + esc(s.name) + '</strong> &middot; ' + (st ? st.res.total.toFixed(1) : '') + ' <a href="#card-' + esc(id) + '">Jump to card</a> <button type="button" aria-label="Dismiss" class="x">&times;</button>';
    box.querySelector('.x').onclick = function () { box.hidden = true; };
    fly(s);
    if (!fromMarker) $('map').scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }

  /* ---------- heatmap ---------- */
  var STOPS = [[0, 0, 0, 0, 0], [.08, 40, 14, 6, 90], [.35, 150, 55, 10, 175], [.65, 255, 160, 30, 225], [1, 255, 252, 235, 250]];
  var LUT = new Uint32Array(256);
  function buildLut() {
    for (var i = 0; i < 256; i++) {
      var t = i / 255, a = STOPS[0], b = STOPS[STOPS.length - 1];
      for (var j = 1; j < STOPS.length; j++) if (t <= STOPS[j][0]) { a = STOPS[j - 1]; b = STOPS[j]; break; }
      var f = b[0] === a[0] ? 0 : (t - a[0]) / (b[0] - a[0]), c = [];
      for (var k = 1; k < 5; k++) c.push(Math.round(a[k] + (b[k] - a[k]) * f));
      LUT[i] = ((c[3] << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0;
    }
    $('legend-bar').style.background = 'linear-gradient(90deg,#1a1a1a,' + STOPS.map(function (s) { return 'rgba(' + s[1] + ',' + s[2] + ',' + s[3] + ',1) ' + Math.round(s[0] * 100) + '%'; }).join(',') + ')';
  }
  function loadGrid() {
    var meta = null, left = LAYERS.length;
    fetch(D + 'grid.json').then(function (r) { return r.json(); }).then(function (m) {
      meta = m;
      LAYERS.forEach(function (k) {
        var img = new Image();
        img.onload = function () {
          var c = document.createElement('canvas'); c.width = meta.cols; c.height = meta.rows;
          var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
          var d = x.getImageData(0, 0, meta.cols, meta.rows).data, a = new Float32Array(meta.cols * meta.rows);
          for (var i = 0; i < a.length; i++) { var L0 = d[i * 4], A = d[i * 4 + 3]; a[i] = (A === 0 || L0 === 0) ? NaN : (L0 - 1) / 254; }
          grid[k] = a;
          if (--left === 0) { gridReady = true; heatCanvas = document.createElement('canvas'); heatCanvas.width = meta.cols; heatCanvas.height = meta.rows; heatCtx = heatCanvas.getContext('2d'); scheduleHeat(); }
        };
        img.onerror = function () { if (--left === 0 && !gridReady) $('layer-note').textContent = 'Heatmap grids could not be loaded.'; };
        img.src = D + meta.layers[k].file;
      });
    }).catch(function () { $('layer-note').textContent = 'Heatmap grids could not be loaded.'; });
  }
  function scheduleHeat() { if (heatPending) return; heatPending = true; requestAnimationFrame(function () { heatPending = false; drawHeat(); }); }
  function drawHeat() {
    if (!map || !gridReady) return;
    var mode = $('layer').value;
    if (mode === 'off') { if (heat && map.hasLayer(heat)) map.removeLayer(heat); return; }
    var n = heatCanvas.width * heatCanvas.height, img = heatCtx.createImageData(heatCanvas.width, heatCanvas.height), px = new Uint32Array(img.data.buffer);
    var w = W(), e = grid.elevation, sl = grid.slope, re = grid.relief, ic = grid.ice, po = grid.power, one = mode !== 'combined' ? grid[mode] : null;
    var ws = w.subs, gs = w.groups;
    for (var i = 0; i < n; i++) {
      var v;
      if (one) v = one[i];
      else {
        var sn = 0, sd = 0, tn = 0, td = 0, t;
        if (ws.elevation > 0 && e[i] === e[i]) { sn += ws.elevation * e[i]; sd += ws.elevation; }
        if (ws.slope > 0 && sl[i] === sl[i]) { sn += ws.slope * sl[i]; sd += ws.slope; }
        if (ws.relief > 0 && re[i] === re[i]) { sn += ws.relief * re[i]; sd += ws.relief; }
        if (sd > 0) { tn += gs.safety * sn / sd; td += gs.safety; }
        if (ic[i] === ic[i]) { tn += gs.ice * ic[i]; td += gs.ice; }
        if (po[i] === po[i]) { tn += gs.power * po[i]; td += gs.power; }
        v = td > 0 ? tn / td : NaN;
      }
      px[i] = v === v ? LUT[Math.round(clamp(v) * 255)] : 0;
    }
    heatCtx.putImageData(img, 0, 0);
    var url = heatCanvas.toDataURL();
    if (!heat) heat = L.imageOverlay(url, [[-60, -180], [60, 180]], { opacity: .65, interactive: false, className: 'heat-img' });
    else heat.setUrl(url);
    if (!map.hasLayer(heat)) heat.addTo(map);
  }

  /* ---------- cards ---------- */
  function srcLinks(s) {
    return (s.src || []).map(function (k) { var o = sources[k]; return o ? '<a href="' + esc(o.url) + '" rel="noopener">' + esc(o.title.split('(')[0].trim() || k) + (/\(\d{4}\)/.test(o.title) ? ' ' + esc(o.title.match(/\((\d{4})\)/)[1]) : '') + '</a>' : esc(k); }).join('; ');
  }
  function bar(role, label) { return '<div class="bar"><span class="bl">' + label + '</span><span class="bt"><i data-bar="' + role + '"></i></span><span class="bv" data-bv="' + role + '"></span></div>'; }
  function buildCard(s) {
    var f = s.factors, li = document.createElement('li');
    li.className = 'card g-' + s.group; li.id = 'card-' + s.id;
    li.innerHTML =
      '<div class="c-top"><span class="rank" data-r></span><div class="c-name"><h3>' + esc(s.name) + '</h3><p class="c-reg">' + esc(s.region) + ' &middot; <span class="tag">' + GROUPS[s.group].tag + '</span></p></div>' +
      '<div class="c-total"><b data-total></b><small>/ 100</small></div></div>' +
      '<div class="bars">' + bar('safety', 'Safety') + bar('ice', 'Ice') + bar('power', 'Power') + bar('study', 'Study') + '</div>' +
      '<p class="miss" data-miss hidden></p>' +
      '<dl class="vals">' +
      '<div><dt>Elevation</dt><dd>' + fmt(f.elevation_m, 0, ' m') + (s.pub_elev_km != null ? ' <small>(published ' + s.pub_elev_km + ' km)</small>' : '') + '</dd></div>' +
      '<div><dt>Mean slope 10 km</dt><dd>' + fmt(f.slope_mean10_deg, 2, '&deg;') + '</dd></div>' +
      '<div><dt>Relief 10 km</dt><dd>' + fmt(f.relief10_m, 0, ' m') + '</dd></div>' +
      '<div><dt>Insolation</dt><dd>' + fmt(f.insolation_wm2, 1, ' W/m&sup2;') + '</dd></div>' +
      '<div class="wide"><dt>SWIM Ci point / max 10 km</dt><dd>0&ndash;1 m: ' + fmt(f.ice_0_1, 2) + ' / ' + fmt(f.ice_0_1_max10, 2) + ' &middot; 1&ndash;5 m: ' + fmt(f.ice_1_5, 2) + ' / ' + fmt(f.ice_1_5_max10, 2) + ' &middot; &gt;5 m: ' + fmt(f.ice_5, 2) + ' / ' + fmt(f.ice_5_max10, 2) + '</dd></div>' +
      '</dl>' +
      (s.flags && s.flags.length ? '<ul class="flags">' + s.flags.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
      '<p class="note">' + esc(s.published_notes || '') + '</p>' +
      '<p class="cite">Source: ' + srcLinks(s) + '</p>' +
      '<p class="coord">' + s.lat.toFixed(2) + '&deg;N, ' + s.lon_e.toFixed(2) + '&deg;E' + (s.approx_center ? ' (approximate centre of a proposed zone)' : '') + '</p>' +
      '<div class="grok"><h4>Grok assessment</h4><div data-grok></div></div>' +
      '<div class="c-act"><label class="cmp-l"><input type="checkbox" data-cmp> Compare</label><button type="button" data-show>Show on map</button></div>';
    li.querySelector('[data-cmp]').addEventListener('change', function (e) { toggleCompare(s.id, e.target); });
    li.querySelector('[data-show]').addEventListener('click', function () { select(s.id, false); });
    return li;
  }
  function renderGrok(s) {
    var box = cards[s.id].el.querySelector('[data-grok]'), g = grok[s.id];
    if (!g || !g.assessment) { box.innerHTML = '<p class="muted">Grok assessment pending &mdash; added by the next Grok Bot batch (see methodology)</p>'; return; }
    var h = '<p></p>';
    box.innerHTML = h; box.firstChild.textContent = g.assessment;
    if (g.boulders && typeof g.boulders === 'object') {
      var ul = document.createElement('ul'); ul.className = 'boul';
      Object.keys(g.boulders).forEach(function (k) { var li = document.createElement('li'); li.textContent = k.replace(/_/g, ' ') + ': ' + (typeof g.boulders[k] === 'object' ? JSON.stringify(g.boulders[k]) : g.boulders[k]); ul.appendChild(li); });
      box.appendChild(ul);
    }
    if (g.generated) { var sm = document.createElement('small'); sm.className = 'muted'; sm.textContent = 'Generated ' + g.generated; box.appendChild(sm); }
  }

  var announceT = 0, lastTop = '';
  function update() {
    var w = W(), showRef = $('show-ref').checked;
    sites.forEach(function (s) { state[s.id] = { res: scoreSite(s, w) }; });
    var main = sites.filter(function (s) { return s.group !== 'reference'; }).sort(function (a, b) { return state[b.id].res.total - state[a.id].res.total; });
    var refs = showRef ? sites.filter(function (s) { return s.group === 'reference'; }).sort(function (a, b) { return state[b.id].res.total - state[a.id].res.total; }) : [];
    main.forEach(function (s, i) { state[s.id].label = String(i + 1); });
    refs.forEach(function (s) { state[s.id].label = 'R'; });
    var next = main.concat(refs), ul = $('cards');
    var first = {};
    if (!reduce) next.forEach(function (s) { if (cards[s.id].el.parentNode) first[s.id] = cards[s.id].el.getBoundingClientRect().top; });
    var same = order.length === next.length && next.every(function (s, i) { return order[i] === s.id; });
    if (!same) { next.forEach(function (s) { ul.appendChild(cards[s.id].el); }); order = next.map(function (s) { return s.id; }); }
    sites.forEach(function (s) {
      var c = cards[s.id].el, st = state[s.id], isRef = s.group === 'reference';
      c.hidden = isRef && !showRef;
      c.classList.toggle('is-ref', isRef);
      c.querySelector('[data-r]').textContent = isRef ? 'REF' : '#' + st.label;
      c.querySelector('[data-total]').textContent = st.res.total.toFixed(1);
      ['safety', 'ice', 'power', 'study'].forEach(function (k) {
        var v = st.res.g[k];
        c.querySelector('[data-bar="' + k + '"]').style.width = v == null ? '0%' : Math.round(v * 100) + '%';
        c.querySelector('[data-bv="' + k + '"]').textContent = v == null ? 'n/a' : Math.round(v * 100);
      });
      var mi = missing(s), p = c.querySelector('[data-miss]');
      p.hidden = !mi.length; p.textContent = mi.length ? 'Missing factor skipped: ' + mi.join(', ') + '. Weights renormalised.' : '';
    });
    if (!reduce) next.forEach(function (s) {
      var el = cards[s.id].el; if (el.hidden || first[s.id] == null) return;
      var dy = first[s.id] - el.getBoundingClientRect().top;
      if (Math.abs(dy) > 2 && el.animate) el.animate([{ transform: 'translateY(' + dy + 'px)' }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.7,.2,1)' });
    });
    $('rank-sum').textContent = main.length + ' candidate sites' + (refs.length ? ' + ' + refs.length + ' past landers (not ranked)' : '') + '. Top: ' + main[0].name + ' (' + state[main[0].id].res.total.toFixed(1) + ').';
    syncMarkers(); scheduleHeat();
    if (!$('cmp').hidden) renderCompare();
    clearTimeout(announceT);
    announceT = setTimeout(function () { var t = main[0].name + ', ' + state[main[0].id].res.total.toFixed(1); if (t !== lastTop) { lastTop = t; $('live').textContent = 'Top site: ' + t; } }, 700);
  }

  /* ---------- compare ---------- */
  var CC = ['#ffb000', '#62d4ee', '#ffffff', '#ff7a7a'];
  function toggleCompare(id, box) {
    var i = selected.indexOf(id);
    if (box.checked) { if (selected.length >= 4) { box.checked = false; $('live').textContent = 'You can compare up to four sites.'; return; } if (i < 0) selected.push(id); }
    else if (i >= 0) selected.splice(i, 1);
    syncCmpBar();
  }
  function syncCmpBar() {
    var n = selected.length;
    $('cmp-bar').hidden = n < 2; $('cmp-n').textContent = n; $('cmp-count').textContent = n + ' selected (max 4)';
    if (n < 2 && !$('cmp').hidden) closeCmp();
    if (!$('cmp').hidden) renderCompare();
  }
  function radar(list) {
    var ks = ['elevation', 'slope', 'relief', 'study', 'ice', 'power'], R = 90, cx = 130, cy = 120, svg = '<svg viewBox="0 0 260 245" class="radar" role="img" aria-label="Radar chart of the six sub-scores for the selected sites">';
    [.25, .5, .75, 1].forEach(function (r) { svg += '<polygon points="' + ks.map(function (_, i) { var a = i / 6 * 6.2832 - 1.5708; return (cx + Math.cos(a) * R * r).toFixed(1) + ',' + (cy + Math.sin(a) * R * r).toFixed(1); }).join(' ') + '" fill="none" stroke="rgba(255,255,255,.2)"/>'; });
    ks.forEach(function (k, i) { var a = i / 6 * 6.2832 - 1.5708; svg += '<line x1="' + cx + '" y1="' + cy + '" x2="' + (cx + Math.cos(a) * R).toFixed(1) + '" y2="' + (cy + Math.sin(a) * R).toFixed(1) + '" stroke="rgba(255,255,255,.2)"/><text x="' + (cx + Math.cos(a) * (R + 16)).toFixed(1) + '" y="' + (cy + Math.sin(a) * (R + 14) + 3).toFixed(1) + '" text-anchor="middle" font-size="9" fill="#a3a3a3">' + k + '</text>'; });
    list.forEach(function (s, j) {
      svg += '<polygon points="' + ks.map(function (k, i) { var a = i / 6 * 6.2832 - 1.5708, v = s.scores[k] || 0; return (cx + Math.cos(a) * R * v).toFixed(1) + ',' + (cy + Math.sin(a) * R * v).toFixed(1); }).join(' ') + '" fill="' + CC[j] + '" fill-opacity=".12" stroke="' + CC[j] + '" stroke-width="1.5"' + (j === 3 ? ' stroke-dasharray="4 3"' : '') + '/>';
    });
    return svg + '</svg>';
  }
  function renderCompare() {
    var list = selected.map(function (id) { return sites.filter(function (s) { return s.id === id; })[0]; }).filter(Boolean);
    var rows = [
      ['Total score', function (s) { return '<b>' + state[s.id].res.total.toFixed(1) + '</b>'; }],
      ['Group', function (s) { return GROUPS[s.group].tag; }],
      ['Elevation', function (s) { return fmt(s.factors.elevation_m, 0, ' m') + ' <small>score ' + fmt(s.scores.elevation, 2) + '</small>'; }],
      ['Mean slope 10 km', function (s) { return fmt(s.factors.slope_mean10_deg, 2, '&deg;') + ' <small>score ' + fmt(s.scores.slope, 2) + '</small>'; }],
      ['Max slope 10 km', function (s) { return fmt(s.factors.slope_max10_deg, 1, '&deg;'); }],
      ['Relief 10 km', function (s) { return fmt(s.factors.relief10_m, 0, ' m') + ' <small>score ' + fmt(s.scores.relief, 2) + '</small>'; }],
      ['Ice 0&ndash;1 m (pt / max)', function (s) { return fmt(s.factors.ice_0_1, 2) + ' / ' + fmt(s.factors.ice_0_1_max10, 2); }],
      ['Ice 1&ndash;5 m (pt / max)', function (s) { return fmt(s.factors.ice_1_5, 2) + ' / ' + fmt(s.factors.ice_1_5_max10, 2); }],
      ['Ice &gt;5 m (pt / max)', function (s) { return fmt(s.factors.ice_5, 2) + ' / ' + fmt(s.factors.ice_5_max10, 2); }],
      ['Ice score', function (s) { return fmt(s.scores.ice, 2); }],
      ['Insolation', function (s) { return fmt(s.factors.insolation_wm2, 1, ' W/m&sup2;') + ' <small>score ' + fmt(s.scores.power, 2) + '</small>'; }],
      ['Study depth score', function (s) { return fmt(s.scores.study, 2); }],
      ['Safety (weighted)', function (s) { var v = state[s.id].res.g.safety; return v == null ? 'n/a' : v.toFixed(2); }],
      ['Flags', function (s) { return s.flags && s.flags.length ? '<ul class="flags">' + s.flags.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : 'none'; }],
      ['Sources', function (s) { return srcLinks(s); }]
    ];
    var h = '<div class="cmp-scroll"><table><thead><tr><th scope="col"><span class="sr-only">Factor</span></th>' + list.map(function (s, j) { return '<th scope="col"><i class="sw" style="background:' + CC[j] + '"></i>' + esc(s.name) + '</th>'; }).join('') + '</tr></thead><tbody>';
    rows.forEach(function (r) { h += '<tr><th scope="row">' + r[0] + '</th>' + list.map(function (s) { return '<td>' + r[1](s) + '</td>'; }).join('') + '</tr>'; });
    h += '</tbody></table></div><div class="cmp-chart">' + radar(list) + '<p class="fine">Radar: the six sub-scores (0 centre, 1 edge). Missing data is drawn as 0.</p></div>';
    $('cmp-body').innerHTML = h;
  }
  var opener = null;
  function openCmp() { opener = document.activeElement; renderCompare(); $('cmp').hidden = false; $('cmp-open').setAttribute('aria-expanded', 'true'); $('cmp').focus(); }
  function closeCmp() { $('cmp').hidden = true; $('cmp-open').setAttribute('aria-expanded', 'false'); if (opener && opener.focus) opener.focus(); }

  /* ---------- wiring ---------- */
  function wire() {
    var inputs = document.querySelectorAll('#panel input[type=range]');
    Array.prototype.forEach.call(inputs, function (el) {
      el.addEventListener('input', function () { $('o-' + el.id).textContent = el.value; update(); });
    });
    $('reset').onclick = function () { Array.prototype.forEach.call(inputs, function (el) { el.value = el.getAttribute('data-def'); $('o-' + el.id).textContent = el.value; }); update(); };
    $('layer').onchange = function () { $('legend-bar').parentNode.style.visibility = this.value === 'off' ? 'hidden' : 'visible'; scheduleHeat(); };
    $('show-ref').onchange = update;
    Array.prototype.forEach.call(document.querySelectorAll('[data-fly]'), function (b) { b.onclick = function () { if (map) fit(b.getAttribute('data-fly') === 'all' ? null : b.getAttribute('data-fly'), true); }; });
    Array.prototype.forEach.call(document.querySelectorAll('[data-base]'), function (b) {
      b.onclick = function () {
        if (!map) return; var k = b.getAttribute('data-base');
        Object.keys(base).forEach(function (n) { if (n !== k && map.hasLayer(base[n])) map.removeLayer(base[n]); });
        if (!map.hasLayer(base[k])) base[k].addTo(map);
        Array.prototype.forEach.call(document.querySelectorAll('[data-base]'), function (o) { o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
      };
    });
    var tg = $('panel-toggle'), body = $('panel-body');
    function setOpen(o) { body.hidden = !o; tg.setAttribute('aria-expanded', o); tg.innerHTML = o ? '&minus;' : '+'; tg.setAttribute('aria-label', o ? 'Collapse controls' : 'Expand controls'); }
    tg.onclick = function () { setOpen(body.hidden); };
    if (window.innerWidth <= 720) setOpen(false);
    $('cmp-open').onclick = openCmp; $('cmp-close').onclick = closeCmp;
    $('cmp-clear').onclick = function () { selected = []; Array.prototype.forEach.call(document.querySelectorAll('[data-cmp]'), function (c) { c.checked = false; }); syncCmpBar(); };
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('cmp').hidden) closeCmp(); });
  }

  function renderSources() {
    var ul = $('sources'); ul.innerHTML = '';
    Object.keys(sources).forEach(function (k) {
      var o = sources[k], li = document.createElement('li');
      li.innerHTML = '<a href="' + esc(o.url) + '" rel="noopener">' + esc(o.title) + '</a><span class="muted"> &mdash; used for: ' + esc(o.used_for) + '</span>';
      ul.appendChild(li);
    });
  }

  function init() {
    buildLut(); wire(); initMap();
    loadSites();
  }
  function loadSites() {
    var j = function (u) { return fetch(D + u).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); };
    Promise.all([j('sites.json'), j('sources.json'), j('grok_notes.json').catch(function () { return {}; })]).then(function (r) {
      sites = r[0]; sources = r[1]; grok = r[2] || {};
      renderSources();
      var ul = $('cards');
      sites.forEach(function (s) { cards[s.id] = { el: buildCard(s) }; ul.appendChild(cards[s.id].el); renderGrok(s); });
      $('load-msg').hidden = true;
      update();
      if (map) fit(null, false);
      loadGrid();
      // let the sticky header/panel settle, then allow late-arriving grok notes with no re-render needed
    }).catch(function () {
      $('load-msg').hidden = false; $('load-msg').textContent = 'Site data could not be loaded. Check your connection and try again.';
      if (window.MDUI) MDUI.retry($('load-msg'), function () { $('load-msg').textContent = 'Loading site data\u2026'; loadSites(); });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
