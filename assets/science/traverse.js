/* Distance and climb from the NASA/JPL MMGIS waypoint files (the data behind NASA's "Where is the rover?" maps). */
(function () {
  'use strict';
  var BASE = 'https://mars.nasa.gov/mmgis-maps/';
  var ROVERS = [
    { key: 'perseverance', name: 'Perseverance', url: BASE + 'M20/Layers/json/M20_waypoints.json', color: '#f0864a' },
    { key: 'curiosity', name: 'Curiosity', url: BASE + 'MSL/Layers/json/MSL_waypoints.json', color: '#9fd3ff', dash: true }
  ];
  var $ = function (id) { return document.getElementById(id); };
  var set = function (id, v) { var e = $(id); if (e) e.textContent = v; };
  var km = function (v) { return v.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var m0 = function (v) { return Math.round(v).toLocaleString('en-GB'); };
  var signed = function (v) { return (v >= 0 ? '+' : '−') + m0(Math.abs(v)); };

  /* Pure: GeoJSON -> clean series. Skips the -9999 sentinel and empty values. */
  function summarise(geo) {
    var pts = (geo.features || []).map(function (f) { return f.properties || {}; })
      .filter(function (p) { return typeof p.sol === 'number'; })
      .sort(function (a, b) { return a.sol - b.sol; });
    var run = 0, dist = [], elev = [], first = null, lo = null, hi = null;
    pts.forEach(function (p) {
      if (typeof p.dist_m === 'number' && p.dist_m > 0) run += p.dist_m;
      dist.push([p.sol, run / 1000]);
      var e = p.elev_geoid;
      if (typeof e === 'number' && e > -9000) {
        if (first === null) first = { sol: p.sol, e: e };
        elev.push([p.sol, e - first.e, e]);
        if (!lo || e < lo.e) lo = { sol: p.sol, e: e };
        if (!hi || e > hi.e) hi = { sol: p.sol, e: e };
      }
    });
    var last = pts[pts.length - 1] || {};
    var lastElev = elev.length ? elev[elev.length - 1] : null;
    return { last: last, dist: dist, elev: elev, first: first, lo: lo, hi: hi, lastElev: lastElev, sumKm: run / 1000 };
  }
  window.TraverseSummarise = summarise;

  var done = {};
  function charts() {
    var ok = ROVERS.filter(function (r) { return done[r.key]; });
    if (!ok.length) return;
    var sol = function (v) { return 'Sol ' + Math.round(v); };
    window.SciChart.line($('t-chart-d'), {
      label: 'Distance driven by mission sol, both rovers',
      series: ok.map(function (r) { return { name: r.name, color: r.color, dash: r.dash, points: done[r.key].dist }; }),
      xFmt: sol, yFmt: function (v) { return Math.round(v) + ' km'; },
      readout: function (x, hits) { return hits.map(function (h) { return h.point ? h.series.name + ' ' + km(h.point[1]) + ' km by sol ' + h.point[0] : ''; }).filter(Boolean).join(' · '); }
    });
    window.SciChart.line($('t-chart-e'), {
      label: 'Height gained since the first waypoint, by mission sol, both rovers',
      series: ok.map(function (r) { return { name: r.name, color: r.color, dash: r.dash, points: done[r.key].elev }; }),
      xFmt: sol, yFmt: function (v) { return Math.round(v) + ' m'; },
      readout: function (x, hits) {
        return hits.map(function (h) { return h.point ? h.series.name + ' ' + signed(h.point[1]) + ' m (' + m0(h.point[2]) + ' m elevation) on sol ' + h.point[0] : ''; }).filter(Boolean).join(' · ');
      }
    });
  }

  function loadRover(r) {
    $(r.key + '-asof').classList.remove('err');
    fetch(r.url).then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); }).then(function (geo) {
      var s = summarise(geo), k = r.key;
      done[k] = s;
      set(k + '-km', km(s.last.dist_km) + ' km');
      set(k + '-mi', km(s.last.dist_mi) + ' miles');
      set(k + '-asof', 'Latest drive in NASA’s file: sol ' + s.last.sol.toLocaleString('en-GB'));
      if (s.lastElev) set(k + '-elev', m0(s.lastElev[2]) + ' m');
      if (s.first && s.lastElev) set(k + '-climb', signed(s.lastElev[1]) + ' m since sol ' + s.first.sol);
      if (s.lo) set(k + '-lo', m0(s.lo.e) + ' m (sol ' + s.lo.sol + ')');
      if (s.hi) set(k + '-hi', m0(s.hi.e) + ' m (sol ' + s.hi.sol + ')');
      set(k + '-pts', (geo.features || []).length.toLocaleString('en-GB') + ' waypoints; drive lengths add up to ' + km(s.sumKm) + ' km');
      charts();
    }).catch(function () {
      set(r.key + '-asof', 'NASA’s waypoint file could not be loaded just now. Nothing is estimated in its place.');
      $(r.key + '-asof').classList.add('err');
      if (window.MDUI) MDUI.retry($(r.key + '-asof').closest('p'), function () { set(r.key + '-asof', 'Loading NASA\u2019s waypoint file\u2026'); loadRover(r); });
    });
  }
  ROVERS.forEach(loadRover);
})();
