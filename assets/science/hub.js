/* Science hub: a small live readout from Mars24. */
(function () {
  'use strict';
  var M = window.Mars24, el = document.getElementById('hub-now');
  if (!M || !el) return;
  function tick() {
    var now = Date.now(), o = M.orbit(now);
    el.textContent = 'Now: Coordinated Mars Time ' + M.fmt(o.mtc, true) + ' · Ls ' + o.Ls.toFixed(1) + '° (northern ' + M.season(o.Ls, 'north') +
      ') · Curiosity sol ' + M.missionClock(now, 'curiosity').sol.toLocaleString('en-GB') + ' · Perseverance sol ' + M.missionClock(now, 'perseverance').sol.toLocaleString('en-GB');
  }
  tick(); setInterval(tick, 15000);
})();
