/* Dust and seasons calendar: live Ls from Mars24, dusty season band, perihelion, upcoming dates. */
(function () {
  'use strict';
  var M = window.Mars24, DAY = 86400000, NS = 'http://www.w3.org/2000/svg';
  var $ = function (id) { return document.getElementById(id); };
  var set = function (id, v) { var e = $(id); if (e) e.textContent = v; };
  var cap = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };
  var d1 = function (v) { return v.toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); };
  var dateStr = function (ms) { return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); };
  var now = Date.now(), o = M.orbit(now), year = new Date(now).getUTCFullYear();
  var periLs = M.perihelionLs(year), aphLs = M.aphelionLs(year);

  function s(tag, a, p) { var e = document.createElementNS(NS, tag); Object.keys(a).forEach(function (k) { e.setAttribute(k, a[k]); }); if (p) p.appendChild(e); return e; }
  function pt(ls, r) { var a = (ls - 90) * Math.PI / 180; return [150 + r * Math.cos(a), 150 + r * Math.sin(a)]; }
  function arc(a0, a1, r) {
    var p0 = pt(a0, r), p1 = pt(a1, r), large = (a1 - a0) % 360 > 180 ? 1 : 0;
    return 'M' + p0[0].toFixed(2) + ' ' + p0[1].toFixed(2) + ' A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + p1[0].toFixed(2) + ' ' + p1[1].toFixed(2);
  }

  function wheel() {
    var svg = s('svg', { viewBox: '0 0 300 300', role: 'img', 'aria-label': 'Mars season wheel. Solar longitude now ' + d1(o.Ls) + ' degrees.' });
    s('circle', { cx: 150, cy: 150, r: 110, fill: 'none', stroke: 'rgba(255,255,255,.25)', 'stroke-width': 1 }, svg);
    s('path', { d: arc(180, 359.99, 110), fill: 'none', stroke: 'rgba(240,134,74,.75)', 'stroke-width': 14 }, svg);
    [0, 90, 180, 270].forEach(function (a) { var p = pt(a, 96), q = pt(a, 124); s('line', { x1: p[0], y1: p[1], x2: q[0], y2: q[1], stroke: '#fff', 'stroke-width': 1 }, svg); });
    var labels = [[0, 'Ls 0°'], [90, '90°'], [180, '180°'], [270, '270°']];
    labels.forEach(function (l) { var p = pt(l[0], 138); var t = s('text', { x: p[0], y: p[1] + 4, 'text-anchor': 'middle', fill: '#bbb', 'font-size': 11 }, svg); t.textContent = l[1]; });
    var qn = [[45, 'N spring'], [135, 'N summer'], [225, 'N autumn'], [315, 'N winter']];
    qn.forEach(function (l) { var p = pt(l[0], 62); var t = s('text', { x: p[0], y: p[1] + 4, 'text-anchor': 'middle', fill: '#8a8a8a', 'font-size': 10 }, svg); t.textContent = l[1]; });
    [[periLs, 'Perihelion'], [aphLs, 'Aphelion']].forEach(function (l) {
      var p = pt(l[0], 103), q = pt(l[0], 117); s('line', { x1: p[0], y1: p[1], x2: q[0], y2: q[1], stroke: '#ffcf8a', 'stroke-width': 2 }, svg);
      var tp = pt(l[0], 84); var t = s('text', { x: tp[0], y: tp[1] + 4, 'text-anchor': 'middle', fill: '#ffcf8a', 'font-size': 9 }, svg); t.textContent = l[1];
    });
    var c = pt(o.Ls, 110); s('circle', { cx: c[0], cy: c[1], r: 7, fill: '#fff', stroke: '#000', 'stroke-width': 2 }, svg);
    var t1 = s('text', { x: 150, y: 146, 'text-anchor': 'middle', fill: '#fff', 'font-size': 22 }, svg); t1.textContent = d1(o.Ls) + '°';
    var t2 = s('text', { x: 150, y: 166, 'text-anchor': 'middle', fill: '#aaa', 'font-size': 10 }, svg); t2.textContent = 'Mars Year ' + M.marsYear(now);
    $('s-wheel').appendChild(svg);
  }

  function nowCard() {
    set('s-ls', d1(o.Ls) + '°');
    set('s-my', 'Mars Year ' + M.marsYear(now));
    set('s-north', cap(M.season(o.Ls, 'north')));
    set('s-south', cap(M.season(o.Ls, 'south')));
    set('s-dusty', M.inDustySeason(o.Ls) ? 'Yes (Ls 180–360°)' : 'No, starts at Ls 180°');
    set('s-peri', d1(periLs) + '°');
  }

  function upcoming() {
    var rows = [
      [0, 'Northern spring equinox (Ls 0°)', 'New Mars year begins'],
      [90, 'Northern summer solstice (Ls 90°)', 'Near aphelion; low-dust season'],
      [180, 'Northern autumn equinox (Ls 180°)', 'Dusty season begins'],
      [periLs, 'Perihelion (Ls ' + d1(periLs) + '°)', 'Mars closest to the Sun'],
      [270, 'Northern winter solstice (Ls 270°)', 'Southern summer']
    ].map(function (r) { var t = M.nextLs(r[0], now); return { t: t, label: r[1], note: r[2] }; })
      .sort(function (a, b) { return a.t - b.t; });
    var tb = $('s-next');
    rows.forEach(function (r) {
      var tr = document.createElement('tr');
      var sols = Math.round((r.t - now) / DAY / M.SOL_DAYS);
      [r.label, dateStr(r.t), 'in ' + sols.toLocaleString('en-GB') + ' sols', r.note].forEach(function (v) {
        var td = document.createElement('td'); td.textContent = v; tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
  }

  function lengths() {
    var start = M.nextLs(0, now - 690 * DAY);
    var nx = M.nextLs(0, start + DAY);
    if (nx <= now) start = nx;
    var b = [start, M.nextLs(90, start), M.nextLs(180, start), M.nextLs(270, start), M.nextLs(0, start + DAY)];
    var names = ['spring', 'summer', 'autumn', 'winter'], tb = $('s-len');
    for (var i = 0; i < 4; i++) {
      var days = (b[i + 1] - b[i]) / DAY, tr = document.createElement('tr');
      ['Northern ' + names[i] + ' / southern ' + M.season(i * 90 + 1, 'south'), dateStr(b[i]), Math.round(days / M.SOL_DAYS) + ' sols', Math.round(days) + ' days']
        .forEach(function (v) { var td = document.createElement('td'); td.textContent = v; tr.appendChild(td); });
      tb.appendChild(tr);
    }
    set('s-len-note', 'Mars Year ' + M.marsYear(start + DAY) + ' runs from ' + dateStr(b[0]) + ' to ' + dateStr(b[4]) + ': ' +
      Math.round((b[4] - b[0]) / DAY / M.SOL_DAYS) + ' sols, or ' + Math.round((b[4] - b[0]) / DAY) + ' Earth days.');
  }

  nowCard(); wheel(); upcoming(); lengths();
})();
