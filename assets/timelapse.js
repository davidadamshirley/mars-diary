/* Timelapse grid. Reads assets/timelapse/manifest.json (written by scripts/make_timelapse.py).
   Desktop: a clip plays muted while it is on screen and hovered/focused, and tapping toggles it.
   Touch / reduced motion: nothing autoplays; tap the clip to play or pause. */
(function () {
  'use strict';
  var el = MD.el, $ = function (id) { return document.getElementById(id); };
  var DIR = 'assets/timelapse/';
  var canHover = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var clips = [], rover = '';

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function when(c) { return MD.formatDate ? MD.formatDate(c.date) : c.date; }

  function setPlaying(card, video, on) {
    card.classList.toggle('playing', on);
    card.querySelector('.tl-media').setAttribute('aria-label', (on ? 'Pause' : 'Play') + ' timelapse, ' + card.dataset.label);
    if (on) { var p = video.play(); if (p && p.catch) p.catch(function () { card.classList.remove('playing'); }); }
    else video.pause();
  }

  function card(c) {
    var label = MD.ROVER_NAMES[c.rover] + ' sol ' + c.sol;
    var video = el('video', { muted: true, loop: true, playsinline: true, preload: 'none', poster: DIR + c.poster, 'aria-hidden': 'true', tabindex: '-1' });
    video.muted = true;
    if (c.frame_size) { var wh = c.frame_size.split('x'); video.style.setProperty('--ar', wh[0] + ' / ' + wh[1]); }
    video.appendChild(el('source', { src: DIR + c.mp4, type: 'video/mp4' }));
    video.appendChild(el('img', { src: DIR + c.webp, alt: '' })); // fallback for browsers without <video>
    var btn = el('button', { type: 'button', class: 'tl-media', 'aria-label': 'Play timelapse, ' + label }, [
      video, el('span', { class: 'tl-play', 'aria-hidden': 'true' }), el('span', { class: 'tl-tag', text: c.frames + ' frames' })
    ]);
    var links = el('p', { class: 'tl-links' });
    if (c.archive_url) links.appendChild(el('a', { href: c.archive_url, text: 'Photos from sol ' + c.sol }));
    if (c.nasa_url) links.appendChild(el('a', { href: c.nasa_url, rel: 'noopener', text: 'First frame on NASA' }));
    links.appendChild(el('a', { href: DIR + c.mp4, text: 'MP4 (' + (c.bytes.mp4 / 1048576).toFixed(1) + ' MB)' }));
    var meta = [MD.ROVER_NAMES[c.rover], 'Sol ' + c.sol, when(c), c.frames + ' frames', c.camera_label].join(' \u00b7 ');
    var fig = el('figure', { class: 'tl-card', 'data-label': label, 'data-rover': c.rover }, [
      btn,
      el('figcaption', {}, [
        el('h2', { text: label }),
        el('p', { class: 'meta', text: meta }),
        el('p', { class: 'cap', text: c.caption }),
        links
      ])
    ]);
    btn.addEventListener('click', function () { setPlaying(fig, video, video.paused); });
    if (canHover && !reduce) {
      var visible = false, hovered = false;
      var sync = function () { setPlaying(fig, video, visible && hovered); };
      btn.addEventListener('mouseenter', function () { hovered = true; sync(); });
      btn.addEventListener('mouseleave', function () { hovered = false; sync(); });
      btn.addEventListener('focus', function () { hovered = true; sync(); });
      btn.addEventListener('blur', function () { hovered = false; sync(); });
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(function (es) { visible = es[0].isIntersecting; sync(); }, { threshold: 0.5 }).observe(btn);
      } else visible = true;
    }
    video.addEventListener('pause', function () { fig.classList.remove('playing'); });
    video.addEventListener('play', function () { fig.classList.add('playing'); });
    return fig;
  }

  function render() {
    var grid = $('tl-grid');
    var list = clips.filter(function (c) { return !rover || c.rover === rover; });
    grid.innerHTML = '';
    list.forEach(function (c) { grid.appendChild(card(c)); });
    $('tl-status').textContent = list.length + (list.length === 1 ? ' clip' : ' clips');
    Array.prototype.forEach.call(document.querySelectorAll('#tl-filter button'), function (b) {
      b.setAttribute('aria-pressed', b.dataset.rover === rover ? 'true' : 'false');
    });
  }

  function load() {
    MDUI.skeleton($('tl-grid'), { tiles: 6, label: 'Loading the clips' });
    MD.fetchJSON(DIR + 'manifest.json').then(function (m) {
      clips = (m.clips || []).slice().sort(function (a, b) { return a.start_utc < b.start_utc ? 1 : -1; });
      if (!clips.length) { MDUI.empty($('tl-grid'), 'No timelapse clips have been made yet. New clips appear here after the next daily batch.', 'No clips yet'); return; }
      MDUI.done($('tl-grid'));
      var f = $('tl-filter'); f.hidden = false;
      f.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { rover = b.dataset.rover; render(); } });
      render();
    }).catch(function () { MDUI.error($('tl-grid'), 'The clips could not be loaded. Check your connection and try again.', load, 'Clips unavailable'); });
  }
  MD.footer();
  load();
})();
