/* Mars clock page: Mars24 maths every second, Earth-Mars range from /api/mars-distance (JPL Horizons). */
(function () {
  'use strict';
  var M = window.Mars24;
  var $ = function (id) { return document.getElementById(id); };
  var set = function (id, v) { var e = $(id); if (e && e.textContent !== v) e.textContent = v; };
  var n = function (v, d) { return v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }); };
  var cap = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };
  var horizons = null, apiState = 'loading';

  function utc(ms) { return new Date(ms).toISOString().slice(0, 19).replace('T', ' ') + ' UTC'; }

  function sunWord(el) {
    if (el > 6) return 'Sun up';
    if (el > 0) return 'Sun low';
    if (el > -6) return 'Twilight';
    return 'Night';
  }

  function tickMars(now) {
    var o = M.orbit(now);
    set('mtc', M.fmt(o.mtc));
    set('msd', n(o.msd, 5));
    set('ls', n(o.Ls, 2) + '°');
    set('my', String(M.marsYear(now)));
    set('north', cap(M.season(o.Ls, 'north')));
    set('south', cap(M.season(o.Ls, 'south')));
    set('decl', n(o.decl, 2) + '°');
    set('rm', n(o.rM, 4) + ' AU');
    set('earth-utc', utc(now));
    ['curiosity', 'perseverance'].forEach(function (k) {
      var m = M.MISSIONS[k], mc = M.missionClock(now, k), st = M.site(now, M.eastToWest(m.lonEast), m.latN, o);
      set(k + '-sol', n(mc.sol, 0));
      set(k + '-mlmst', M.fmt(mc.lmst));
      set(k + '-lmst', M.fmt(st.lmst));
      set(k + '-ltst', M.fmt(st.ltst));
      set(k + '-elev', n(st.elevation, 1) + '° · ' + sunWord(st.elevation));
      set(k + '-season', cap(m.hemisphere) + 'ern ' + M.season(o.Ls, m.hemisphere));
    });
  }

  function interp(now) {
    var p = horizons.points, a = p[0], b = p[p.length - 1], i;
    for (i = 0; i < p.length - 1; i++) if (Date.parse(p[i + 1].t) >= now) { a = p[i]; b = p[i + 1]; break; }
    var ta = Date.parse(a.t), tb = Date.parse(b.t), f = tb > ta ? (now - ta) / (tb - ta) : 0;
    var inRange = now >= Date.parse(p[0].t) && now <= Date.parse(p[p.length - 1].t);
    if (!inRange) f = now < ta ? 0 : 1;
    var L = function (k) { return a[k] + (b[k] - a[k]) * f; };
    return { au: L('au'), km: L('km'), light: L('light_s'), rr: L('deldot_km_s'), inRange: inRange };
  }
  function mmss(sec) { var m = Math.floor(sec / 60), s = Math.floor(sec - m * 60); return m + ' min ' + (s < 10 ? '0' : '') + s + ' s'; }

  function tickEarth(now) {
    if (apiState !== 'ok') return;
    var d = interp(now);
    set('em-km', Math.round(d.km).toLocaleString('en-GB') + ' km');
    set('em-au', n(d.au, 6) + ' AU');
    set('em-light', mmss(d.light));
    set('em-round', mmss(2 * d.light));
    set('em-rate', (d.rr < 0 ? 'Getting closer at ' : 'Moving apart at ') + n(Math.abs(d.rr), 2) + ' km/s');
    set('em-note', 'JPL Horizons hourly values for ' + horizons.points[0].t.slice(0, 16).replace('T', ' ') + '–' +
      horizons.points[horizons.points.length - 1].t.slice(11, 16) + ' UTC, ' + (d.inRange ? 'interpolated to this second.' : 'nearest hour shown (cached table).'));
  }

  function loadDistance() {
    fetch('../api/mars-distance', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.ok || !j.points || !j.points.length) throw new Error('unavailable');
      horizons = j; apiState = 'ok'; tickEarth(Date.now());
    }).catch(function () {
      apiState = 'error';
      set('em-km', 'Unavailable'); set('em-au', '—'); set('em-light', '—'); set('em-round', '—'); set('em-rate', '—');
      set('em-note', 'JPL Horizons could not be reached just now. We do not estimate this from the Mars–Sun distance; try again later.');
      if (window.MDUI && document.getElementById('em-note')) MDUI.retry(document.getElementById('em-note'), function () { set('em-km', 'Loading…'); set('em-note', ''); loadDistance(); });
    });
  }

  function loop() { var now = Date.now(); tickMars(now); tickEarth(now); }
  loop();
  loadDistance();
  var timer = setInterval(loop, 1000);
  document.addEventListener('visibilitychange', function () {
    clearInterval(timer);
    if (!document.hidden) { loop(); timer = setInterval(loop, 1000); }
  });
  setInterval(loadDistance, 30 * 60 * 1000);
})();
