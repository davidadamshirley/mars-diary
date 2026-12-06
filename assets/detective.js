/* Citizen Mars Detective: today's picks, voting, crowd vs Grok, leaderboard.
   Data: data/oddities/oddities.json (Grok's real scores, built from the daily batch) and /api/votes (anonymous counts). */
(function () {
  'use strict';
  var el = MD.el;
  var FLAG_MIN = 6;                       // mirrors scripts/mdlib/oddities.py FLAG_MIN
  var LS_KEY = 'marsDiaryDetective.v1';   // { <imageId>: 'interesting' | 'rock' }: the only thing kept in the browser
  var MAX_TAGS = 3;
  var host = location.hostname;
  var API = /(^|\.)marsdiary\.app$|\.vercel\.app$|^localhost$|^127\.0\.0\.1$/.test(host) ? '' : 'https://marsdiary.app';

  var statusEl = document.getElementById('status');
  var picksEl = document.getElementById('picks');
  var boardEl = document.getElementById('board');
  var state = { odd: null, votes: {}, backend: null, mine: loadMine() };   // backend: true | false | null (unknown)

  function loadMine() { try { return JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch (e) { return {}; } }
  function saveMine() { try { localStorage.setItem(LS_KEY, JSON.stringify(state.mine)); } catch (e) { /* private mode: still works for this visit */ } }
  function note(strong, text, cls) {
    statusEl.className = 'det-note' + (cls ? ' ' + cls : '');
    statusEl.textContent = '';
    if (strong) statusEl.appendChild(el('strong', { text: strong }));
    if (text) statusEl.appendChild(document.createTextNode(text));
  }
  function counts(id) { var c = state.votes[id]; return c || { interesting: 0, rock: 0, tags: {} }; }
  function pct(n, d) { return d ? Math.round(100 * n / d) : 0; }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }

  function bar(cls, parts) {
    var b = el('div', { class: 'det-bar ' + cls });
    parts.forEach(function (p) { b.appendChild(el('i', { class: p.cls, style: 'width:' + p.w + '%' })); });
    return b;
  }

  function crowdBlock(it, host) {
    var c = counts(it.id), tot = c.interesting + c.rock;
    host.textContent = '';
    var grok = el('div', { class: 'det-row' }, [el('span', { text: 'Grok' }),
      el('div', { class: 'det-bar', role: 'img', 'aria-label': 'Grok scored this ' + it.grok_score + ' out of 10' }, [
        el('i', { class: 'grok', style: 'width:' + (it.grok_score * 10) + '%' }), el('em', { text: it.grok_score + ' / 10' })])]);
    var crowdBar = el('div', { class: 'det-bar', role: 'img', 'aria-label': tot ? pct(c.interesting, tot) + ' percent of ' + plural(tot, 'voter') + ' said interesting' : 'No votes yet' });
    if (tot) {
      crowdBar.appendChild(el('i', { class: 'yes', style: 'width:' + pct(c.interesting, tot) + '%' }));
      crowdBar.appendChild(el('i', { class: 'no', style: 'width:' + (100 - pct(c.interesting, tot)) + '%' }));
      crowdBar.appendChild(el('em', { text: pct(c.interesting, tot) + '% interesting · ' + plural(tot, 'vote') }));
    } else {
      crowdBar.appendChild(el('em', { text: state.backend === false ? 'Shared counts offline' : 'No votes yet' }));
    }
    host.appendChild(grok);
    host.appendChild(el('div', { class: 'det-row' }, [el('span', { text: 'Crowd' }), crowdBar]));
    var top = Object.keys(c.tags || {}).sort(function (a, b) { return c.tags[b] - c.tags[a]; }).slice(0, 3);
    if (top.length) host.appendChild(el('p', { class: 'det-crowdtags', text: 'Seen by the crowd: ' + top.map(function (t) { return t + ' (' + c.tags[t] + ')'; }).join(', ') }));
  }

  function card(it, rank) {
    var picked = [];                         // tags chosen before voting
    var mine = state.mine[it.id];
    var compare = el('div', { class: 'det-compare' });
    var help = el('p', { class: 'det-help', 'aria-live': 'polite' });
    function say(t) { help.className = 'det-help' + (/^Thanks/.test(t) ? ' ok' : /^(Too many|Voting|Could not|Not accepted)/.test(t) ? ' err' : ''); help.textContent = t; }
    var yes = el('button', { type: 'button', text: 'Interesting', 'aria-pressed': mine === 'interesting' ? 'true' : 'false' });
    var no = el('button', { type: 'button', text: 'Just a rock', 'aria-pressed': mine === 'rock' ? 'true' : 'false' });
    var tagList = el('ul', { class: 'det-tags', 'aria-label': 'What do you see? Optional, up to ' + MAX_TAGS });
    var tagBtns = (state.odd.tags || []).map(function (t) {
      var b = el('button', { type: 'button', text: t, 'aria-pressed': 'false' });
      b.addEventListener('click', function () {
        var i = picked.indexOf(t);
        if (i >= 0) picked.splice(i, 1); else if (picked.length < MAX_TAGS) picked.push(t); else { say('Pick up to ' + MAX_TAGS + ' tags.'); return; }
        b.setAttribute('aria-pressed', picked.indexOf(t) >= 0 ? 'true' : 'false'); say('');
      });
      tagList.appendChild(el('li', {}, [b]));
      return b;
    });
    function lock() { [yes, no].concat(tagBtns).forEach(function (b) { b.disabled = true; }); }
    if (mine) { lock(); say('You voted: ' + (mine === 'interesting' ? 'Interesting' : 'Just a rock') + '. One vote per photo in this browser.'); }

    function cast(vote, btn) {
      if (state.mine[it.id]) return;
      lock(); say('Sending your vote…');
      fetch(API + '/api/vote', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: it.id, vote: vote, tags: picked }) })
        .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); })
        .then(function (res) {
          if (res.status === 200 && res.body.ok) { state.votes[it.id] = res.body.counts; state.backend = true; done(vote, btn, 'Thanks. Your vote is counted.'); }
          else if (res.status === 429) { unlock(); say('Too many votes from your network just now. Try again in a few minutes.'); }
          else if (res.status >= 500 || res.status === 404) { localOnly(vote, btn); }
          else { unlock(); say('The vote was not accepted: ' + (res.body && res.body.error || 'unknown error') + '.'); }
        })
        .catch(function () { localOnly(vote, btn); });
    }
    function unlock() { [yes, no].concat(tagBtns).forEach(function (b) { b.disabled = false; }); }
    function localOnly(vote, btn) {
      state.backend = false;   // the shared counts stay as they were: nothing is faked locally
      done(vote, btn, 'Saved in this browser only: the shared vote counter is offline right now, so your vote is not counted for others.');
    }
    function done(vote, btn, msg) {
      state.mine[it.id] = vote; saveMine();
      btn.setAttribute('aria-pressed', 'true'); say(msg);
      crowdBlock(it, compare); renderBoard();
    }
    yes.addEventListener('click', function () { cast('interesting', yes); });
    no.addEventListener('click', function () { cast('rock', no); });
    crowdBlock(it, compare);

    var m = ['Sol ' + it.sol, MD.formatDate(it.earth_date), it.camera.replace(/_/g, ' ')].filter(Boolean).join(' · ');
    return el('article', { class: 'det-card', 'aria-label': 'Pick ' + rank }, [
      el('a', { class: 'det-photo', href: it.page_url, 'aria-label': 'Open this photo' }, [
        MD.lazyImg(it.image_url, 'Mars rover photo flagged by Grok: ' + it.grok_reason),
        el('span', { class: 'det-rank', text: 'Pick ' + rank })]),
      el('div', { class: 'det-body' }, [
        el('p', { class: 'det-meta' }, [el('span', { class: 'pill pill-' + it.rover, text: MD.ROVER_NAMES[it.rover] || it.rover }), ' ' + m + ' · ', el('a', { href: it.page_url, text: 'Photo page' })]),
        el('p', { class: 'det-score' }, ['Grok\u2019s unusualness', el('b', { text: it.grok_score + '/10' })]),
        el('p', { class: 'det-reason', text: it.grok_reason }),
        el('div', { class: 'det-vote', role: 'group', 'aria-label': 'Your vote' }, [yes, no]),
        el('p', { class: 'muted', style: 'font-size:.8rem;margin:.6rem 0 .5rem', text: 'What do you see? (optional, up to ' + MAX_TAGS + ')' }),
        tagList, help, compare])]);
  }

  function renderPicks() {
    var odd = state.odd, items = odd.items || [], byId = {};
    items.forEach(function (i) { byId[i.id] = i; });
    picksEl.textContent = '';
    if (!items.length) {
      document.getElementById('picks-date').textContent = '';
      note('First picks arrive with the next daily batch', 'No photo has an unusualness score from Grok yet. Scores come only from Grok\u2019s daily pass over the new rover photos; nothing is filled in by hand or by a script. Check back after the next batch, or follow the RSS feed.');
      return;
    }
    var p = odd.picks;
    if (!p || !p.ids.length) {
      note('No flagged photo yet', 'Grok has scored ' + plural(items.length, 'photo') + ', but none reached the flag level (' + FLAG_MIN + ' out of 10). Scored photos are in the dataset below.');
      return;
    }
    document.getElementById('picks-date').textContent = MD.formatDate(p.date);
    statusEl.className = 'det-note'; statusEl.textContent = '';
    if (state.backend === false) note('Voting is offline', 'The shared vote counter is not reachable right now. You can still vote: it is saved in this browser only.', 'warn');
    p.ids.forEach(function (id, n) { if (byId[id]) picksEl.appendChild(MD.reveal(card(byId[id], n + 1))); });
  }

  function renderBoard() {
    var items = (state.odd && state.odd.items) || [];
    var rows = items.map(function (it) { var c = counts(it.id); return { it: it, c: c, tot: c.interesting + c.rock }; })
      .filter(function (r) { return r.tot > 0; })
      .sort(function (a, b) { return b.c.interesting - a.c.interesting || b.tot - a.tot || b.it.grok_score - a.it.grok_score; })
      .slice(0, 15);
    boardEl.textContent = '';
    if (!rows.length) {
      MDUI.empty(boardEl, items.length ? 'No votes yet. Be the first on today\u2019s picks.' : 'The leaderboard fills once Grok\u2019s first picks arrive and people vote.');
      return;
    }
    var t = el('table', { class: 'det-table' });
    t.appendChild(el('thead', {}, [el('tr', {}, ['#', 'Photo', 'Grok says', 'Crowd', 'Votes'].map(function (h, i) { return el('th', { text: h, class: i === 2 ? 'hide-s' : null, scope: 'col' }); }))]));
    var tb = el('tbody');
    rows.forEach(function (r, n) {
      tb.appendChild(el('tr', {}, [
        el('td', { class: 'num', text: String(n + 1) }),
        el('td', {}, [el('a', { href: r.it.page_url }, [MD.lazyImg(r.it.thumb_url || r.it.image_url, 'Mars rover photo: ' + r.it.grok_reason)])]),
        el('td', { class: 'why hide-s' }, [el('b', { text: r.it.grok_score + '/10 ' }), r.it.grok_reason]),
        el('td', { class: 'num', text: pct(r.c.interesting, r.tot) + '% interesting' }),
        el('td', { class: 'num', text: String(r.tot) })]));
    });
    t.appendChild(tb);
    boardEl.appendChild(t);
  }

  function load() {
  var picksHost = document.getElementById('picks');
  statusEl.className = 'det-note'; statusEl.textContent = '';
  MDUI.skeleton(picksHost, { tiles: 3, lines: 2, label: 'Loading today\u2019s picks' });
  MDUI.skeleton(boardEl, { lines: 4 });
  Promise.all([
    MD.fetchJSON('data/oddities/oddities.json'),
    fetch(API + '/api/votes', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).catch(function () { return null; })
  ]).then(function (res) {
    state.odd = res[0];
    var v = res[1];
    if (v && v.enabled) { state.backend = true; state.votes = v.images || {}; } else { state.backend = false; }
    document.getElementById('data-count').textContent = String(state.odd.count || 0);
    MDUI.done(picksHost); MDUI.done(boardEl);
    picksHost.textContent = '';
    renderPicks(); renderBoard();
  }).catch(function () {
    statusEl.textContent = '';
    MDUI.error(picksHost, 'The list of flagged photos could not be loaded. Check your connection and try again.', load, 'Picks unavailable');
    boardEl.textContent = '';
  });
  }
  load();
  // The download links point at the live API; static copies of Grok's columns sit next to them.
  ['dl-csv', 'dl-json'].forEach(function (id) { var a = document.getElementById(id); a.setAttribute('href', API + '/' + a.getAttribute('href')); });
})();
