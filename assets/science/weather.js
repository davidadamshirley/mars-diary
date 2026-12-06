/* Rover weather: Curiosity REMS outreach JSON (NASA/JPL-Caltech, CAB CSIC-INTA). Only published values are shown. */
(function () {
  'use strict';
  var URL = 'https://mars.nasa.gov/rss/api/?feed=weather&category=msl&feedtype=json';
  var $ = function (id) { return document.getElementById(id); };
  var set = function (id, v) { var e = $(id); if (e) e.textContent = v; };
  var num = function (v) { var x = parseFloat(v); return isFinite(x) && String(v).trim() !== '--' ? x : null; };
  var f = function (c) { return Math.round(c * 9 / 5 + 32); };
  var dash = '—';
  function temp(c) { return c === null ? dash : c + ' °C (' + f(c) + ' °F)'; }
  function date(s) { var d = new Date(s + 'T00:00:00Z'); return isNaN(d) ? s : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); }

  function load() {
  $('w-asof').classList.remove('err');
  fetch(URL).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) {
    var soles = (j.soles || []).filter(function (s) { return num(s.sol) !== null; })
      .sort(function (a, b) { return num(b.sol) - num(a.sol); });
    if (!soles.length) throw new Error('empty');
    var last = soles[0], lastSol = num(last.sol);
    var today = window.Mars24.missionClock(Date.now(), 'curiosity').sol;
    set('w-asof', 'Latest published data: sol ' + lastSol.toLocaleString('en-GB') + ', ' + date(last.terrestrial_date) + ' (Earth date)');
    set('w-lag', 'Curiosity’s mission clock is on sol ' + today.toLocaleString('en-GB') + ' today, so this reading is ' +
      (today - lastSol).toLocaleString('en-GB') + ' sols old. NASA publishes this feed with a delay; it is not live.');
    set('w-max', temp(num(last.max_temp)));
    set('w-min', temp(num(last.min_temp)));
    set('w-gmax', temp(num(last.max_gts_temp)));
    set('w-gmin', temp(num(last.min_gts_temp)));
    set('w-p', num(last.pressure) === null ? dash : num(last.pressure) + ' Pa');
    set('w-uv', last.local_uv_irradiance_index && last.local_uv_irradiance_index !== '--' ? last.local_uv_irradiance_index.replace('_', ' ') : dash);
    set('w-sun', (last.sunrise || dash) + ' / ' + (last.sunset || dash));
    set('w-ls', num(last.ls) === null ? dash : num(last.ls) + '°');

    var tb = $('w-week');
    soles.slice(0, 7).forEach(function (s) {
      var tr = document.createElement('tr');
      [num(s.sol), s.terrestrial_date, num(s.max_temp), num(s.min_temp), num(s.pressure)].forEach(function (v, i) {
        var td = document.createElement('td'); td.textContent = v === null ? dash : (i >= 2 && i <= 3 ? v + ' °C' : i === 4 ? v + ' Pa' : String(v));
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });

    var asc = soles.slice().reverse();
    var recent = asc.filter(function (s) { return num(s.sol) > lastSol - 669; });
    var pick = function (arr, k) { return arr.filter(function (s) { return num(s[k]) !== null; }).map(function (s) { return [num(s.sol), num(s[k])]; }); };
    window.SciChart.line($('w-chart-t'), {
      label: 'Curiosity daily air temperature, last Mars year of published sols',
      series: [{ name: 'Daily high', color: '#f0864a', points: pick(recent, 'max_temp') },
               { name: 'Daily low', color: '#9fd3ff', dash: true, points: pick(recent, 'min_temp') }],
      xFmt: function (v) { return 'Sol ' + Math.round(v); }, yFmt: function (v) { return Math.round(v) + '°'; },
      readout: function (x, hits) { var h = hits[0].point, l = hits[1].point; return 'Sol ' + (h ? h[0] : Math.round(x)) + ': high ' + (h ? h[1] + ' °C' : dash) + ', low ' + (l ? l[1] + ' °C' : dash); }
    });
    window.SciChart.line($('w-chart-p'), {
      label: 'Curiosity daily air pressure for every published sol',
      series: [{ name: 'Pressure (Pa)', color: '#ffffff', width: 1.2, points: pick(asc, 'pressure') }],
      xFmt: function (v) { return 'Sol ' + Math.round(v); }, yFmt: function (v) { return Math.round(v) + ''; },
      readout: function (x, hits) { var p = hits[0].point; return p ? 'Sol ' + p[0] + ': ' + p[1] + ' Pa' : ''; }
    });
    var counted = soles.length, empty = soles.filter(function (s) { return num(s.wind_speed) === null; }).length;
    set('w-count', counted.toLocaleString('en-GB') + ' published sols, from sol ' + num(asc[0].sol) + ' to sol ' + lastSol + '. ' +
      'Wind speed is empty on ' + empty.toLocaleString('en-GB') + ' of them.');
    if (j.descriptions && j.descriptions.disclaimer_en) set('w-disclaimer', j.descriptions.disclaimer_en.replace(/<[^>]+>/g, ''));
    document.body.classList.add('w-ready');
  }).catch(function () {
    set('w-asof', 'The NASA weather feed could not be loaded just now.');
    set('w-lag', 'Nothing is shown in its place. Try again later, or see NASA’s Curiosity pages linked below.');
    $('w-asof').classList.add('err');
    if (window.MDUI) MDUI.retry($('w-lag'), function () { set('w-asof', 'Loading NASA\u2019s Curiosity weather feed\u2026'); set('w-lag', ''); load(); });
  });
  }
  load();
})();
