/* Name That Rock: weekly featured rocks, nickname suggestions, upvotes, favourites.
   Data: data/rocks/rocks.json (the pool, built from Grok-described rock photos) and /api/rocks (names and counts). */
(function () {
  'use strict';
  var el = MD.el;
  var LS_KEY = 'marsDiaryRocks.v1';       // { "<rockId>|<nameKey>": 1 }: the only thing kept in the browser
  var NAME_MIN = 2, NAME_MAX = 30;        // mirrors api/_lib/rocks.js
  var WEEK_MS = 7 * 24 * 3600 * 1000, MONDAY_EPOCH = Date.UTC(1970, 0, 5);
  var host = location.hostname;
  var API = /(^|\.)marsdiary\.app$|\.vercel\.app$|^localhost$|^127\.0\.0\.1$/.test(host) ? '' : 'https://marsdiary.app';
  var statusEl = document.getElementById('status'), gridEl = document.getElementById('rocks'), hallEl = document.getElementById('hall');
  var state = { pool: null, names: {}, featured: [], week: null, writable: null, mine: loadMine() };   // writable: true | false | null (unknown)
  var cards = {};                          // rockId -> { refresh() }

  function loadMine() { try { return JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch (e) { return {}; } }
  function saveMine() { try { localStorage.setItem(LS_KEY, JSON.stringify(state.mine)); } catch (e) { /* private mode: works for this visit */ } }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function note(strong, text, cls) {
    statusEl.className = 'rk-note' + (cls ? ' ' + cls : '');
    statusEl.textContent = '';
    if (strong) statusEl.appendChild(el('strong', { text: strong }));
    if (text) statusEl.appendChild(document.createTextNode(text));
  }

  /* Same rule as featuredIds() in api/_lib/rocks.js (a test keeps them identical). */
  function weekIndex(now) { return Math.floor((now - MONDAY_EPOCH) / WEEK_MS); }
  function weekStart(now) { return new Date(MONDAY_EPOCH + weekIndex(now) * WEEK_MS).toISOString().slice(0, 10); }
  function featuredIds(pool, now) {
    var rocks = pool.rocks || [], per = pool.per_week || 3, n = rocks.length, out = [];
    if (n <= per) return rocks.map(function (r) { return r.id; });
    var start = (weekIndex(now) * per) % n;
    for (var i = 0; i < per; i++) out.push(rocks[(start + i) % n].id);
    return out;
  }
  if (typeof window !== 'undefined') window.MDRocks = { featuredIds: featuredIds, weekStart: weekStart };

  function rockById(id) { var r = (state.pool.rocks || []).filter(function (x) { return x.id === id; }); return r[0] || null; }
  function namesOf(id) { return state.names[id] || []; }
  function keyOf(name) { return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function backed(id, key) { return !!state.mine[id + '|' + key]; }

  function post(payload) {
    return fetch(API + '/api/rocks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); });
  }
  function upsert(id, key, name, votes) {
    var list = state.names[id] || (state.names[id] = []), hit = list.filter(function (n) { return n.key === key; })[0];
    if (hit) hit.votes = votes; else list.push({ key: key, name: name, votes: votes });
    list.sort(function (a, b) { return b.votes - a.votes || (a.name < b.name ? -1 : 1); });
  }
  function failText(res) {
    if (res.status === 429) return 'Too many tries from your network just now. Please wait a few minutes.';
    if (res.status === 409) return 'You already backed that name.';
    if (res.status >= 500 || res.status === 404) return 'Naming is offline right now, so nothing was saved. Please try again later.';
    return 'Not accepted: ' + ((res.body && res.body.error) || 'unknown error') + '.';
  }

  function card(rock) {
    var help = el('p', { class: 'rk-help', 'aria-live': 'polite' });
    function say(t) { help.textContent = t; help.className = 'rk-help' + (/^(Thanks|“)/.test(t) ? ' ok' : /^(Names are|Too many|Naming is offline|Not accepted|You already|Naming is offline)/.test(t) ? ' err' : ''); }
    var list = el('ol', { class: 'rk-names', 'aria-label': 'Nicknames, most upvoted first' });
    var input = el('input', { type: 'text', id: 'nm-' + rock.id.replace(/[^a-z0-9]/gi, ''), name: 'nickname', minlength: NAME_MIN, maxlength: NAME_MAX, autocomplete: 'off',
      autocapitalize: 'words', spellcheck: 'false', required: true, placeholder: 'e.g. Sir Pebbles' });
    var submit = el('button', { type: 'submit', class: 'rk-go', text: 'Suggest' });
    var form = el('form', { class: 'rk-form', novalidate: true }, [
      el('label', { for: input.id, text: 'Your nickname for this rock' }),
      el('div', { class: 'rk-row' }, [input, submit])]);

    function render() {
      list.textContent = '';
      var names = namesOf(rock.id);
      if (!names.length) list.appendChild(el('li', { class: 'rk-empty', text: 'No nicknames yet. Be the first.' }));
      names.slice(0, 8).forEach(function (n, i) {
        var done = backed(rock.id, n.key);
        var b = el('button', { type: 'button', class: 'rk-up', 'aria-pressed': done ? 'true' : 'false', disabled: done || state.writable === false,
          'aria-label': (done ? 'You upvoted ' : 'Upvote ') + n.name + ', ' + plural(n.votes, 'vote') }, [
          el('span', { 'aria-hidden': 'true', text: '\u25B2' }), el('b', { text: String(n.votes) })]);
        b.addEventListener('click', function () { upvote(n, b); });
        list.appendChild(el('li', { class: i === 0 && n.votes > 1 ? 'rk-top' : null }, [el('span', { class: 'rk-name', text: n.name }), b]));
      });
      var offline = state.writable === false;
      input.disabled = submit.disabled = offline;
    }
    function upvote(n, btn) {
      if (backed(rock.id, n.key)) return;
      btn.disabled = true; say('Sending your upvote\u2026');
      post({ action: 'upvote', id: rock.id, key: n.key }).then(function (res) {
        if (res.status === 200 && res.body.ok) {
          state.mine[rock.id + '|' + n.key] = 1; saveMine(); upsert(rock.id, res.body.key, res.body.name, res.body.votes);
          say('Thanks. Your upvote for \u201C' + res.body.name + '\u201D is counted.');
        } else {
          if (res.status === 409) { state.mine[rock.id + '|' + n.key] = 1; saveMine(); }
          say(failText(res));
        }
        refreshAll();
      }).catch(function () { say(failText({ status: 503 })); btn.disabled = false; });
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = input.value.replace(/\s+/g, ' ').trim(), len = Array.from(name).length;
      if (len < NAME_MIN || len > NAME_MAX) { say('Names are ' + NAME_MIN + ' to ' + NAME_MAX + ' characters.'); input.focus(); return; }
      if (backed(rock.id, keyOf(name))) { say('You already backed that name.'); return; }
      submit.disabled = true; say('Sending\u2026');
      post({ action: 'suggest', id: rock.id, name: name }).then(function (res) {
        if (res.status === 200 && res.body.ok) {
          state.mine[rock.id + '|' + res.body.key] = 1; saveMine(); upsert(rock.id, res.body.key, res.body.name, res.body.votes);
          input.value = '';
          say(res.body.status === 'created' ? '\u201C' + res.body.name + '\u201D is in. Thanks!' : '\u201C' + res.body.name + '\u201D already existed, so your suggestion counted as an upvote.');
        } else say(failText(res));
        submit.disabled = state.writable === false; refreshAll();
      }).catch(function () { say(failText({ status: 503 })); submit.disabled = false; });
    });

    var meta = [MD.ROVER_NAMES[rock.rover] || rock.rover, 'Sol ' + rock.sol, MD.formatDate(rock.earth_date), String(rock.camera || '').replace(/_/g, ' ')].filter(Boolean).join(' \u00B7 ');
    var score = typeof rock.grok_score === 'number'
      ? el('p', { class: 'rk-score', text: 'Grok\u2019s unusualness score: ' + rock.grok_score + '/10' }) : null;
    var art = el('article', { class: 'rk-card', 'aria-label': 'Rock from ' + meta }, [
      el('a', { class: 'rk-photo', href: rock.page_url, 'aria-label': 'Open the photo page for this rock' }, [
        MD.lazyImg(rock.image_url, 'Mars rock photo. ' + (rock.description || ''))]),
      el('div', { class: 'rk-body' }, [
        el('p', { class: 'rk-meta' }, [el('span', { class: 'pill pill-' + rock.rover, text: MD.ROVER_NAMES[rock.rover] || rock.rover }), ' ' + meta.split(' \u00B7 ').slice(1).join(' \u00B7 ')]),
        el('p', { class: 'rk-desc', text: rock.description || '' }),
        score,
        el('p', { class: 'rk-credit' }, ['Image: ' + rock.credit + ' \u00B7 ', el('a', { href: rock.page_url, text: 'Photo page' })]),
        form, help, list])]);
    cards[rock.id] = { refresh: render };
    render();
    return art;
  }

  function refreshAll() { Object.keys(cards).forEach(function (id) { cards[id].refresh(); }); renderHall(); }

  function renderHall() {
    var rows = [];
    Object.keys(state.names).forEach(function (id) {
      var rock = rockById(id); if (!rock) return;
      state.names[id].forEach(function (n) { rows.push({ rock: rock, n: n }); });
    });
    rows.sort(function (a, b) { return b.n.votes - a.n.votes || (a.n.name < b.n.name ? -1 : 1); });
    hallEl.textContent = '';
    if (!rows.length) { hallEl.appendChild(el('p', { class: 'muted', text: state.writable === false ? 'Shared names are offline right now.' : 'No nicknames yet. The first ones will show up here.' })); return; }
    var ol = el('ol', { class: 'rk-hall' });
    rows.slice(0, 10).forEach(function (r) {
      ol.appendChild(el('li', {}, [
        el('a', { class: 'rk-thumb', href: r.rock.page_url, 'aria-label': 'Photo page for ' + r.n.name }, [MD.lazyImg(r.rock.image_url, '')]),
        el('span', { class: 'rk-name', text: r.n.name }),
        el('span', { class: 'rk-votes', text: plural(r.n.votes, 'vote') })]));
    });
    hallEl.appendChild(ol);
  }

  function showRocks() {
    var now = Date.now();
    var ids = state.featured.length ? state.featured : featuredIds(state.pool, now);
    document.getElementById('week-date').textContent = 'Week of ' + MD.formatDate(state.week || weekStart(now));
    gridEl.textContent = '';
    var shown = ids.map(rockById).filter(Boolean);
    if (!shown.length) { MDUI.empty(gridEl, 'No photo that Grok described as rock is in the archive yet. Check back after the next daily batch.', 'No rocks yet'); renderHall(); return; }
    if (state.writable === false) note('Naming is offline', 'The shared name list is not reachable right now, so names cannot be added or upvoted. The rocks are still here.', 'warn');
    else { statusEl.className = 'rk-note'; statusEl.textContent = ''; }
    shown.forEach(function (r) { gridEl.appendChild(card(r)); });
    renderHall();
  }

  function getJson(url) { return fetch(url, { headers: { accept: 'application/json' } }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
  function load() {
  statusEl.className = 'rk-note'; statusEl.textContent = '';
  MDUI.skeleton(gridEl, { tiles: 3, label: 'Loading this week\u2019s rocks' });
  MDUI.skeleton(hallEl, { lines: 3 });
  getJson('data/rocks/rocks.json').then(function (pool) {
    state.pool = pool;
    return getJson(API + '/api/rocks').then(function (j) {
      state.writable = !!j.writable; state.names = j.rocks || {}; state.featured = j.featured || []; state.week = j.week || null;
    }).catch(function () { state.writable = false; });
  }).then(function () { MDUI.done(gridEl); MDUI.done(hallEl); showRocks(); }).catch(function () {
    statusEl.textContent = '';
    MDUI.error(gridEl, 'The list of rocks could not be loaded. Check your connection and try again.', load, 'Rocks unavailable');
    hallEl.textContent = '';
  });
  }
  load();
})();
