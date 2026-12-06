/* Live Mars Window. Real photos + real feeds + computed Mars time; the sky tint is a labelled simulation. */
(function () {
  'use strict';
  var MT = window.MarsTime;
  var FEED = 'https://mars.nasa.gov/rss/api/';
  var ROTATE_MS = 60000, IDLE_MS = 5000, MAX_POOL = 60;

  var ROVERS = {
    perseverance: {
      name: 'Perseverance', place: 'Jezero Crater, Isidis side', cat: 'mars2020', hemi: 'north',
      clockLon: 77.4509, lon: 77.233, lat: 18.436,        // clockLon: landing-site reference NASA uses for mission LMST
      solZero: 52304,                                      // Mars Sol Date on which mission sol 0 began (landing, 18 Feb 2021)
      cams: ['MCZ_LEFT', 'MCZ_RIGHT', 'NAVCAM_LEFT', 'NAVCAM_RIGHT'], colour: /^MCZ/
    },
    curiosity: {
      name: 'Curiosity', place: 'Gale Crater, Mount Sharp', cat: 'msl', hemi: 'south',
      clockLon: 137.4417, lon: 137.388, lat: -4.828,
      solZero: 49269,                                      // landing, 6 Aug 2012
      cams: ['MAST_LEFT', 'MAST_RIGHT', 'NAV_LEFT_B', 'NAV_RIGHT_B'], colour: /^MAST/
    }
  };
  var CAM_NAMES = { MCZ_LEFT: 'Mastcam-Z left', MCZ_RIGHT: 'Mastcam-Z right', NAVCAM_LEFT: 'Navcam left', NAVCAM_RIGHT: 'Navcam right',
    MAST_LEFT: 'Mastcam left', MAST_RIGHT: 'Mastcam right', NAV_LEFT_B: 'Navcam left', NAV_RIGHT_B: 'Navcam right' };

  var $ = function (id) { return document.getElementById(id); };
  var TIME_OFFSET = 0;   // only non-zero when ?at=<ISO time> is used to preview another moment; the page then says so
  function NOW() { return Date.now() + TIME_OFFSET; }
  var S = { rover: 'perseverance', pool: [], seen: [], cur: null, front: 'a', timer: null, paused: false, loadToken: 0, wx: null, tv: false, wake: null, wantAwake: false, pos: null };

  /* ---------- helpers ---------- */
  function setText(id, t) { var e = $(id); if (e) e.textContent = t; }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function circ(a, b) { var d = Math.abs(MT.mod(a - b, 24)); return d > 12 ? 24 - d : d; }
  function hm(h) { var t = MT.hms(h); return p2(t.h) + ':' + p2(t.m); }
  function getJSON(url, ms) {
    var ctl = ('AbortController' in window) ? new AbortController() : null, t = ctl && setTimeout(function () { ctl.abort(); }, ms || 15000);
    // no cache:'no-cache' here: it adds a Cache-Control request header, which turns a simple cross-origin GET into a preflighted one that NASA's feed rejects
    return fetch(url, { signal: ctl ? ctl.signal : undefined }).then(function (r) {
      if (t) clearTimeout(t);
      if (!r.ok) throw new Error(url + ' HTTP ' + r.status);
      return r.json();
    }, function (e) { if (t) clearTimeout(t); throw e; });
  }
  function parseLmst(s) {                          // "Sol-02058M06:09:18.241" or caption text "local mean solar time of 06:09:18"
    var m = /(\d{2}):(\d{2}):(\d{2})/.exec(s || '');
    return m ? (+m[1] + m[2] / 60 + m[3] / 3600) : null;
  }
  function hasTouch() { return ('ontouchstart' in window); }

  /* ---------- rover position (for sun geometry) ---------- */
  function loadPosition(rv) {
    return getJSON('data/index/map.json', 8000).then(function (m) {
      var c = m && m.rovers && m.rovers[rv] && m.rovers[rv].current;
      if (c && isFinite(c.lat) && isFinite(c.lon)) { ROVERS[rv].lon = +c.lon; ROVERS[rv].lat = +c.lat; }
    }).catch(function () { /* keep built-in position */ });
  }

  /* ---------- photos ---------- */
  function feedQuery(cat, cam, num) {
    return FEED + '?feed=raw_images&category=' + cat + '&feedtype=json&order=sol+desc&num=' + num + '&search=' + encodeURIComponent(cam);
  }
  function fromNasa(item, rv) {
    var f = item.image_files || {}, cam = (item.camera && item.camera.instrument) || item.instrument || '';
    var url = f.large || f.medium;
    var type = String(item.sample_type || '').toLowerCase();
    if (!url || type === 'thumbnail' || type === 'subframe') return null;
    return {
      id: rv + '-' + item.sol + '-' + item.imageid, imageid: item.imageid, rover: rv, sol: +item.sol, camera: cam, url: url,
      lmst: parseLmst(item.date_taken_mars) != null ? parseLmst(item.date_taken_mars) : parseLmst(item.caption),
      utc: item.date_taken_utc, caption: String(item.caption || '').replace(/\s+/g, ' ').trim(), link: item.link, desc: null
    };
  }
  function fromSite(img, rv) {
    var cam = img.camera;
    if (!img.image_large && !img.image) return null;
    return {
      id: img.id, imageid: img.imageid, rover: rv, sol: img.sol, camera: cam, url: img.image_large || img.image,
      lmst: parseLmst(img.caption), utc: img.date_taken, caption: String(img.caption || '').replace(/\s+/g, ' ').trim(),
      link: img.nasa_url, desc: img.description || null
    };
  }
  function dedupeKey(c) {   // Perseverance ships several downsampled copies of one frame; keep one per exposure
    var parts = String(c.imageid).split('_');
    return c.camera + ':' + (parts[2] || c.imageid) + ':' + (parts[3] || '');
  }
  function collectNasa(rv) {
    var R = ROVERS[rv];
    return Promise.all(R.cams.map(function (cam) {
      return getJSON(feedQuery(R.cat, cam, 60)).then(function (d) { return (d.images || []).map(function (i) { return fromNasa(i, rv); }).filter(Boolean); }).catch(function () { return []; });
    })).then(function (lists) { return [].concat.apply([], lists); });
  }
  function collectSite(rv) {
    return getJSON('data/index/latest.json', 10000).then(function (L) {
      var sols = (L.rovers && L.rovers[rv] || []).slice(0, 4).map(function (s) { return s.sol; });
      return Promise.all(sols.map(function (s) {
        return getJSON('data/sols/' + rv + '/' + s + '.json', 10000).then(function (d) { return (d.images || []).map(function (i) { return fromSite(i, rv); }).filter(Boolean); }).catch(function () { return []; });
      }));
    }).then(function (lists) { return [].concat.apply([], lists); }).catch(function () { return []; });
  }
  function attachDescriptions(pool, rv) {      // Grok text from this site's own data, when that sol has been described
    var sols = {}; pool.forEach(function (c) { if (!c.desc) sols[c.sol] = 1; });
    return Promise.all(Object.keys(sols).slice(0, 12).map(function (s) {
      return getJSON('data/sols/' + rv + '/' + s + '.json', 8000).then(function (d) {
        var map = {}; (d.images || []).forEach(function (i) { if (i.description) map[i.imageid] = i.description; });
        pool.forEach(function (c) { if (c.sol === +s && !c.desc && map[c.imageid]) c.desc = map[c.imageid]; });
      }).catch(function () {});
    }));
  }
  function buildPool(rv) {
    var R = ROVERS[rv];
    return Promise.all([collectNasa(rv), collectSite(rv)]).then(function (r) {
      var all = r[1].filter(function (c) { return R.cams.indexOf(c.camera) >= 0; }).concat(r[0]);   // site entries first: they carry descriptions
      var seen = {}, out = [];
      all.forEach(function (c) { var k = dedupeKey(c); if (seen[k]) return; seen[k] = 1; out.push(c); });
      var newest = out.reduce(function (m, c) { return Math.max(m, c.sol); }, 0);
      out = out.filter(function (c) { return c.sol >= newest - 120; });
      out.sort(function (a, b) { return b.sol - a.sol || String(b.utc).localeCompare(String(a.utc)); });
      return attachDescriptions(out.slice(0, 200), rv).then(function () { S.newestSol = newest; return out; });
    });
  }
  /* Choose the next photo: prefer colour, recent, and taken near the current local time (so the tint is small or unneeded). */
  function score(c, nowL) {
    var R = ROVERS[S.rover], newest = S.newestSol || c.sol;
    var s = c.lmst == null ? 6 : circ(c.lmst, nowL);
    if (!R.colour.test(c.camera)) s += 2;                                                      // most Navcam frames are grayscale: prefer colour Mastcam scenes
    s += 0.02 * (newest - c.sol);                              // age penalty (hours-equivalent per sol)
    if (c.desc && c.desc.provider === 'grok-bot') s -= 0.8;    // slight preference for photos Grok has described
    return s;
  }
  function pickNext() {
    var nowL = MT.marsNow(NOW(), ROVERS[S.rover].clockLon).lmst;
    var cand = S.pool.filter(function (c) { return S.seen.indexOf(c.id) < 0; });
    if (!cand.length) { S.seen = S.cur ? [S.cur.id] : []; cand = S.pool.filter(function (c) { return S.seen.indexOf(c.id) < 0; }); }
    cand.sort(function (a, b) { return score(a, nowL) - score(b, nowL); });
    var top = cand.slice(0, Math.min(6, cand.length));
    return top[Math.floor(Math.random() * top.length)] || null;
  }

  /* ---------- showing a photo ---------- */
  function kenBurns(img) {
    var rnd = function (a, b) { return a + Math.random() * (b - a); };
    var zoomIn = Math.random() < 0.6, s0 = zoomIn ? 1.0 : 1.12, s1 = zoomIn ? 1.12 : 1.0;
    var dx = rnd(-3, 3), dy = rnd(-2, 2);
    img.style.setProperty('--s0', s0); img.style.setProperty('--s1', s1);
    img.style.setProperty('--x0', (-dx) + '%'); img.style.setProperty('--x1', dx + '%');
    img.style.setProperty('--y0', (-dy) + '%'); img.style.setProperty('--y1', dy + '%');
    img.style.setProperty('--ox', rnd(30, 70) + '%'); img.style.setProperty('--oy', rnd(40, 70) + '%');
    img.style.setProperty('--dur', (ROTATE_MS / 1000 + 25) + 's');
  }
  function showPhoto(c) {
    if (!c) return;
    var token = ++S.loadToken, next = S.front === 'a' ? 'b' : 'a', nextEl = $('photo-' + next), curEl = $('photo-' + S.front);
    var probe = new Image(); probe.referrerPolicy = 'no-referrer';
    probe.onload = function () {
      if (token !== S.loadToken) return;
      nextEl.classList.remove('on'); void nextEl.offsetWidth;
      nextEl.src = c.url; nextEl.alt = describe(c); kenBurns(nextEl);
      nextEl.classList.add('on'); curEl.classList.remove('on');
      S.front = next; S.cur = c; S.seen.push(c.id); if (S.seen.length > 40) S.seen.shift();
      updateCaption(); updateSky(true); peek();
    };
    probe.onerror = function () { if (token !== S.loadToken) return; S.seen.push(c.id); var n = pickNext(); if (n && n.id !== c.id) showPhoto(n); };
    probe.src = c.url;
  }
  function describe(c) {
    if (c.desc && c.desc.text) return c.desc.text;
    return c.caption ? c.caption.replace(/^NASA's Mars \w+ rover acquired this image using its /i, 'Image from the ').replace(/\s*This image was acquired on.*$/i, '') : (CAM_NAMES[c.camera] || c.camera) + ' image';
  }
  function updateCaption() {
    var c = S.cur; if (!c) return;
    var d = c.desc && c.desc.text, prov = c.desc && c.desc.provider;
    setText('cap-text', describe(c));
    var who = d ? (prov === 'grok-bot' ? 'Described by Grok' : (prov === 'xai' ? 'Described by Grok (xAI API)' : 'Sample description, not Grok output')) : 'NASA caption';
    var when = c.lmst != null ? ' · taken at ' + hm(c.lmst) + ' local time' : '';
    setText('cap-meta', (CAM_NAMES[c.camera] || c.camera) + ' · sol ' + c.sol + when + ' · ' + who);
    $('caption').classList.add('on');
  }

  /* ---------- sky simulation ---------- */
  function lightLevel(alt) {     // 0 = dark night, 1 = full day; Mars twilight is long because of dust
    return Math.max(0.25, Math.min(1, (alt + 12) / 22));
  }
  function updateSky(force) {
    var R = ROVERS[S.rover], now = MT.marsNow(NOW(), R.lon, R.lat), clock = MT.marsNow(NOW(), R.clockLon);
    var c = S.cur, wrap = $('photo-wrap'), sky = $('sky'), stars = $('stars');
    var alt = now.sunAlt != null ? now.sunAlt : 30;
    var pLmst = c && c.lmst != null ? c.lmst : null;
    // The photo's own light: approximate its sun altitude from its local time on today's solar geometry.
    var pAlt = alt;
    if (pLmst != null) {
      var ltstP = MT.mod(pLmst + now.eotHours - (R.clockLon - R.lon) / 15, 24), H = (ltstP - 12) * 15 * Math.PI / 180, ph = R.lat * Math.PI / 180, de = now.decl * Math.PI / 180;
      pAlt = Math.asin(Math.sin(ph) * Math.sin(de) + Math.cos(ph) * Math.cos(de) * Math.cos(H)) * 180 / Math.PI;
    }
    var dT = pLmst != null ? circ(pLmst, clock.lmst) : 12;
    var simulate = dT > 0.4;               // closer than ~25 minutes: show the photo as taken
    var ratio = simulate ? lightLevel(alt) / lightLevel(pAlt) : 1;
    ratio = Math.max(0.3, Math.min(1.25, ratio));
    var blueness = simulate ? Math.max(0, Math.min(1, 1 - Math.abs(alt - 1) / 9)) : 0;    // blue sunset/sunrise glow near the horizon
    wrap.style.filter = 'brightness(' + ratio.toFixed(2) + ') saturate(' + (alt < -6 ? 0.6 : 1) + ')' + (blueness > 0 ? ' hue-rotate(' + (-12 * blueness).toFixed(1) + 'deg)' : '');
    var layers = [];
    if (simulate && alt > 0) layers.push('linear-gradient(180deg, rgba(204,150,96,' + (0.22 * Math.min(1, alt / 25)).toFixed(3) + ') 0%, rgba(204,150,96,0) 60%)');   // butterscotch daytime sky wash
    if (simulate && blueness > 0) layers.push('radial-gradient(ellipse 60% 38% at 50% 62%, rgba(86,140,255,' + (0.42 * blueness).toFixed(3) + ') 0%, rgba(40,70,160,' + (0.2 * blueness).toFixed(3) + ') 45%, rgba(0,0,0,0) 75%)');   // Mars sunsets are blue
    if (simulate && alt < -4) layers.push('linear-gradient(180deg, rgba(4,6,22,' + Math.min(0.4, (-alt - 4) / 20).toFixed(3) + ') 0%, rgba(4,6,22,0.12) 100%)');
    sky.style.background = layers.length ? layers.join(',') : 'none';
    // stars + moons only when the simulated sky is dark
    var night = simulate && alt < -8 ? Math.min(1, (-alt - 8) / 8) : 0;
    stars.style.opacity = night.toFixed(2);
    moons(now, night, R);
    // label
    var tintEl = $('cap-tint');
    if (!c) tintEl.textContent = '';
    else if (!simulate) tintEl.textContent = 'Photo taken close to this local time: shown as captured';
    else tintEl.textContent = 'Simulated sky tint: photo taken at ' + hm(pLmst == null ? 0 : pLmst) + ', it is ' + hm(clock.lmst) + ' at the rover now' + (night > 0 ? ' (stars and moons illustrative)' : '');
    S.sunAlt = alt;
  }
  function moons(now, night, R) {
    // Illustrative only: circular equatorial orbits and an arbitrary starting phase. A moon's hour angle (westward from the meridian)
    // changes at (planet rotation - orbital rate): Phobos orbits faster than Mars turns so it rises in the west; Deimos rises in the east.
    var phi = R.lat * Math.PI / 180, rot = 1 / 1.0274912517;
    function place(el, period, phase) {
      var ha = MT.mod(phase + 360 * (rot - 1 / period) * now.msd + 180, 360) - 180;
      var alt = Math.asin(Math.cos(phi) * Math.cos(ha * Math.PI / 180)) * 180 / Math.PI;
      if (night < 0.1 || alt < 4) { el.style.opacity = 0; return; }
      el.style.opacity = Math.min(1, night * (alt / 15)).toFixed(2);
      el.style.left = (50 + 40 * Math.sin(ha * Math.PI / 180)) + '%';
      el.style.top = (52 - alt / 90 * 46) + '%';
    }
    place($('phobos'), 0.31891023, 40);
    place($('deimos'), 1.26244, 200);
  }
  var starSeed = 7;
  function rnd() { starSeed = (starSeed * 16807) % 2147483647; return (starSeed - 1) / 2147483646; }
  function drawStars() {
    var cv = $('stars'), dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr);
    var g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); starSeed = 7;
    for (var i = 0; i < 520; i++) {
      var x = rnd() * cv.width, y = rnd() * cv.height * 0.7, r = (rnd() < 0.06 ? 1.6 : rnd() < 0.3 ? 1.0 : 0.6) * dpr, a = 0.35 + rnd() * 0.65;
      g.fillStyle = 'rgba(255,' + (240 + Math.floor(rnd() * 15)) + ',' + (225 + Math.floor(rnd() * 30)) + ',' + a.toFixed(2) + ')';
      g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
    }
  }

  /* ---------- clock, season, distance ---------- */
  function tick() {
    var R = ROVERS[S.rover], ms = NOW();
    var clock = MT.marsNow(ms, R.clockLon, undefined, R.solZero), loc = MT.marsNow(ms, R.lon, R.lat);
    setText('clock-time', MT.fmt(clock.lmst));
    setText('clock-label', 'Local Mars time at ' + R.name);
    setText('sol', 'Sol ' + clock.sol);
    var se = MT.season(clock.Ls);
    setText('ls', 'Ls ' + Math.round(clock.Ls) + '\u00B0 \u00B7 ' + cap(R.hemi === 'north' ? se.north : se.south) + (R.hemi === 'north' ? ' (north)' : ' (south)'));
    var part, a = loc.sunAlt;
    if (a > 10) part = 'Daytime at the rover'; else if (a > 0) part = 'Sun low in the sky'; else if (a > -6) part = 'Twilight, Sun just below the horizon'; else if (a > -12) part = 'Late twilight'; else part = 'Night at the rover';
    if (loc.sunriseLtst != null) part += ' \u00B7 sunrise ' + hm(loc.sunriseLtst - loc.eotHours) + ', sunset ' + hm(loc.sunsetLtst - loc.eotHours) + ' on this clock (computed)';
    setText('daypart', part);
    var em = MT.earthMars(ms);
    setText('dist', (em.km / 1e6).toFixed(1) + ' million km');
    var s = Math.round(em.lightSeconds);
    setText('delay', 'Radio one-way delay ' + Math.floor(s / 60) + ' min ' + p2(s % 60) + ' s \u00B7 ' + em.au.toFixed(3) + ' AU');
    document.title = MT.fmt(clock.lmst) + ' on Mars (' + R.name + ') | Live Mars Window';
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  /* ---------- weather ---------- */
  function loadWeather(rv) {
    var R = ROVERS[rv];
    setText('wx-main', '\u2026'); setText('wx-sub', ''); setText('wx-date', '');
    return getJSON(FEED + '?feed=weather&category=' + (R.cat === 'msl' ? 'msl' : 'mars2020') + '&feedtype=json', 20000).then(function (d) {
      var list = d.sols || d.soles || [], best = null;
      list.forEach(function (x) { if (x && x.terrestrial_date && (!best || +x.sol > +best.sol)) best = x; });
      if (!best) throw new Error('empty');
      // prefer the newest record that actually has a temperature
      var withT = list.filter(function (x) { return isFinite(parseFloat(x.max_temp)) && isFinite(parseFloat(x.min_temp)); }).sort(function (a, b) { return +b.sol - +a.sol; })[0];
      var rec = withT || best;
      S.wx = rec; renderWeather(rv, rec);
    }).catch(function () {
      setText('wx-main', 'Feed unavailable');
      setText('wx-sub', 'NASA\u2019s public weather feed did not respond.');
      setText('wx-date', 'Sunrise and sunset above are computed, not measured.');
    });
  }
  function renderWeather(rv, w) {
    var name = rv === 'curiosity' ? 'REMS' : 'MEDA';
    var t = function (v) { var n = parseFloat(v); return isFinite(n) ? Math.round(n) : null; };
    var lo = t(w.min_temp), hi = t(w.max_temp), pr = parseFloat(w.pressure);
    setText('wx-main', lo != null && hi != null ? hi + '\u00B0C high \u00B7 ' + lo + '\u00B0C low' : 'No temperature in this record');
    var bits = [];
    if (isFinite(pr)) bits.push(Math.round(pr) + ' Pa pressure');
    if (w.atmo_opacity && w.atmo_opacity !== '--') bits.push(String(w.atmo_opacity).toLowerCase());
    if (w.sunrise && w.sunset) bits.push('reported sunrise ' + String(w.sunrise).slice(0, 5) + ', sunset ' + String(w.sunset).slice(0, 5));
    setText('wx-sub', bits.join(' \u00B7 '));
    var ageDays = Math.round((NOW() - Date.parse(w.terrestrial_date + 'T12:00:00Z')) / 86400000);
    var fresh = ageDays <= 3;
    setText('wx-date', name + ' feed, sol ' + w.sol + ', ' + w.terrestrial_date + (fresh ? '' : ' \u00B7 ' + ageDays + ' days old: NASA has not published newer data'));
  }

  /* ---------- rover switching & loop ---------- */
  var q = new URLSearchParams(location.search);
  function setRover(rv, initial) {
    if (!ROVERS[rv]) rv = 'perseverance';
    S.rover = rv; S.pool = []; S.seen = []; S.cur = null; S.loadToken++;
    ['perseverance', 'curiosity'].forEach(function (k) { $('r-' + k).setAttribute('aria-pressed', k === rv ? 'true' : 'false'); });
    if (!initial) { var u = new URL(location.href); u.searchParams.set('rover', rv); history.replaceState(null, '', u); }
    setText('cap-text', ''); setText('cap-meta', ''); setText('cap-tint', ''); $('caption').classList.remove('on');
    setText('status', 'Loading latest photos from ' + ROVERS[rv].name + '\u2026');
    tick(); loadWeather(rv);
    loadPosition(rv).then(function () { return buildPool(rv); }).then(function (pool) {
      if (S.rover !== rv) return;
      S.pool = pool;
      if (!pool.length) { setText('status', 'No photos could be loaded right now. Retrying in a minute.'); clearTimeout(S.timer); S.timer = setTimeout(function () { setRover(rv, true); }, 60000); return; }
      setText('status', TIME_OFFSET ? 'Preview: clock set to ' + q.get('at') : ''); next();
    }).catch(function () { setText('status', 'Could not load photos. Retrying in a minute.'); clearTimeout(S.timer); S.timer = setTimeout(function () { setRover(rv, true); }, 60000); });
  }
  function next() {
    clearTimeout(S.timer);
    showPhoto(pickNext());
    S.timer = setTimeout(next, ROTATE_MS);
  }
  function prev() { var id = S.seen[S.seen.length - 2], c = S.pool.filter(function (x) { return x.id === id; })[0]; if (c) { S.seen.splice(S.seen.length - 2, 2); clearTimeout(S.timer); showPhoto(c); S.timer = setTimeout(next, ROTATE_MS); } }
  setInterval(function () { // refresh the pool from NASA every 20 minutes so new downlinks appear
    if (!S.pool.length) return;
    buildPool(S.rover).then(function (p) { if (p.length) S.pool = p; }).catch(function () {});
  }, 20 * 60 * 1000);
  setInterval(function () { loadWeather(S.rover); }, 3 * 3600 * 1000);

  /* ---------- UI: idle hide, TV mode, fullscreen, wake lock ---------- */
  var idleT;
  var KEEP_UI = false;
  function wake() { var st = $('stage'); st.classList.remove('idle'); clearTimeout(idleT); if (KEEP_UI) return; idleT = setTimeout(function () { if ($('about').hidden) st.classList.add('idle'); }, IDLE_MS); }
  var peekT;
  function peek() { var st = $('stage'); st.classList.add('peek'); clearTimeout(peekT); peekT = setTimeout(function () { st.classList.remove('peek'); }, 12000); }
  function setTV(on) {
    S.tv = on; document.body.classList.toggle('tv', on); $('b-tv').setAttribute('aria-pressed', on ? 'true' : 'false');
    if (on) { requestWake(true); if (!document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {}); }
    wake();
  }
  function toggleFull() {
    if (document.fullscreenElement) document.exitFullscreen(); else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {});
  }
  function requestWake(want) {
    S.wantAwake = want;
    var b = $('b-awake');
    if (!want) { if (S.wake) { S.wake.release().catch(function () {}); S.wake = null; } b.textContent = 'Awake: off'; b.setAttribute('aria-pressed', 'false'); return; }
    if (!('wakeLock' in navigator)) { b.textContent = 'Awake: unsupported'; b.setAttribute('aria-pressed', 'false'); setText('status', 'This browser cannot keep the screen awake; change your device sleep setting instead.'); setTimeout(function () { setText('status', ''); }, 6000); return; }
    navigator.wakeLock.request('screen').then(function (l) {
      S.wake = l; b.textContent = 'Awake: on'; b.setAttribute('aria-pressed', 'true');
      l.addEventListener('release', function () { if (S.wake === l) { S.wake = null; if (S.wantAwake) { b.textContent = 'Awake: off'; b.setAttribute('aria-pressed', 'false'); } } });
    }).catch(function () { b.textContent = 'Awake: blocked'; b.setAttribute('aria-pressed', 'false'); });
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && S.wantAwake && !S.wake) requestWake(true); });

  function openAbout(open) { var a = $('about'); a.hidden = !open; $('b-about').setAttribute('aria-expanded', open ? 'true' : 'false'); wake(); if (open) $('about-close').focus(); }

  ['mousemove', 'mousedown', 'touchstart', 'keydown', 'wheel'].forEach(function (ev) { window.addEventListener(ev, wake, { passive: true }); });
  document.querySelectorAll('[data-rover]').forEach(function (b) { b.addEventListener('click', function () { setRover(b.getAttribute('data-rover')); }); });
  $('b-next').addEventListener('click', function () { next(); });
  $('b-prev').addEventListener('click', prev);
  $('b-tv').addEventListener('click', function () { setTV(!S.tv); });
  $('b-full').addEventListener('click', toggleFull);
  $('b-awake').addEventListener('click', function () { requestWake(!S.wantAwake); });
  $('b-about').addEventListener('click', function () { openAbout($('about').hidden); });
  $('about-close').addEventListener('click', function () { openAbout(false); });
  window.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var k = e.key.toLowerCase();
    if (k === 't') setTV(!S.tv); else if (k === 'f') toggleFull(); else if (k === 'r') setRover(S.rover === 'perseverance' ? 'curiosity' : 'perseverance');
    else if (k === 'i') openAbout($('about').hidden); else if (k === 'escape') openAbout(false);
    else if (k === 'arrowright') next(); else if (k === 'arrowleft') prev(); else if (k === 'a') requestWake(!S.wantAwake);
  });
  window.addEventListener('resize', drawStars);

  /* ---------- go ---------- */
  KEEP_UI = q.get('ui') === '1';
  if (q.get('at') && isFinite(Date.parse(q.get('at')))) { TIME_OFFSET = Date.parse(q.get('at')) - Date.now(); }
  drawStars(); wake();
  setRover(q.get('rover') === 'curiosity' ? 'curiosity' : 'perseverance', true);
  if (q.get('tv') === '1') document.body.classList.add('tv'), S.tv = true, $('b-tv').setAttribute('aria-pressed', 'true');
  if (q.get('awake') === '1' || q.get('tv') === '1') requestWake(true);
  setInterval(function () { tick(); }, 1000);
  setInterval(function () { updateSky(); }, 20000);
  window.MarsWindow = { state: S, ROVERS: ROVERS };
})();
