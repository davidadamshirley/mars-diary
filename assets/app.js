/* Mars Diary home: diary cards, filters, per-sol view. State lives in the URL. */
(function () {
  'use strict';
  var el = MD.el, $ = function (id) { return document.getElementById(id); };
  var manifest, latest, state, solCache = {};

  function readState() {
    var p = new URLSearchParams(location.search);
    var s = { rover: p.get('rover') || '', camera: p.get('camera') || '', min: p.get('min') || '', max: p.get('max') || '' };
    if (p.get('sol')) { s.min = s.max = p.get('sol'); }
    if (!MD.ROVER_NAMES[s.rover]) s.rover = '';
    return s;
  }
  function writeState(push) {
    var p = new URLSearchParams();
    ['rover', 'camera', 'min', 'max'].forEach(function (k) { if (state[k] !== '' && state[k] != null) p.set(k, state[k]); });
    var url = location.pathname.split('/').pop() + (p.toString() ? '?' + p.toString() : '');
    (push ? history.pushState : history.replaceState).call(history, null, '', url || 'index.html');
  }
  function num(v) { var n = parseInt(v, 10); return isNaN(n) ? null : n; }
  function inRange(sol) {
    var a = num(state.min), b = num(state.max);
    return (a === null || sol >= a) && (b === null || sol <= b);
  }
  function rovers() { return state.rover ? [state.rover] : Object.keys(MD.ROVER_NAMES); }

  function syncControls() {
    $('f-rover').value = state.rover;
    $('f-min').value = state.min; $('f-max').value = state.max;
    var sel = $('f-camera'), cams = {};
    rovers().forEach(function (r) { manifest.rovers[r].cameras.forEach(function (c) { cams[c.name] = cams[c.name] || []; cams[c.name].push(c.code); }); });
    sel.innerHTML = '';
    sel.appendChild(el('option', { value: '', text: 'All cameras' }));
    Object.keys(cams).sort().forEach(function (name) {
      sel.appendChild(el('option', { value: cams[name].join(','), text: name }));
    });
    var wanted = state.camera;
    if (wanted && !Array.prototype.some.call(sel.options, function (o) { return o.value === wanted; })) {
      sel.appendChild(el('option', { value: wanted, text: wanted.split(',')[0].replace(/_/g, ' ') }));
    }
    sel.value = wanted;
  }
  function cameraSet() { return state.camera ? new Set(state.camera.split(',')) : null; }

  /* ---------------------------------------------------------------- diary */
  function cardFromSolDoc(doc) {
    var cams = {}; doc.images.forEach(function (i) { cams[i.camera] = (cams[i.camera] || 0) + 1; });
    var imgs = doc.images.slice().sort(function (a, b) { return (!!b.description) - (!!a.description); }), seen = {}, strip = [];
    imgs.forEach(function (i) { if (!seen[i.camera] && strip.length < 6) { seen[i.camera] = 1; strip.push(i); } });
    return { rover: doc.rover, sol: doc.sol, earth_date: doc.earth_date, count: doc.images.length,
      described: doc.images.filter(function (i) { return i.description; }).length, cameras: cams, summary: doc.summary,
      strip: strip.map(function (i) { return { id: i.id, thumb: i.thumb, alt: i.description ? i.description.text : 'Raw image from ' + i.camera }; }) };
  }
  function getSol(rover, sol) {
    var k = rover + '/' + sol;
    if (!solCache[k]) solCache[k] = MD.fetchJSON('data/sols/' + rover + '/' + sol + '.json');
    return solCache[k];
  }
  function allCards(rover) {
    var byLatest = {};
    (latest.rovers[rover] || []).forEach(function (c) { byLatest[c.sol] = c; });
    var cams = cameraSet();
    return manifest.rovers[rover].sols.filter(function (s) {
      if (!inRange(s.sol)) return false;
      if (cams && !Object.keys(s.cameras).some(function (c) { return cams.has(c); })) return false;
      return true;
    }).map(function (s) { return { meta: s, card: byLatest[s.sol] || null }; });
  }

  function metaLine(rover, sol, date) {
    return [MD.ROVER_NAMES[rover], 'Sol ' + sol, MD.formatDate(date)].filter(Boolean).join(' \u00b7 ');
  }
  function renderCard(c) {
    var href = 'index.html?rover=' + c.rover + '&sol=' + c.sol;
    var art = el('article', { class: 'sol', 'aria-labelledby': 'h-' + c.rover + '-' + c.sol });
    var head = el('header', { class: 'sol-head' }, [
      el('h3', { id: 'h-' + c.rover + '-' + c.sol }, [el('a', { href: href, text: metaLine(c.rover, c.sol, c.earth_date) })]),
      el('p', { class: 'counts' }, [el('span', { class: 'pill pill-' + c.rover, text: MD.ROVER_NAMES[c.rover] }), ' ' + c.count + (c.count === 1 ? ' image' : ' images') + ' \u00b7 ' + c.described + ' described'])]);
    art.appendChild(head);
    if (c.summary && c.summary.text) {
      art.appendChild(el('p', { class: 'summary', text: c.summary.text }));
      art.appendChild(el('p', { class: 'prov' }, [el('span', { class: 'badge badge-' + (c.summary.source === 'sample' ? 'sample' : 'ai'), text: c.summary.source === 'sample' ? 'Sample summary' : 'Summary by Grok' })]));
    }
    var strip = el('div', { class: 'tiles' });
    c.strip.forEach(function (s) {
      strip.appendChild(el('a', { href: MD.imageHref(s.id), class: 'tile' }, [MD.lazyImg(s.thumb, s.alt)]));
    });
    art.appendChild(strip);
    var chips = el('ul', { class: 'chips', 'aria-label': 'Cameras used' });
    Object.keys(c.cameras).forEach(function (code) { chips.appendChild(el('li', { text: MD.cameraName(manifest, c.rover, code) })); });
    art.appendChild(chips);
    art.appendChild(el('p', { class: 'more-link' }, [el('a', { class: 'btn ghost', href: href, text: 'All images from this sol' })]));
    return MD.reveal(art);
  }

  function renderDiary() {
    var root = $('content'); root.innerHTML = '';
    var total = 0;
    rovers().forEach(function (rover) {
      var list = allCards(rover);
      total += list.length;
      var sec = el('section', { class: 'rover-section', 'aria-labelledby': 'sec-' + rover });
      var r = manifest.rovers[rover];
      sec.appendChild(el('h2', { id: 'sec-' + rover, text: r.name }));
      sec.appendChild(el('p', { class: 'muted spec', text: r.mission + ' \u00b7 ' + r.total + ' images saved \u00b7 ' + r.described + ' described' }));
      var grid = el('div', { class: 'sols' }); sec.appendChild(grid);
      var shown = 0, btn = el('button', { type: 'button', class: 'btn ghost more', text: 'Load older sols' });
      function more() {
        var batch = list.slice(shown, shown + 6); shown += batch.length;
        batch.forEach(function (it) {
          if (it.card) { grid.appendChild(renderCard(it.card)); return; }
          var ph = el('div', { class: 'sol' }); MDUI.skeleton(ph, { lines: 3, tiles: 3, label: 'Loading Sol ' + it.meta.sol }); grid.appendChild(ph);
          (function load() {
            delete solCache[rover + '/' + it.meta.sol];
            getSol(rover, it.meta.sol).then(function (doc) { grid.replaceChild(renderCard(cardFromSolDoc(doc)), ph); })
              .catch(function () { MDUI.error(ph, 'Sol ' + it.meta.sol + ' could not be loaded. Check your connection and try again.', function () { MDUI.skeleton(ph, { lines: 3, tiles: 3, label: 'Loading Sol ' + it.meta.sol }); load(); }); });
          })();
        });
        btn.hidden = shown >= list.length;
      }
      if (!list.length) { var em = el('div'); sec.appendChild(em); MDUI.empty(em, 'No sols for this rover match the filters. Clear the filters to see every sol.', 'No sols found'); }
      sec.appendChild(btn); btn.addEventListener('click', more); more();
      root.appendChild(sec);
    });
    $('status').textContent = total + ' diary entr' + (total === 1 ? 'y' : 'ies');
  }

  /* ------------------------------------------------------------ sol detail */
  function renderSol() {
    var rover = state.rover || (function () { // find rover that has this sol
      var n = num(state.min); return Object.keys(MD.ROVER_NAMES).filter(function (r) { return manifest.rovers[r].sols.some(function (s) { return s.sol === n; }); })[0];
    })();
    var root = $('content'); root.innerHTML = '';
    if (!rover) { renderDiary(); return; }
    var sol = num(state.min);
    MDUI.skeleton(root, { lines: 2, tiles: 6, label: 'Loading Sol ' + sol });
    delete solCache[rover + '/' + sol];
    getSol(rover, sol).then(function (doc) {
      MDUI.done(root);
      root.innerHTML = '';
      var cams = cameraSet();
      var imgs = doc.images.filter(function (i) { return !cams || cams.has(i.camera); });
      root.appendChild(el('h2', { class: 'sol-title', text: metaLine(rover, sol, doc.earth_date) }));
      if (doc.summary && doc.summary.text) {
        root.appendChild(el('p', { class: 'summary big', text: doc.summary.text }));
        root.appendChild(el('p', { class: 'prov' }, [el('span', { class: 'badge badge-' + (doc.summary.source === 'sample' ? 'sample' : 'ai'), text: doc.summary.source === 'sample' ? 'Sample summary' : 'Summary by Grok' })]));
      }
      var grid = el('div', { class: 'grid' }); root.appendChild(grid);
      imgs.forEach(function (i) { grid.appendChild(imageCard({ i: i.id, s: i.sol, c: i.camera, u: i.thumb, d: i.description ? i.description.text : '', g: i.description ? i.description.tags : [], sample: i.description && i.description.source === 'sample', pending: !i.description }, rover)); });
      $('status').textContent = imgs.length + ' images from Sol ' + sol;
    }).catch(function (e) {
      if (/HTTP 404/.test(String(e && e.message))) MDUI.empty(root, 'No saved images for Sol ' + sol + ' yet. Pick another sol or clear the filters.', 'Nothing here yet');
      else MDUI.error(root, 'Sol ' + sol + ' could not be loaded. Check your connection and try again.', renderSol);
    });
  }

  /* ------------------------------------------------------------ image card */
  function imageCard(d, rover) {
    var a = el('a', { class: 'result', href: MD.imageHref(d.i) });
    var fig = el('figure', {}, [el('div', { class: 'tile' }, [MD.lazyImg(d.u, d.d || ('Raw image from ' + MD.cameraName(manifest, rover, d.c)))])]);
    var cap = el('figcaption', {});
    cap.appendChild(el('div', { class: 'meta', text: MD.ROVER_NAMES[rover] + ' \u00b7 Sol ' + d.s + ' \u00b7 ' + MD.cameraName(manifest, rover, d.c) }));
    if (d.d) cap.appendChild(el('p', { text: d.d.length > 170 ? d.d.slice(0, 167).replace(/\s+\S*$/, '') + '\u2026' : d.d }));
    else cap.appendChild(el('p', { class: 'muted', text: 'Awaiting description' }));
    if (d.sample || d.p) cap.appendChild(el('span', { class: 'badge badge-sample', text: 'Sample' }));
    fig.appendChild(cap); a.appendChild(fig);
    return MD.reveal(a);
  }

  function render() {
    syncControls();
    var solView = state.min !== '' && state.min === state.max;
    document.querySelector('.hero').classList.toggle('compact', solView);
    if (solView) renderSol();
    else renderDiary();
  }
  function apply(push) {
    writeState(push); render();
    if (push && (state.min !== '' || state.rover || state.camera)) {
      var f = $('filters'); if (f && f.scrollIntoView) f.scrollIntoView({ behavior: 'auto', block: 'start' });
    }
  }

  function init() {
    state = readState();
    $('f-rover').addEventListener('change', function () { state.rover = this.value; state.camera = ''; apply(true); });
    $('f-camera').addEventListener('change', function () { state.camera = this.value; apply(true); });
    ['f-min', 'f-max'].forEach(function (id) {
      $(id).addEventListener('change', function () { state.min = $('f-min').value; state.max = $('f-max').value; apply(true); });
    });
    $('f-clear').addEventListener('click', function () { state = { rover: '', camera: '', min: '', max: '' }; apply(true); });
    window.addEventListener('popstate', function () { state = readState(); render(); });
    render();
  }

  function boot() {
    MDUI.skeleton($('content'), { lines: 3, tiles: 6, label: 'Loading the diary' });
    Promise.all([MD.fetchJSON('data/index/manifest.json'), MD.fetchJSON('data/index/latest.json')]).then(function (r) {
      manifest = r[0]; latest = r[1];
      MD.sampleBanner(manifest);
      MDUI.done($('content'));
      init();
    }).catch(function (e) {
      MDUI.error($('content'), 'The diary index could not be loaded (' + e.message + '). If you opened this file directly, serve it with: python3 -m http.server', boot, 'Diary unavailable');
    });
  }
  boot();
})();
