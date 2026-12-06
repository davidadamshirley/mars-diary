/* Shared helpers for Mars Diary pages. All paths are relative so the site works under /mars-diary/ and at a domain root. */
(function (root) {
  'use strict';
  var MD = {};

  MD.PROVIDER_LABELS = {
    'grok-bot': 'Described by Grok',
    'xai': 'Described by Grok (xAI API)',
    'sample': 'Sample description written for the demo \u2014 not Grok output'
  };
  MD.provenance = function (desc) {
    if (!desc) return { text: 'Awaiting description', kind: 'pending' };
    var p = desc.provider || (desc.source === 'sample' ? 'sample' : '');
    var text = desc.label || MD.PROVIDER_LABELS[p] || ('Described by ' + (p || 'an AI model'));
    return { text: text, kind: p === 'sample' ? 'sample' : 'ai' };
  };

  MD.ROVER_NAMES = { perseverance: 'Perseverance', curiosity: 'Curiosity' };

  MD.fetchJSON = function (path) {
    return fetch(path, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(path + ' → HTTP ' + r.status);
      return r.json();
    });
  };

  MD.el = function (tag, attrs, children) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'href' || k === 'src') e.setAttribute(k, MD.safeUrl(v));
      else e.setAttribute(k, v === true ? '' : v);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  };
  /* Only allow https:, relative and mailto-free URLs in attributes built from data. */
  MD.safeUrl = function (u) {
    u = String(u || '');
    if (/^https:\/\//i.test(u)) return u;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return '#';   // blocks javascript:, data:, http: etc.
    return u;                                           // relative
  };

  MD.formatDate = function (iso) {
    if (!iso) return '';
    var d = new Date(iso + 'T12:00:00Z');
    if (isNaN(d)) return iso;
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  };

  MD.parseId = function (id) {
    var m = /^([a-z]+)-(\d+)-(.+)$/.exec(id || '');
    return m ? { rover: m[1], sol: parseInt(m[2], 10), imageid: m[3] } : null;
  };
  MD.imageHref = function (id) { return 'image.html?id=' + encodeURIComponent(id); };

  MD.cameraName = function (manifest, rover, code) {
    var r = manifest && manifest.rovers[rover];
    var c = r && r.cameras.filter(function (x) { return x.code === code; })[0];
    return c ? c.name : code.replace(/_/g, ' ');
  };

  MD.provenanceBadge = function (desc) {
    var p = MD.provenance(desc);
    return MD.el('span', { class: 'badge badge-' + p.kind, title: p.text, text: p.kind === 'sample' ? 'Sample' : p.kind === 'pending' ? 'Awaiting description' : 'Described by Grok' });
  };

  MD.lazyImg = function (src, alt, cls) {
    return MD.el('img', { src: src, alt: alt, loading: 'lazy', decoding: 'async', class: cls || null, referrerpolicy: 'no-referrer' });
  };

  MD.mark = function (container, text, stemSet) {
    if (!stemSet || !root.MDSearch) { container.textContent = text; return container; }
    root.MDSearch.highlightPieces(text, stemSet).forEach(function (p) {
      container.appendChild(p.hit ? MD.el('mark', { text: p.text }) : document.createTextNode(p.text));
    });
    return container;
  };

  MD.footer = function () {
    var f = document.getElementById('site-footer');
    if (!f) return;
    f.innerHTML = '';
    f.appendChild(MD.el('p', {}, [
      'Built by David Adam Shirley · descriptions by Grok · ',
      MD.el('a', { href: 'https://x.com/xdas83', rel: 'noopener', text: '@xdas83' }), ' · ',
      MD.el('a', { href: 'https://github.com/davidadamshirley/mars-diary', rel: 'noopener', text: 'MIT' }),
      ' · not affiliated with NASA · ',
      MD.el('a', { href: 'https://davidadamshirley.github.io/portfolio/', rel: 'noopener', text: 'Portfolio' })
    ]));
    f.appendChild(MD.el('p', { class: 'fine' }, [
      'Raw images: NASA/JPL-Caltech (and credited partners). Raw images are unprocessed; this site is not affiliated with or endorsed by NASA. ',
      MD.el('a', { href: 'https://www.jpl.nasa.gov/jpl-image-use-policy', rel: 'noopener', text: 'JPL image use policy' }), '. ',
      MD.el('a', { href: 'feed.xml', text: 'RSS' }), ' · ', MD.el('a', { href: 'about.html', text: 'About' })
    ]));
  };

  MD.sampleBanner = function (manifest) {
    var b = document.getElementById('sample-banner');
    if (!b) return;
    if (manifest && manifest.sample_images > 0) {
      b.hidden = false;
      b.textContent = 'Some descriptions are still labelled samples from the launch demo. Images in the first Grok batch are labelled “Described by Grok”.'
    }
  };

  /* Subtle fade-in on scroll; no-op for reduced motion or missing IntersectionObserver. */
  var reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var io = (!reduce && 'IntersectionObserver' in root) ? new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 }) : null;
  MD.reveal = function (node) {
    node.classList.add('reveal');
    if (io) io.observe(node); else node.classList.add('in');
    return node;
  };

  var hdr = document.querySelector('.site-header');
  if (hdr) {
    var onScroll = function () { hdr.classList.toggle('solid', root.scrollY > 40); };
    root.addEventListener('scroll', onScroll, { passive: true }); onScroll();
  }

  MD.footer();
  root.MD = MD;
})(window);
