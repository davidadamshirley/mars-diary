/* Mars Diary image page: image.html?id=<rover>-<sol>-<imageid> */
(function () {
  'use strict';
  var el = MD.el, root = document.getElementById('content');

  function creditFor(im) {
    return im.credit || 'NASA/JPL-Caltech';
  }
  function fail(msg, title) { MDUI.empty(root, msg, title || 'Image not found'); }

  var id = new URLSearchParams(location.search).get('id');
  var parsed = MD.parseId(id);
  if (!parsed || !MD.ROVER_NAMES[parsed.rover]) { fail('No image selected. Go back to the diary and pick one.'); return; }

  function load() {
  MDUI.skeleton(root, { block: true, lines: 3, label: 'Loading image' });
  var manifestP = MD.fetchJSON('data/index/manifest.json').then(function (m) { MD.sampleBanner(m); return m; }).catch(function () { return null; });
  Promise.all([MD.fetchJSON('data/sols/' + parsed.rover + '/' + parsed.sol + '.json'), manifestP]).then(function (res) {
    var doc = res[0], manifest = res[1];
    var idx = -1;
    doc.images.forEach(function (i, n) { if (i.id === id) idx = n; });
    if (idx < 0) { fail('That image is not in the archive.'); return; }
    var im = doc.images[idx], d = im.description, prov = MD.provenance(d);
    var rover = MD.ROVER_NAMES[im.rover];
    var camMeta = manifest && manifest.rovers[im.rover].cameras.filter(function (c) { return c.code === im.camera; })[0];
    var camLong = camMeta ? camMeta.long_name : im.camera.replace(/_/g, ' ');
    var alt = d ? d.text : 'Raw ' + rover + ' image from ' + camLong + ', sol ' + im.sol + ' (description pending)';
    document.title = (d ? d.text.split('. ')[0].slice(0, 70) : rover + ' sol ' + im.sol + ' raw image') + ' | Mars Diary';
    var md = document.querySelector('meta[name=description]');
    if (md) md.setAttribute('content', d ? d.text : rover + ' raw image, sol ' + im.sol);
    document.getElementById('back').href = 'index.html?rover=' + im.rover + '&sol=' + im.sol;
    document.getElementById('back').textContent = '\u2190 ' + rover + ' sol ' + im.sol;

    MDUI.done(root); root.textContent = '';
    var fig = el('figure', { class: 'big' }, [
      el('img', { src: im.image_large || im.image, alt: alt, referrerpolicy: 'no-referrer', decoding: 'async' }),
      el('figcaption', { class: 'credit', text: 'Image: ' + creditFor(im) })]);
    var wrap = el('div', { class: 'image-layout' });
    var main = el('div', { class: 'desc-col' });
    main.appendChild(el('p', { class: 'meta' }, [el('span', { class: 'pill pill-' + im.rover, text: rover }), ' ' + ['Sol ' + im.sol, MD.formatDate(im.earth_date)].filter(Boolean).join(' \u00b7 ') + ' ', d ? MD.provenanceBadge(d) : null]));
    document.getElementById('img-title').textContent = d ? 'Description of ' + rover + ' image from sol ' + im.sol : rover + ' image from sol ' + im.sol + ' (awaiting a description)';
    if (d) {
      main.appendChild(el('p', { class: 'desc', text: d.text }));
      var tags = el('ul', { class: 'chips tags', 'aria-label': 'Tags' });
      (d.tags || []).forEach(function (t) { tags.appendChild(el('li', { text: t })); });
      main.appendChild(tags);
      if (typeof d.oddity_score === 'number' && d.oddity_score >= 6) {   // 6 = FLAG_MIN in scripts/mdlib/oddities.py
        main.appendChild(el('a', { class: 'badge badge-flag', href: 'detective.html', title: 'Grok scored this ' + d.oddity_score + '/10 for unusualness', text: 'Grok flagged this \u00b7 ' + d.oddity_score + '/10' }));
        if (d.oddity_reason) main.appendChild(el('p', { class: 'flag-reason', text: d.oddity_reason }));
      }
    } else {
      main.appendChild(el('p', { class: 'desc', text: 'Awaiting a description.' }));
      main.appendChild(el('p', { class: 'muted', text: 'Each day a capped batch of images is described by Grok, so some images wait their turn.' }));
    }
    var box = el('div', { class: 'prov-box prov-' + prov.kind }, [
      el('strong', { text: prov.text }),
      d ? el('div', { class: 'muted', text: 'Descriptions can be wrong. ' }, [el('a', { href: 'https://github.com/davidadamshirley/mars-diary/issues/new?template=wrong_description.yml&title=' + encodeURIComponent('Wrong description: ' + id), rel: 'noopener', text: 'Report a wrong description' })]) : null]);
    main.appendChild(box);
    var links = el('p', { class: 'links' });
    if (im.nasa_url) links.appendChild(el('a', { class: 'btn ghost', href: im.nasa_url, rel: 'noopener', text: 'NASA raw image page' }));
    if (im.full_res) links.appendChild(el('a', { class: 'btn ghost', href: im.full_res, rel: 'noopener', text: 'Full-resolution file' }));
    main.appendChild(links);

    if (im.loc && isFinite(im.loc.lat) && isFinite(im.loc.lon)) {
      var where = el('section', { class: 'where', 'aria-labelledby': 'where-h' }, [
        el('h2', { id: 'where-h', class: 'spec-title', text: 'Where on Mars' })]);
      var locBox = el('a', { class: 'locator', href: 'map.html?image=' + encodeURIComponent(id), 'aria-label': 'Open the map at this photo\u2019s position' });
      where.appendChild(locBox);
      where.appendChild(el('p', { class: 'fine', text: im.loc.q === 'exact' ? 'Exact position' : 'Approximate position (rover location near this time)' }));
      where.appendChild(el('p', { class: 'links' }, [el('a', { class: 'btn ghost', href: 'map.html?image=' + encodeURIComponent(id), text: 'See on map' })]));
      main.appendChild(where);
      if (window.MDLocator) window.MDLocator.mount(locBox, im.loc, im.rover);
    }

    var side = el('div', { class: 'side' });
    side.appendChild(el('h2', { class: 'spec-title', text: 'Specifications' }));
    var dl = el('dl', { class: 'facts' });
    function row(k, v) { if (v === null || v === undefined || v === '') return; dl.appendChild(el('dt', { text: k })); dl.appendChild(el('dd', { text: String(v) })); }
    row('Rover', rover);
    row('Camera', camLong + ' (' + im.camera + ')');
    row('Sol', im.sol);
    row('Earth date', im.earth_date || 'unknown');
    row('Image ID', im.imageid);
    row('Credit', creditFor(im));
    if (d) {
      row('Features', d.features && d.features.length ? d.features.join(', ') : '');
      row('Quality', d.quality);
      row('Model', d.model);
      row('Generated', d.generated_at);
    }
    if (im.caption) row('NASA caption', im.caption);
    side.appendChild(dl);
    side.appendChild(el('p', { class: 'fine', text: 'Image: ' + creditFor(im) + '. Raw images are unprocessed; this site is not affiliated with or endorsed by NASA. ' }, [
      el('a', { href: 'https://www.jpl.nasa.gov/jpl-image-use-policy', rel: 'noopener', text: 'NASA/JPL image use policy' })]));

    var nav = el('p', { class: 'pager' });
    if (idx > 0) nav.appendChild(el('a', { class: 'btn ghost', href: MD.imageHref(doc.images[idx - 1].id), text: '\u2190 Previous' }));
    if (idx < doc.images.length - 1) nav.appendChild(el('a', { class: 'btn ghost', href: MD.imageHref(doc.images[idx + 1].id), text: 'Next \u2192' }));
    wrap.appendChild(main); wrap.appendChild(side);
    root.appendChild(fig); root.appendChild(wrap); root.appendChild(nav);
  }).catch(function (e) {
    if (/HTTP 404/.test(String(e && e.message))) fail('This sol has no saved data, so the image is not in the archive.');
    else MDUI.error(root, 'This image’s data could not be loaded. Check your connection and try again.', load, 'Image unavailable');
  });
  }
  load();
})();
