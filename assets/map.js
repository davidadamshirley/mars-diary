/* Mars Diary map: map.html, #global | #jezero | #gale | ?image=<id>. Plain ES2018 + vendored Leaflet and markercluster. */
(function () {
  'use strict';
  var el = MD.el;
  var TILES = {
    viking: 'https://trek.nasa.gov/tiles/Mars/EQ/Mars_Viking_MDIM21_ClrMosaic_global_232m/1.0.0/default/default028mm/{z}/{y}/{x}.jpg',
    mola: 'https://trek.nasa.gov/tiles/Mars/EQ/Mars_MGS_MOLA_ClrShade_merge_global_463m/1.0.0/default/default028mm/{z}/{y}/{x}.jpg'
  };
  var ATTR = 'Basemap: NASA/JPL/USGS <a href="https://trek.nasa.gov/mars/" rel="noopener">Viking MDIM 2.1 and MGS MOLA via NASA Trek</a>. ' +
    'Rover tracks: NASA/JPL-Caltech <a href="https://mars.nasa.gov/maps/" rel="noopener">MMGIS</a>. <a href="https://leafletjs.com" rel="noopener">Leaflet</a>.';
  var COLORS = { perseverance: '#ffd36b', curiosity: '#62d4ee' };
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (id) { return document.getElementById(id); };
  var msg = $('map-msg');
  function showMsg(t, retry) {
    msg.hidden = false; msg.textContent = t;
    if (retry) { var b = document.createElement('button'); b.type = 'button'; b.className = 'btn retry'; b.textContent = 'Retry'; b.addEventListener('click', retry); msg.appendChild(document.createTextNode(' ')); msg.appendChild(b); }
  }

  if (!window.L || !L.markerClusterGroup) { showMsg('The map library could not be loaded. Browse the diary instead.'); return; }

  var map = L.map('map', {
    crs: L.CRS.EPSG4326, zoomSnap: 0.25, zoomDelta: 0.5, maxZoom: 10, minZoom: 0, worldCopyJump: false,
    maxBounds: [[-90, -180], [90, 180]], maxBoundsViscosity: 1, zoomControl: false, attributionControl: false,
    preferCanvas: true, zoomAnimation: !reduceMotion, fadeAnimation: !reduceMotion, markerZoomAnimation: !reduceMotion
  });
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.control.attribution({ prefix: false, position: 'bottomright' }).addTo(map).addAttribution(ATTR);

  var tileErrors = 0;
  var layers = {};
  Object.keys(TILES).forEach(function (k) {
    layers[k] = L.tileLayer(TILES[k], { noWrap: true, bounds: [[-90, -180], [90, 180]], maxNativeZoom: 7, maxZoom: 10, tileSize: 256,
      keepBuffer: 1, updateWhenIdle: true, errorTileUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==' });
    layers[k].on('tileerror', function () {
      if (++tileErrors === 6) showMsg('Some basemap tiles could not be loaded. Markers and rover tracks still work.');
    });
  });
  var base = 'viking';
  layers[base].addTo(map);
  function setBase(k) {
    if (k === base) return;
    map.removeLayer(layers[base]); layers[k].addTo(map); base = k;
    document.querySelectorAll('[data-base]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.base === k ? 'true' : 'false'); });
  }

  /* ---------- sizing / presets ---------- */
  var WORLD = L.latLngBounds([-90, -180], [90, 180]);
  function pad() {
    var w = map.getSize().x, panel = $('panel');
    return w >= 720 ? { tl: [panel.offsetWidth + 40, 30], br: [60, 40] } : { tl: [16, panel.offsetHeight + 16], br: [16, 40] };
  }
  function fitWorld() {
    var z = map.getBoundsZoom(WORLD, false);
    z = Math.floor(z * 4) / 4;
    map.setMinZoom(z);
    return z;
  }
  var traverseBounds = {};
  var presetView = {
    global: function (anim) { var z = fitWorld(); map.setView([0, 0], z, { animate: anim }); },
    jezero: function (anim) { fitRover('perseverance', [18.45, 77.45], 8, anim); },
    gale: function (anim) { fitRover('curiosity', [-4.7, 137.4], 8, anim); }
  };
  function fitRover(rover, c, z, anim) {
    var b = traverseBounds[rover], p = pad();
    if (b && b.isValid()) map.fitBounds(b, { paddingTopLeft: p.tl, paddingBottomRight: p.br, maxZoom: 9.5, animate: anim });
    else map.setView(c, z, { animate: anim });
  }
  function goPreset(name, anim) {
    if (!presetView[name]) name = 'global';
    presetView[name](anim !== false && !reduceMotion);
    document.querySelectorAll('[data-preset]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.preset === name ? 'true' : 'false'); });
  }
  fitWorld(); map.setView([0, 0], map.getMinZoom(), { animate: false });
  map.on('resize', function () { fitWorld(); });

  /* ---------- panel ---------- */
  var panelBody = $('panel-body'), toggle = $('panel-toggle');
  function setPanel(open) {
    panelBody.hidden = !open;
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.setAttribute('aria-label', open ? 'Collapse map controls' : 'Expand map controls');
    toggle.textContent = open ? '−' : '+';
  }
  setPanel(window.innerWidth >= 720);
  toggle.addEventListener('click', function () { setPanel(panelBody.hidden); });
  L.DomEvent.disableClickPropagation($('panel')); L.DomEvent.disableScrollPropagation($('panel'));

  document.querySelectorAll('[data-preset]').forEach(function (b) {
    b.addEventListener('click', function () { history.replaceState(null, '', location.pathname + '#' + b.dataset.preset); goPreset(b.dataset.preset); });
  });
  document.querySelectorAll('[data-base]').forEach(function (b) { b.addEventListener('click', function () { setBase(b.dataset.base); }); });
  window.addEventListener('hashchange', function () { var h = location.hash.slice(1); if (presetView[h]) goPreset(h); });
  var seg3d = $('seg-3d');
  function updateSwitch() { if (seg3d) seg3d.href = 'globe.html' + location.search + location.hash; }
  updateSwitch();
  window.addEventListener('hashchange', updateSwitch);
  document.querySelectorAll('[data-preset]').forEach(function (b) { b.addEventListener('click', function () { setTimeout(updateSwitch, 0); }); });

  /* ---------- markers ---------- */
  var cluster = L.markerClusterGroup({
    maxClusterRadius: 36, spiderfyOnMaxZoom: true, showCoverageOnHover: false, zoomToBoundsOnClick: true, chunkedLoading: true,
    animate: !reduceMotion, spiderfyDistanceMultiplier: 1.4,
    iconCreateFunction: function (c) {
      var n = c.getChildCount();
      return L.divIcon({ html: '<span>' + n + '</span>', className: 'mk-cluster', iconSize: [44, 44] });
    }
  });
  var state = { perseverance: true, curiosity: true, grokOnly: false };
  var data = null, markers = [], byId = {}, manifest = null, highlightId = null;
  var ROVER = MD.ROVER_NAMES;

  function iconFor(im, hl) {
    var cls = 'mk-wrap mk-' + im.rover + (im.provider === 'sample' ? ' mk-sample' : '') + (hl ? ' mk-hl' : '');
    return L.divIcon({ html: '<i></i>', className: cls, iconSize: [28, 28] });
  }
  function provText(p) {
    return p === 'sample' ? 'Sample description, not Grok output' : p === 'xai' ? 'Described by Grok (xAI API)' : 'Described by Grok';
  }
  function popupFor(im) {
    var cam = MD.cameraName(manifest, im.rover, im.camera || '');
    var box = el('div', { class: 'pop-thumb' });
    if (im.thumb) {
      var img = el('img', { src: im.thumb, alt: im.text || '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
      img.addEventListener('error', function () { box.hidden = true; });
      box.appendChild(img);
    } else box.hidden = true;
    var site = im.site != null && im.drive != null ? ' (NASA waypoint, site ' + im.site + ' drive ' + im.drive + ')' : ' (NASA waypoint)';
    return el('div', { class: 'pop' }, [
      box,
      el('p', { class: 'pop-meta', text: [ROVER[im.rover] + ', sol ' + im.sol, cam].filter(Boolean).join(' · ') }),
      el('p', { class: 'pop-text', text: im.text || '' }),
      el('p', { class: 'pop-prov pop-' + (im.provider === 'sample' ? 'sample' : 'grok'), text: provText(im.provider) }),
      el('p', { class: 'pop-pos', text: im.q === 'exact' ? 'Exact rover position' + site : 'Approximate position (nearest earlier waypoint)' }),
      el('a', { class: 'pop-link', href: MD.imageHref(im.id), text: 'Open image page' })
    ]);
  }
  function makeMarker(im) {
    var m = L.marker([im.lat, im.lon], { icon: iconFor(im, false), keyboard: true, riseOnHover: true,
      title: ROVER[im.rover] + ' sol ' + im.sol + (im.camera ? ', ' + im.camera : '') + ': open photo details' });
    m.bindPopup(function () { return popupFor(im); }, { maxWidth: 280, minWidth: 220, autoPan: true, autoPanPadding: [20, 70], className: 'glass-popup', closeButton: true });
    m._im = im;
    return m;
  }
  function refresh() {
    cluster.clearLayers();
    var vis = markers.filter(function (m) {
      var im = m._im;
      return state[im.rover] && (!state.grokOnly || im.provider !== 'sample') || im.id === highlightId;
    });
    cluster.addLayers(vis);
    Object.keys(nowMarkers).forEach(function (r) {
      if (state[r]) nowMarkers[r].addTo(map); else map.removeLayer(nowMarkers[r]);
      if (lines[r]) { if (state[r]) lines[r].addTo(map); else map.removeLayer(lines[r]); }
    });
    var el_ = $('shown'); if (el_) el_.textContent = 'Showing ' + vis.length + '.';
  }
  var nowMarkers = {}, lines = {};
  var overlay = L.layerGroup();

  document.querySelectorAll('[data-rover]').forEach(function (b) {
    b.addEventListener('click', function () {
      state[b.dataset.rover] = !state[b.dataset.rover];
      b.setAttribute('aria-pressed', state[b.dataset.rover] ? 'true' : 'false');
      refresh();
    });
  });
  $('grok-only').addEventListener('click', function (e) {
    state.grokOnly = !state.grokOnly; e.currentTarget.setAttribute('aria-pressed', state.grokOnly ? 'true' : 'false'); refresh();
  });

  /* ---------- traverse + current ---------- */
  var canvas = L.canvas({ padding: 0.3 });
  function addTraverse(rover) {
    return MD.fetchJSON('data/map/traverse-' + rover + '.json').then(function (t) {
      var g = L.featureGroup();
      var ll = (t.lines || []).map(function (ln) { return ln.map(function (p) { return [p[1], p[0]]; }); }).filter(function (l) { return l.length > 1; });
      ll.forEach(function (l) { L.polyline(l, { renderer: canvas, color: COLORS[rover], weight: 7, opacity: 0.14, interactive: false, smoothFactor: 1.5 }).addTo(g); });
      ll.forEach(function (l) { L.polyline(l, { renderer: canvas, color: COLORS[rover], weight: 1.6, opacity: 0.9, interactive: false, smoothFactor: 1.5 }).addTo(g); });
      traverseBounds[rover] = g.getBounds();
      lines[rover] = g; g.addTo(map);
    }).catch(function () { /* tracks are optional */ });
  }
  function addNow(rover, cur) {
    if (!cur) return;
    var label = ROVER[rover] + ': last known position, sol ' + cur.sol;
    var m = L.marker([cur.lat, cur.lon], { icon: L.divIcon({ html: '<i></i>', className: 'mk-now mk-now-' + rover, iconSize: [48, 48] }),
      zIndexOffset: -1000, keyboard: true, title: label });
    m.bindTooltip(label, { direction: 'top', offset: [0, -14], className: 'glass-tip' });
    m.bindPopup(function () {
      return el('div', { class: 'pop' }, [el('p', { class: 'pop-meta', text: ROVER[rover] }),
        el('p', { class: 'pop-text', text: 'Last known position: position as of sol ' + cur.sol + ' (the newest photo here was taken then).' }),
        el('p', { class: 'pop-pos', text: 'Site ' + cur.site + ', drive ' + cur.drive + ' · ' + cur.lat.toFixed(4) + '°, ' + cur.lon.toFixed(4) + '°E' })]);
    }, { maxWidth: 260, autoPan: true, className: 'glass-popup' });
    nowMarkers[rover] = m; m.addTo(map);
  }

  /* ---------- deep link ---------- */
  function openImage(id) {
    var m = byId[id];
    if (!m) { showMsg('That photo has no known position on the map yet.'); goPreset('global', false); return; }
    var im = m._im;
    highlightId = id;
    state[im.rover] = true; state.grokOnly = false;
    document.querySelectorAll('[data-rover]').forEach(function (b) { b.setAttribute('aria-pressed', 'true'); });
    $('grok-only').setAttribute('aria-pressed', 'false');
    m.setIcon(iconFor(im, true)); m.setZIndexOffset(900);
    refresh();
    map.setView([im.lat, im.lon], 9, { animate: false });
    cluster.zoomToShowLayer(m, function () { m.openPopup(); });
  }

  /* ---------- load ---------- */
  MD.fetchJSON('data/index/manifest.json').then(function (m) { manifest = m; }).catch(function () {});
  var trav = Promise.all([addTraverse('perseverance'), addTraverse('curiosity')]);
  MD.fetchJSON('data/index/map.json').then(function (d) {
    data = d;
    map.addLayer(cluster);
    markers = (d.images || []).filter(function (i) { return isFinite(i.lat) && isFinite(i.lon); }).map(function (im) { var m = makeMarker(im); byId[im.id] = m; return m; });
    Object.keys(d.rovers || {}).forEach(function (r) { addNow(r, d.rovers[r].current); });
    var grok = Object.keys(d.rovers || {}).reduce(function (a, r) { return a + (d.rovers[r].plotted_grok || 0); }, 0);
    $('counts').textContent = '';
    $('counts').appendChild(document.createTextNode(d.plotted + ' described photos plotted (' + grok + ' by Grok). '));
    $('counts').appendChild(el('span', { id: 'shown' }));
    $('built').textContent = 'Positions as of data built ' + (d.generated_at || 'unknown') + '.';
    return trav.then(function () {
      refresh();
      var q = new URLSearchParams(location.search).get('image');
      if (q) { openImage(q); return; }
      goPreset(presetView[location.hash.slice(1)] ? location.hash.slice(1) : 'global', false);
    });
  }).catch(function () {
    $('counts').textContent = 'Map data unavailable.';
    showMsg('Could not load the map data. Check your connection and retry, or browse the diary.', function () { location.reload(); });
  });
})();
