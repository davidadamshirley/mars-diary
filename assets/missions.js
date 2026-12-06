/* Future Mars missions timeline. Reads data/missions.json. */
(function () {
  'use strict';
  var START = 2025;
  var END = 2034;
  var RANGE = END - START;
  var data = null;
  var filters = { country: {}, agency: {}, type: {}, status: {} };

  function $(id) { return document.getElementById(id); }

  function flagImg(code, cls) {
    var c = countryById(code);
    if (!c) return null;
    return MD.el('img', {
      class: cls || 'm-flag',
      src: c.flag,
      alt: '',
      width: '20',
      height: '15',
      title: c.name
    });
  }

  function countryById(id) {
    var list = (data && data.countries) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return { id: id, name: id, flag: '' };
  }

  function typeById(id) {
    var list = (data && data.types) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return { id: id, label: id };
  }

  function statusById(id) {
    var list = (data && data.statuses) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return { id: id, label: id };
  }

  function typeColor(id) {
    return 'var(--t-' + id + ', #aaa)';
  }

  function yearPos(isoOrYear) {
    if (isoOrYear == null || isoOrYear === '') return null;
    var y;
    if (typeof isoOrYear === 'number') y = isoOrYear;
    else if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrYear)) {
      var p = isoOrYear.split('-').map(Number);
      var date = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
      var start = Date.UTC(p[0], 0, 1);
      var next = Date.UTC(p[0] + 1, 0, 1);
      y = p[0] + (date - start) / (next - start);
    } else {
      y = parseFloat(isoOrYear);
    }
    if (!isFinite(y)) return null;
    return ((y - START) / RANGE) * 100;
  }

  function clampPct(n) { return Math.max(0, Math.min(100, n)); }

  function uniqueAgencies(missions) {
    var seen = {};
    var out = [];
    missions.forEach(function (m) {
      (m.agencies || []).forEach(function (a) {
        if (!seen[a]) { seen[a] = 1; out.push(a); }
      });
    });
    return out;
  }

  function usedCountries(missions) {
    var used = {};
    missions.forEach(function (m) {
      (m.countries || []).forEach(function (c) { used[c] = 1; });
    });
    return (data.countries || []).filter(function (c) { return used[c.id]; });
  }

  function activeKeys(map) {
    return Object.keys(map).filter(function (k) { return map[k]; });
  }

  function matches(m) {
    var countries = activeKeys(filters.country);
    var agencies = activeKeys(filters.agency);
    var types = activeKeys(filters.type);
    var statuses = activeKeys(filters.status);
    if (countries.length && !countries.some(function (c) { return (m.countries || []).indexOf(c) !== -1; })) return false;
    if (agencies.length && !agencies.some(function (a) { return (m.agencies || []).indexOf(a) !== -1; })) return false;
    if (types.length && types.indexOf(m.type) === -1) return false;
    if (statuses.length && statuses.indexOf(m.status) === -1) return false;
    return true;
  }

  function chip(label, pressed, onClick, extras) {
    var b = MD.el('button', { type: 'button', class: 'm-chip' + ((extras && extras.cls) || ''), 'aria-pressed': pressed ? 'true' : 'false' });
    if (extras && extras.before) b.appendChild(extras.before);
    if (extras && extras.swatch) b.appendChild(MD.el('span', { class: 'swatch', style: 'background:' + extras.swatch }));
    b.appendChild(document.createTextNode(label));
    b.addEventListener('click', onClick);
    return b;
  }

  function renderFilters() {
    var host = $('m-filters');
    host.innerHTML = '';

    var countryRow = MD.el('div', { class: 'm-filter-row' }, [MD.el('span', { class: 'lab', text: 'Country' })]);
    usedCountries(data.missions).forEach(function (c) {
      countryRow.appendChild(chip(c.name, !!filters.country[c.id], function () {
        filters.country[c.id] = !filters.country[c.id];
        refresh();
      }, { cls: ' flag-chip', before: flagImg(c.id) }));
    });
    host.appendChild(countryRow);

    var agencyRow = MD.el('div', { class: 'm-filter-row' }, [MD.el('span', { class: 'lab', text: 'Agency' })]);
    uniqueAgencies(data.missions).forEach(function (a) {
      agencyRow.appendChild(chip(a, !!filters.agency[a], function () {
        filters.agency[a] = !filters.agency[a];
        refresh();
      }));
    });
    host.appendChild(agencyRow);

    var typeRow = MD.el('div', { class: 'm-filter-row' }, [MD.el('span', { class: 'lab', text: 'Type' })]);
    (data.types || []).forEach(function (t) {
      if (!data.missions.some(function (m) { return m.type === t.id; })) return;
      typeRow.appendChild(chip(t.label, !!filters.type[t.id], function () {
        filters.type[t.id] = !filters.type[t.id];
        refresh();
      }, { swatch: typeColor(t.id) }));
    });
    host.appendChild(typeRow);

    var statusRow = MD.el('div', { class: 'm-filter-row' }, [MD.el('span', { class: 'lab', text: 'Status' })]);
    (data.statuses || []).forEach(function (s) {
      if (!data.missions.some(function (m) { return m.status === s.id; })) return;
      statusRow.appendChild(chip(s.label, !!filters.status[s.id], function () {
        filters.status[s.id] = !filters.status[s.id];
        refresh();
      }));
    });
    host.appendChild(statusRow);
  }

  function whenText(obj, fallback) {
    if (!obj || !obj.label) return fallback || 'Not announced';
    return obj.label;
  }

  function renderTimeline() {
    var host = $('m-timeline');
    host.innerHTML = '';
    var tl = MD.el('div', { class: 'tl', role: 'img', 'aria-label': 'Timeline of Mars missions from 2025 to 2033' });

    var wins = MD.el('div', { class: 'tl-windows' });
    (data.windows || []).forEach(function (w) {
      var a = yearPos(w.start);
      var b = yearPos(w.end);
      if (a == null || b == null) return;
      var el = MD.el('div', { class: 'tl-win' }, [MD.el('span', { text: w.label })]);
      el.style.left = clampPct(a) + '%';
      el.style.width = Math.max(1, clampPct(b) - clampPct(a)) + '%';
      wins.appendChild(el);
    });
    tl.appendChild(wins);

    var years = MD.el('div', { class: 'tl-years' });
    for (var y = START; y < END; y++) {
      var ye = MD.el('div', { class: 'tl-year', text: String(y) });
      ye.style.left = yearPos(y) + '%';
      years.appendChild(ye);
    }
    tl.appendChild(years);

    var axis = MD.el('div', { class: 'tl-axis' });
    var today = yearPos(data.as_of);
    if (today != null) {
      var mark = MD.el('div', { class: 'tl-today' }, [MD.el('span', { text: 'Today' })]);
      mark.style.left = clampPct(today) + '%';
      mark.setAttribute('title', 'As of ' + data.as_of_label);
      axis.appendChild(mark);
    }
    tl.appendChild(axis);

    var rows = MD.el('div', { class: 'tl-rows' });
    visibleMissions().forEach(function (m) {
      var row = MD.el('a', { class: 'tl-row' + (m.status === 'cancelled' ? ' is-cancelled' : ''), href: '#mission-' + m.id });
      row.style.setProperty('--mc', typeColor(m.type));
      var flags = MD.el('span', { class: 'tl-flags' });
      (m.countries || []).forEach(function (c) { var img = flagImg(c); if (img) flags.appendChild(img); });
      row.appendChild(MD.el('div', { class: 'tl-label' }, [flags, MD.el('span', { class: 'name', text: m.short_name || m.name })]));

      var track = MD.el('div', { class: 'tl-track' });
      if (m.bar_start && m.bar_end) {
        var s = yearPos(m.bar_start);
        var e = yearPos(m.bar_end);
        if (s != null && e != null) {
          var bar = MD.el('div', { class: 'tl-bar' + (m.launch && m.launch.uncertain ? ' ghost' : '') });
          var left = clampPct(Math.min(s, e));
          var width = Math.max(0.7, clampPct(Math.max(s, e)) - left);
          bar.style.left = left + '%';
          bar.style.width = width + '%';
          track.appendChild(bar);
        }
      } else if (m.launch && (m.launch.date || m.launch.year) && m.status !== 'cancelled') {
        var x = yearPos(m.launch.date || m.launch.year);
        if (x != null) {
          var tick = MD.el('div', { class: 'tl-bar' });
          tick.style.left = clampPct(x) + '%';
          tick.style.width = '8px';
          track.appendChild(tick);
        }
      }
      row.appendChild(track);
      row.appendChild(MD.el('div', { class: 'tl-end' }, [
        MD.el('span', { class: 'pill tl-status ' + m.status, text: statusById(m.status).label })
      ]));
      rows.appendChild(row);
    });
    tl.appendChild(rows);
    host.appendChild(tl);
  }

  function fact(term, value, uncertain) {
    var dd = MD.el('dd', { class: uncertain ? 'maybe' : null });
    dd.textContent = value;
    if (uncertain) dd.appendChild(document.createTextNode(' (uncertain)'));
    return MD.el('div', {}, [MD.el('dt', { text: term }), dd]);
  }

  function renderCards() {
    var host = $('m-cards');
    host.innerHTML = '';
    visibleMissions().forEach(function (m) {
      var card = MD.el('article', { class: 'm-card', id: 'mission-' + m.id, style: '--mc:' + typeColor(m.type) });
      var flags = MD.el('span', { class: 'tl-flags' });
      (m.countries || []).forEach(function (c) {
        var img = flagImg(c);
        if (img) { img.setAttribute('alt', countryById(c).name); flags.appendChild(img); }
      });
      var pills = MD.el('div', { style: 'display:flex;gap:.35rem;flex-wrap:wrap;justify-content:flex-end' }, [
        MD.el('span', { class: 'pill type', text: typeById(m.type).label }),
        MD.el('span', { class: 'pill ' + m.status, text: statusById(m.status).label })
      ]);
      card.appendChild(MD.el('div', { class: 'm-card-top' }, [
        MD.el('div', {}, [flags, MD.el('h2', { text: m.name }), MD.el('p', { class: 'sub', text: m.subtitle || (m.agencies || []).join(' · ') })]),
        pills
      ]));
      card.appendChild(MD.el('p', { class: 'goal', text: m.goal }));
      var meta = MD.el('dl', { class: 'm-meta' });
      meta.appendChild(fact('Agency', (m.agencies || []).join(', ')));
      meta.appendChild(fact('Launch', whenText(m.launch), !!(m.launch && m.launch.uncertain)));
      meta.appendChild(fact('Arrival', whenText(m.arrival, 'Not announced'), !!(m.arrival && m.arrival.uncertain)));
      if (m.return_to_earth) meta.appendChild(fact('Return to Earth', whenText(m.return_to_earth), !!m.return_to_earth.uncertain));
      card.appendChild(meta);
      if (m.launch && m.launch.note) card.appendChild(MD.el('p', { class: 'notes', text: m.launch.note }));
      if (m.arrival && m.arrival.note) card.appendChild(MD.el('p', { class: 'notes', text: m.arrival.note }));
      if (m.return_to_earth && m.return_to_earth.note) card.appendChild(MD.el('p', { class: 'notes', text: m.return_to_earth.note }));
      if (m.notes) card.appendChild(MD.el('p', { class: 'notes', text: m.notes }));
      if (m.sources && m.sources.length) {
        var ol = MD.el('ol');
        m.sources.forEach(function (s) {
          ol.appendChild(MD.el('li', {}, [MD.el('a', { href: s.url, rel: 'noopener', text: s.title })]));
        });
        card.appendChild(MD.el('div', { class: 'm-sources' }, [MD.el('p', { class: 'sub', text: 'Sources' }), ol]));
      }
      host.appendChild(MD.reveal(card));
    });
  }

  function visibleMissions() {
    return data.missions.filter(matches);
  }

  function refresh() {
    renderFilters();
    renderTimeline();
    renderCards();
    var n = visibleMissions().length;
    var total = data.missions.length;
    $('m-count').textContent = n === total ? (n + ' missions') : (n + ' of ' + total + ' missions');
    var empty = $('m-empty');
    if (empty) empty.classList.toggle('show', n === 0);
  }

  function renderIntro() {
    $('m-asof').textContent = 'As of ' + data.as_of_label;
    $('m-lede').textContent = data.intro;
    var win = $('m-windows');
    win.innerHTML = '';
    (data.windows || []).forEach(function (w) {
      win.appendChild(MD.el('li', {}, [
        MD.el('strong', { text: w.label + '. ' }),
        document.createTextNode(w.note)
      ]));
    });
    var cred = $('m-excluded');
    if (cred) {
      cred.innerHTML = '';
      (data.excluded || []).forEach(function (t) {
        cred.appendChild(MD.el('li', { text: t }));
      });
    }
  }

  function load() {
    MDUI.skeleton($('m-cards'), { tiles: 4, label: 'Loading missions' });
    MD.fetchJSON('data/missions.json').then(function (json) {
      data = json;
      MDUI.done($('m-cards'));
      renderIntro();
      refresh();
    }).catch(function (err) {
      $('m-count').textContent = '';
      MDUI.error($('m-cards'), 'The missions list could not be loaded (' + String(err && err.message || err) + ').', load, 'Missions unavailable');
    });
  }
  load();
})();
