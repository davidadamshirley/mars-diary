/* /soundscape.html: a continuous drift through today's described photos. */
(function () {
  'use strict';
  var MD = window.MD, el = MD.el, UI = window.MDSoundUI, S = window.MDSound;
  var $ = function (id) { return document.getElementById(id); };
  MD.footer();

  var state = { items: [], all: [], data: null, player: null, shown: -1, front: 'a', stopViz: null, started: false, paused: false };
  var list = $('ss-list');

  function interleave(groups) {
    var out = [], i = 0, more = true;
    while (more) { more = false; groups.forEach(function (g) { if (i < g.length) { out.push(g[i]); more = true; } }); i++; }
    return out;
  }

  /** The newest described photos, a few sols per rover, in a stable order for the day. */
  function loadPlaylist() {
    return Promise.all([MD.fetchJSON('data/index/manifest.json'), UI.loadData()]).then(function (r) {
      var manifest = r[0]; state.data = r[1];
      var jobs = [];
      Object.keys(manifest.rovers).forEach(function (rover) {
        var sols = manifest.rovers[rover].sols.filter(function (s) { return s.described > 0; }).slice(0, 4);
        sols.forEach(function (s) { jobs.push(MD.fetchJSON('data/sols/' + rover + '/' + s.sol + '.json').catch(function () { return null; })); });
      });
      return Promise.all(jobs).then(function (docs) {
        var byRover = {};
        docs.filter(Boolean).forEach(function (d) {
          d.images.forEach(function (im) { if (im.description && !im.id.match(/undefined/)) (byRover[im.rover] = byRover[im.rover] || []).push(im); });
        });
        var day = new Date().toISOString().slice(0, 10);
        var groups = Object.keys(byRover).sort().map(function (k) {
          return byRover[k].map(function (im) { return { im: im, k: S.hash32(day + im.id) }; })
            .sort(function (a, b) { return a.k - b.k; }).slice(0, 14).map(function (x) { return x.im; });
        });
        state.all = interleave(groups);
        return state.all;
      });
    });
  }

  function applyFilter() {
    var rover = $('ss-rover').value;
    state.items = state.all.filter(function (im) { return !rover || im.rover === rover; })
      .map(function (im) { return UI.itemFor(im, state.data); });
    list.innerHTML = '';
    state.items.forEach(function (it, i) {
      var im = it.image;
      var b = el('button', { type: 'button', 'aria-label': 'Play ' + MD.ROVER_NAMES[im.rover] + ' sol ' + im.sol + ': ' + (im.description.text || '').slice(0, 80), 'data-i': String(i) }, [
        MD.lazyImg(im.thumb || im.image, '', ''), el('span', { class: 'lab', text: MD.ROVER_NAMES[im.rover] + ' · ' + im.sol })]);
      b.addEventListener('click', function () { playFrom(i); });
      list.appendChild(el('li', {}, [b]));
    });
    $('ss-q-note').textContent = state.items.length
      ? state.items.length + ' described photos from the latest sols, in a drift that is the same all day. Tap one to start there.'
      : 'No described photos yet.';
  }

  function ensurePlayer() {
    if (state.player) return state.player;
    state.player = new S.Player({
      mars: $('ss-mars').checked, real: $('ss-real').checked, volume: +$('ss-volume').value,
      realClips: state.data.clips, crossfade: 5,
      onScene: showScene, onEnd: function () { $('ss-play').textContent = 'Play'; }
    });
    return state.player;
  }

  function showScene(item, plan, info) {
    var im = item.image, d = im.description;
    var delay = info.startsIn * 1000 + 150;
    window.setTimeout(function () {
      state.shown = info.index;
      var cur = state.front === 'a' ? 'b' : 'a', next = $('ss-img-' + cur), old = $('ss-img-' + state.front);
      next.onload = function () { next.classList.add('on'); old.classList.remove('on'); state.front = cur; };
      next.alt = d.text;
      next.src = MD.safeUrl(im.image_large || im.image);
      $('ss-meta').textContent = [MD.ROVER_NAMES[im.rover], 'Sol ' + im.sol, MD.formatDate(im.earth_date)].join(' · ');
      $('ss-kind').textContent = info.real ? 'Generated from this photo, blended with a REAL NASA recording' : 'Generated from this photo · not a recording';
      $('ss-desc').textContent = d.text; $('ss-desc').classList.remove('muted');
      $('ss-prov').textContent = MD.provenance(d).text;
      var link = $('ss-link'); link.innerHTML = '';
      link.appendChild(el('a', { class: 'btn ghost', href: MD.imageHref(im.id), text: 'Open image page' }));
      UI.renderLayers($('ss-layers'), plan, info.real, state.data.clips);
      $('ss-wind').textContent = UI.windLine(plan);
      Array.prototype.forEach.call(list.querySelectorAll('button'), function (b) {
        b.setAttribute('aria-current', b.getAttribute('data-i') === String(info.index) ? 'true' : 'false');
      });
      document.title = 'Listening: ' + MD.ROVER_NAMES[im.rover] + ' sol ' + im.sol + ' | Mars Soundscape';
    }, delay);
  }

  function playFrom(i) {
    if (!state.items.length) return;
    var p = ensurePlayer();
    p.stop();
    p.init();
    p.start(state.items, i, true);
    state.started = true; state.paused = false;
    $('ss-start').hidden = true; $('ss-now').hidden = false;
    $('ss-play').disabled = false; $('ss-skip').disabled = false; $('ss-play').textContent = 'Pause';
    if (!state.stopViz) state.stopViz = UI.visualiser($('ss-viz'), function () { return p.analyser(); });
  }

  function init() {
    $('ss-start').addEventListener('click', function () { playFrom(state.startAt || 0); });
    $('ss-play').addEventListener('click', function () {
      var p = state.player; if (!p || !state.started) return;
      if (state.paused) { p.resume(); state.paused = false; $('ss-play').textContent = 'Pause'; }
      else { p.pause(); state.paused = true; $('ss-play').textContent = 'Play'; }
    });
    $('ss-skip').addEventListener('click', function () { if (state.player) state.player.skip(); });
    $('ss-volume').addEventListener('input', function (e) { if (state.player) state.player.setVolume(+e.target.value); });
    $('ss-mars').addEventListener('change', function (e) { if (state.player) state.player.setMars(e.target.checked); });
    $('ss-real').addEventListener('change', function (e) { if (state.player) state.player.setReal(e.target.checked); });
    $('ss-rover').addEventListener('change', function () {
      var was = state.started && !state.paused; applyFilter();
      if (was) playFrom(0);
    });
    document.addEventListener('visibilitychange', function () { /* keep playing in the background on purpose: it is a drift */ });
    function loadList() {
    $('ss-q-note').textContent = 'Loading photos\u2026'; $('ss-start').disabled = true;
    loadPlaylist().then(function () {
      $('ss-start').disabled = false;
      applyFilter();
      var ul = $('ss-credits');
      Object.keys(state.data.clips).forEach(function (k) {
        var c = state.data.clips[k];
        ul.appendChild(el('li', {}, [el('a', { href: c.source, rel: 'noopener', text: c.title }), ' (recorded ' + c.recorded + '). Credit: ' + c.credit + '.']));
      });
      var q = new URLSearchParams(location.search).get('id');
      if (q) { var n = state.items.map(function (x) { return x.image.id; }).indexOf(q); if (n >= 0) $('ss-start').querySelector('small').textContent = 'Starts with the photo you chose.'; state.startAt = Math.max(0, n); }
    }).catch(function () {
      $('ss-q-note').textContent = 'Could not load the photo list. Check your connection and try again.';
      $('ss-start').disabled = true;
      MDUI.retry($('ss-q-note'), loadList);
    });
    }
    loadList();
  }
  init();
})();
