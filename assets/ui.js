/* Shared UI helpers: scroll reveal, loading skeletons, empty and error states.
   Loaded on every page right after the footer (before the page scripts), no dependencies. Exposes window.MDUI. */
(function (root) {
  'use strict';
  var MDUI = {};
  var reduce = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /* ---- scroll reveal: fade/slide in once. Class is removed after the transition so hover effects keep working. */
  var io = (!reduce && 'IntersectionObserver' in root) ? new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      var n = en.target;
      io.unobserve(n);
      n.classList.add('in');
      var done = function () { n.classList.remove('reveal', 'in'); n.style.removeProperty('--reveal-delay'); };
      n.addEventListener('transitionend', function f(ev) { if (ev.target === n && ev.propertyName === 'opacity') { n.removeEventListener('transitionend', f); done(); } });
      setTimeout(done, 1800);
    });
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.04 }) : null;

  /* nodes: an element, array or NodeList. Siblings in one call get a small stagger (max 6 steps). */
  MDUI.reveal = function (nodes) {
    var list = nodes && nodes.nodeType ? [nodes] : [].slice.call(nodes || []);
    list.forEach(function (n, i) {
      if (!n || n.classList.contains('reveal')) return;
      n.classList.add('reveal');
      if (!io) { n.classList.add('in'); return; }
      n.style.setProperty('--reveal-delay', (Math.min(i, 6) * 0.06).toFixed(2) + 's');
      io.observe(n);
    });
    return nodes;
  };

  /* ---- loading skeletons. host gets aria-busy; use MDUI.done(host) or a state call to clear it. */
  MDUI.skeleton = function (host, opts) {
    opts = opts || {};
    host.textContent = '';
    host.setAttribute('aria-busy', 'true');
    var wrap = el('div', 'sk-wrap'); wrap.setAttribute('aria-hidden', 'true');
    if (opts.tiles) {
      var g = el('div', 'sk-grid');
      for (var i = 0; i < opts.tiles; i++) g.appendChild(el('div', 'skeleton sk-tile'));
      wrap.appendChild(g);
    }
    if (opts.block) wrap.appendChild(el('div', 'skeleton sk-block'));
    for (var j = 0; j < (opts.lines || 0); j++) wrap.appendChild(el('div', 'skeleton sk-line' + (j % 3 === 2 ? ' short' : '')));
    host.appendChild(wrap);
    if (opts.label) { var s = el('span', 'sr-only', opts.label); host.appendChild(s); }
    return host;
  };
  MDUI.done = function (host) { host.removeAttribute('aria-busy'); return host; };

  /* ---- empty and error states */
  MDUI.empty = function (host, text, title) {
    host.textContent = ''; MDUI.done(host);
    var b = el('div', 'state-box empty');
    b.setAttribute('role', 'status');
    if (title) b.appendChild(el('p', 'state-title', title));
    b.appendChild(el('p', null, text));
    host.appendChild(b);
    return b;
  };
  /* onRetry: when given, a Retry button is shown; it re-runs the loader and the box is replaced by its own result. */
  MDUI.error = function (host, text, onRetry, title) {
    host.textContent = ''; MDUI.done(host);
    var b = el('div', 'state-box error');
    b.setAttribute('role', 'alert');
    b.appendChild(el('p', 'state-title', title || 'Could not load this'));
    b.appendChild(el('p', null, text));
    if (onRetry) {
      var btn = el('button', 'btn retry', 'Retry'); btn.type = 'button';
      btn.addEventListener('click', function () { btn.disabled = true; btn.textContent = 'Retrying…'; onRetry(); });
      b.appendChild(btn);
    }
    host.appendChild(b);
    return b;
  };

  /* Adds a Retry button after an inline message (for pages that show errors in their own markup). */
  MDUI.retry = function (host, fn) {
    var old = host.parentNode.querySelector('.retry-row[data-for="' + (host.id || '') + '"]');
    if (old) old.remove();
    var row = el('p', 'retry-row'); row.setAttribute('data-for', host.id || '');
    var btn = el('button', 'btn retry', 'Retry'); btn.type = 'button';
    btn.addEventListener('click', function () { row.remove(); fn(); });
    row.appendChild(btn);
    host.parentNode.insertBefore(row, host.nextSibling);
    return row;
  };

  /* ---- static pages: reveal the main blocks as they scroll into view */
  var AUTO = ['.page-head', '.sci .cards > *', '.sci main > section', '.plan-cards > li', '.prose > h2', '.rv-rover', '.dy .sol', '.dy .entry', '.hover-card', '.sci .callout'];
  function auto() { if (!reduce) MDUI.reveal(document.querySelectorAll(AUTO.join(','))); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto); else auto();

  root.MDUI = MDUI;
})(window);
