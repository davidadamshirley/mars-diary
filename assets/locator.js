/* Small "Where on Mars" locator map for image.html. Loads vendored Leaflet lazily; fails silently. */
(function (root) {
  'use strict';
  var TILE = 'https://trek.nasa.gov/tiles/Mars/EQ/Mars_Viking_MDIM21_ClrMosaic_global_232m/1.0.0/default/default028mm/{z}/{y}/{x}.jpg';
  var COLORS = { perseverance: '#ffd36b', curiosity: '#62d4ee' };
  var leafletP = null;

  function loadLeaflet() {
    if (root.L) return Promise.resolve();
    if (leafletP) return leafletP;
    leafletP = new Promise(function (ok, bad) {
      var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'assets/vendor/leaflet.css'; document.head.appendChild(css);
      var s = document.createElement('script'); s.src = 'assets/vendor/leaflet.js';
      s.onload = function () { root.L ? ok() : bad(); }; s.onerror = bad; document.head.appendChild(s);
    });
    return leafletP;
  }

  function draw(box, loc, rover) {
    var L = root.L;
    var map = L.map(box, { crs: L.CRS.EPSG4326, zoomControl: false, attributionControl: false, dragging: false, touchZoom: false, scrollWheelZoom: false,
      doubleClickZoom: false, boxZoom: false, keyboard: false, tap: false, zoomSnap: 0.25, maxBounds: [[-90, -180], [90, 180]], preferCanvas: true });
    map.setView([loc.lat, loc.lon], 7.5);
    L.tileLayer(TILE, { noWrap: true, bounds: [[-90, -180], [90, 180]], maxNativeZoom: 7, maxZoom: 10, updateWhenIdle: true,
      errorTileUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==' }).addTo(map);
    var color = COLORS[rover] || '#fff';
    var traverse = 'data/map/traverse-' + encodeURIComponent(rover) + '.json';
    fetch(traverse).then(function (r) { return r.ok ? r.json() : null; }).then(function (t) {
      if (!t || !t.lines) return;
      var c = L.canvas();
      t.lines.forEach(function (ln) {
        L.polyline(ln.map(function (p) { return [p[1], p[0]]; }), { renderer: c, color: color, weight: 1.5, opacity: .85, interactive: false }).addTo(map);
      });
    }).catch(function () {});
    L.marker([loc.lat, loc.lon], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'loc-pin', html: '<i style="background:' + color + '"></i>', iconSize: [24, 24] }) }).addTo(map);
  }

  /* box: empty element with fixed height; draws when scrolled near the viewport. */
  root.MDLocator = {
    mount: function (box, loc, rover) {
      var started = false;
      function go() {
        if (started) return; started = true;
        loadLeaflet().then(function () { draw(box, loc, rover); }).catch(function () { box.hidden = true; });
      }
      if ('IntersectionObserver' in root) {
        var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { io.disconnect(); go(); } }, { rootMargin: '200px' });
        io.observe(box);
      } else go();
    }
  };
})(window);
