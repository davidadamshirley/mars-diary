/* Shared site navigation: hamburger at <=1200px and dropdown groups on wide screens.
   Markup is written by scripts/sync_nav.py. Without this script the groups are plain link rows (see nav.css). */
(function () {
  'use strict';
  document.documentElement.classList.add('js');
  var btn = document.querySelector('.nav-toggle'), nav = document.getElementById('site-nav');
  if (!btn || !nav) return;
  var host = btn.parentNode, mq = window.matchMedia('(max-width: 1200px)');
  var groups = [].slice.call(nav.querySelectorAll('.nav-group'));

  function setMenu(open) {
    host.classList.toggle('nav-open', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }
  function setGroup(g, open) {
    var b = g.querySelector('.nav-group-btn');
    g.classList.toggle('open', open);
    b.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function closeGroups(except) { groups.forEach(function (g) { if (g !== except) setGroup(g, false); }); }
  function links(g) { return [].slice.call(g.querySelectorAll('.nav-panel a')); }

  btn.addEventListener('click', function () { setMenu(btn.getAttribute('aria-expanded') !== 'true'); });

  groups.forEach(function (g) {
    var b = g.querySelector('.nav-group-btn');
    b.addEventListener('click', function () {
      var open = b.getAttribute('aria-expanded') !== 'true';
      closeGroups(g); setGroup(g, open);
    });
    b.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); closeGroups(g); setGroup(g, true); links(g)[0].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); closeGroups(g); setGroup(g, true); var l = links(g); l[l.length - 1].focus(); }
    });
    g.addEventListener('keydown', function (e) {
      var l = links(g), i = l.indexOf(document.activeElement);
      if (e.key === 'Escape' && g.classList.contains('open')) { e.stopPropagation(); setGroup(g, false); b.focus(); }
      else if (i === -1) return;
      else if (e.key === 'ArrowDown') { e.preventDefault(); l[(i + 1) % l.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); l[(i - 1 + l.length) % l.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); l[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); l[l.length - 1].focus(); }
    });
    g.addEventListener('focusout', function (e) {
      if (e.relatedTarget && !g.contains(e.relatedTarget)) setGroup(g, false);
    });
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') { setMenu(false); btn.focus(); }
  });
  document.addEventListener('click', function (e) {
    if (btn.getAttribute('aria-expanded') === 'true' && !host.contains(e.target)) setMenu(false);
    if (!nav.contains(e.target)) closeGroups(null);
  });
  nav.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a')) { setMenu(false); closeGroups(null); } });
  (mq.addEventListener ? mq.addEventListener.bind(mq, 'change') : mq.addListener.bind(mq))(function () { setMenu(false); closeGroups(null); });
  setMenu(false);
})();
