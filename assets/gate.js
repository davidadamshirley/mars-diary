/* WebGL gate for globe.html and rovers.html.
   Desktop with a capable device: the 3D scripts are loaded straight away.
   Small screens (<=768px), data-saver, low memory/CPU hints or no WebGL: a static poster and a "Load 3D" button are shown
   and the heavy scripts (three.js, model-viewer, GLB models) are only fetched when the visitor asks.
   Markup: elements with [data-gate-poster] (hidden by default), buttons with [data-gate-load], and this script tag's
   data-scripts="path|module, path|classic". Add ?load3d=1 to skip the gate. */
(function () {
  'use strict';
  var me = document.currentScript;
  var list = ((me && me.getAttribute('data-scripts')) || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  var root = document.documentElement;
  var posters = [].slice.call(document.querySelectorAll('[data-gate-poster]'));
  var nav = navigator, conn = nav.connection || {};

  function webgl() {
    try { var c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); }
    catch (e) { return false; }
  }
  var hasGL = webgl();
  var small = window.matchMedia && matchMedia('(max-width: 768px)').matches;
  var lowPower = conn.saveData === true || (nav.deviceMemory && nav.deviceMemory <= 4) || (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4);
  var forced = /[?&]load3d=1\b/.test(location.search);
  var gated = !forced && (small || lowPower || !hasGL);

  function start() {
    root.classList.remove('gated');
    posters.forEach(function (p) { p.hidden = true; });
    var l = document.getElementById('g-loading'); if (l) l.hidden = false;
    list.forEach(function (item) {
      var parts = item.split('|'), s = document.createElement('script');
      s.src = parts[0];
      if (parts[1] === 'module') s.type = 'module';
      document.body.appendChild(s);
    });
  }

  if (!gated) { start(); return; }

  root.classList.add('gated');
  var l = document.getElementById('g-loading'); if (l) l.hidden = true;
  posters.forEach(function (p) {
    p.hidden = false;
    var img = p.querySelector('img[data-src]');
    if (img) { img.src = img.getAttribute('data-src'); img.removeAttribute('data-src'); }
    var note = p.querySelector('[data-gate-note]');
    var btn = p.querySelector('[data-gate-load]');
    if (!hasGL) {
      if (note) note.textContent = 'Your browser could not start WebGL, which the 3D view needs. The rest of the page works without it.';
      if (btn) btn.hidden = true;
    } else if (note) {
      note.textContent = small ? 'The 3D view is paused to save data and battery on this screen.' : 'The 3D view is paused because this device reports limited memory or a data-saver setting.';
    }
    if (btn) btn.addEventListener('click', function once() { btn.removeEventListener('click', once); start(); });
  });
})();
