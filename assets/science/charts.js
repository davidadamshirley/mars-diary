/* Tiny dependency-free SVG line chart for the science pages. Responsive, touch and keyboard readout. */
(function (root) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  function s(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(e);
    return e;
  }
  function niceTicks(lo, hi, n) {
    if (!(hi > lo)) { hi = lo + 1; }
    var raw = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
    var step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag, out = [];
    for (var v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toFixed(10));
    return out;
  }
  function nearest(pts, x) {
    var lo = 0, hi = pts.length - 1;
    if (hi < 0) return null;
    while (hi - lo > 1) { var m = (lo + hi) >> 1; if (pts[m][0] < x) lo = m; else hi = m; }
    return Math.abs(pts[lo][0] - x) < Math.abs(pts[hi][0] - x) ? pts[lo] : pts[hi];
  }

  /* opts: {series:[{name,color,dash,points:[[x,y]...] sorted by x}], xFmt, yFmt, xLabel, yLabel, label, readout(x, hits)} */
  function line(el, opts) {
    var xFmt = opts.xFmt || String, yFmt = opts.yFmt || String;
    el.classList.add('chart');
    el.innerHTML = '';
    if (opts.legend !== false) {
      var lg = document.createElement('ul'); lg.className = 'legend';
      opts.series.forEach(function (se) {
        var li = document.createElement('li'), i = document.createElement('i');
        i.style.borderTopColor = se.color; if (se.dash) i.className = 'dash';
        li.appendChild(i); li.appendChild(document.createTextNode(se.name)); lg.appendChild(li);
      });
      el.appendChild(lg);
    }
    var holder = document.createElement('div'); el.appendChild(holder);
    var out = document.createElement('p'); out.className = 'readout'; out.setAttribute('aria-live', 'polite'); el.appendChild(out);
    var all = [];
    opts.series.forEach(function (se) { se.points.forEach(function (p) { all.push(p); }); });
    if (!all.length) { out.textContent = 'No data.'; return; }
    var x0 = Math.min.apply(null, all.map(function (p) { return p[0]; })), x1 = Math.max.apply(null, all.map(function (p) { return p[0]; }));
    var y0 = Math.min.apply(null, all.map(function (p) { return p[1]; })), y1 = Math.max.apply(null, all.map(function (p) { return p[1]; }));
    if (opts.yZero) { y0 = Math.min(0, y0); }
    var pad = (y1 - y0) * 0.06 || 1; y0 -= pad; y1 += pad;
    var cursorX = null, W = 0;

    function draw() {
      var w = Math.max(260, holder.clientWidth || el.clientWidth || 320);
      if (w === W && holder.firstChild) return; W = w;
      var h = Math.round(Math.max(210, Math.min(340, w * 0.52)));
      var m = { l: w < 420 ? 44 : 56, r: 10, t: 10, b: 34 };
      var pw = w - m.l - m.r, ph = h - m.t - m.b;
      var X = function (v) { return m.l + (v - x0) / ((x1 - x0) || 1) * pw; };
      var Y = function (v) { return m.t + (1 - (v - y0) / ((y1 - y0) || 1)) * ph; };
      holder.innerHTML = '';
      var svg = s('svg', { viewBox: '0 0 ' + w + ' ' + h, width: w, height: h, role: 'img', tabindex: '0', 'aria-label': opts.label || '' });
      var g = s('g', { class: 'grid' }, svg), ax = s('g', { class: 'axis' }, svg);
      niceTicks(y0, y1, h < 260 ? 4 : 5).forEach(function (v) {
        s('line', { x1: m.l, x2: w - m.r, y1: Y(v), y2: Y(v) }, g);
        var t = s('text', { x: m.l - 6, y: Y(v) + 4, 'text-anchor': 'end' }, ax); t.textContent = yFmt(v);
      });
      niceTicks(x0, x1, w < 420 ? 3 : 6).forEach(function (v) {
        s('line', { x1: X(v), x2: X(v), y1: m.t, y2: m.t + ph }, g);
        var t = s('text', { x: X(v), y: h - 14, 'text-anchor': 'middle' }, ax); t.textContent = xFmt(v);
      });
      if (opts.xLabel) { var xl = s('text', { x: w - m.r, y: h - 1, 'text-anchor': 'end' }, ax); xl.textContent = opts.xLabel; }
      opts.series.forEach(function (se) {
        if (!se.points.length) return;
        var d = '', step = Math.max(1, Math.floor(se.points.length / (pw * 1.5)));
        for (var i = 0; i < se.points.length; i += step) d += (d ? 'L' : 'M') + X(se.points[i][0]).toFixed(1) + ' ' + Y(se.points[i][1]).toFixed(1);
        var last = se.points[se.points.length - 1]; d += 'L' + X(last[0]).toFixed(1) + ' ' + Y(last[1]).toFixed(1);
        s('path', { d: d, fill: 'none', stroke: se.color, 'stroke-width': se.width || 1.6, 'stroke-dasharray': se.dash ? '5 4' : 'none', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' }, svg);
      });
      var cur = s('line', { y1: m.t, y2: m.t + ph, stroke: 'rgba(255,255,255,.55)', 'stroke-width': 1, visibility: 'hidden' }, svg);
      var dots = opts.series.map(function (se) { return s('circle', { r: 4, fill: se.color, stroke: '#000', 'stroke-width': 1.5, visibility: 'hidden' }, svg); });
      function show(x) {
        cursorX = Math.max(x0, Math.min(x1, x));
        var hits = opts.series.map(function (se, i) {
          var p = nearest(se.points, cursorX);
          if (p) { dots[i].setAttribute('cx', X(p[0])); dots[i].setAttribute('cy', Y(p[1])); dots[i].setAttribute('visibility', 'visible'); }
          return { series: se, point: p };
        });
        cur.setAttribute('x1', X(cursorX)); cur.setAttribute('x2', X(cursorX)); cur.setAttribute('visibility', 'visible');
        out.textContent = opts.readout ? opts.readout(cursorX, hits) : hits.map(function (hh) {
          return hh.point ? hh.series.name + ': ' + yFmt(hh.point[1]) + ' at ' + xFmt(hh.point[0]) : '';
        }).join(' · ');
      }
      function fromEvent(ev) {
        var r = svg.getBoundingClientRect(), px = (ev.clientX - r.left) * (w / r.width);
        show(x0 + (px - m.l) / pw * (x1 - x0));
      }
      svg.addEventListener('pointermove', fromEvent);
      svg.addEventListener('pointerdown', fromEvent);
      svg.addEventListener('keydown', function (ev) {
        var stepX = (x1 - x0) / 60;
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
          ev.preventDefault(); show((cursorX === null ? x1 : cursorX) + (ev.key === 'ArrowRight' ? stepX : -stepX));
        }
      });
      holder.appendChild(svg);
      show(cursorX === null ? x1 : cursorX);
    }
    draw();
    if ('ResizeObserver' in root) new ResizeObserver(function () { draw(); }).observe(holder);
    else root.addEventListener('resize', draw);
  }

  root.SciChart = { line: line, niceTicks: niceTicks };
})(window);
