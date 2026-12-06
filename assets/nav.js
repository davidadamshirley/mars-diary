/* Shared site navigation toggle (hamburger at <=1100px). Works with the markup written by scripts/sync_nav.py. */
(function () {
  'use strict';
  document.documentElement.classList.add('js');
  var btn = document.querySelector('.nav-toggle'), nav = document.getElementById('site-nav');
  if (!btn || !nav) return;
  var host = btn.parentNode, mq = window.matchMedia('(max-width: 1100px)');
  function set(open) {
    host.classList.toggle('nav-open', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }
  btn.addEventListener('click', function () { set(btn.getAttribute('aria-expanded') !== 'true'); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') { set(false); btn.focus(); }
  });
  document.addEventListener('click', function (e) {
    if (btn.getAttribute('aria-expanded') === 'true' && !host.contains(e.target)) set(false);
  });
  nav.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a')) set(false); });
  (mq.addEventListener ? mq.addEventListener.bind(mq, 'change') : mq.addListener.bind(mq))(function () { set(false); });
  set(false);
})();
