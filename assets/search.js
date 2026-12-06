/* Mars Diary search: tokenisation, stemming-lite, synonyms and ranking.
   Keep stem()/tokenize() in sync with scripts/mdlib/searchlib.py (tests/fixtures/stem_vectors.json checks both). */
(function (root) {
  'use strict';

  var STOPWORDS = new Set(('a an and are as at be but by for from has have in is it its of on or that the their there these this to was were with which while ' +
    'appears appear appearing seems image picture view shows show showing looks look visible').split(/\s+/));
  var VOWELS = 'aeiou';

  function endsWithAny(w, list) { for (var i = 0; i < list.length; i++) if (w.endsWith(list[i])) return true; return false; }
  function undouble(w) {
    if (w.length > 2 && w[w.length - 1] === w[w.length - 2] && ('lsz' + VOWELS).indexOf(w[w.length - 1]) === -1) return w.slice(0, -1);
    return w;
  }
  function stem(word) {
    var w = word.toLowerCase();
    if (w.length <= 3) return w;
    if (w.endsWith('ies') && w.length > 4) w = w.slice(0, -3) + 'y';
    else if (w.endsWith('sses')) w = w.slice(0, -2);
    else if (endsWithAny(w, ['ches', 'shes', 'xes', 'zes'])) w = w.slice(0, -2);
    else if (w.endsWith('s') && !endsWithAny(w, ['ss', 'us', 'is'])) w = w.slice(0, -1);
    if (w.endsWith('ing') && w.length > 5) w = undouble(w.slice(0, -3));
    else if (w.endsWith('ed') && w.length > 4) w = undouble(w.slice(0, -2));
    if (w.endsWith('e') && w.length > 3) w = w.slice(0, -1);
    return w;
  }
  function words(text) { return (text || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean); }
  function tokenize(text) {
    return words(text).filter(function (w) { return !STOPWORDS.has(w) && w.length > 1; }).map(stem);
  }

  /* Plain-English synonyms. Keys are lowercase words or phrases; values are alternative words/phrases. */
  var SYNONYMS = {
    'helicopter': ['ingenuity', 'aircraft', 'flight'],
    'ingenuity': ['helicopter'],
    'dust devil': ['whirlwind', 'vortex', 'dust column'],
    'whirlwind': ['dust devil', 'vortex'],
    'wheel tracks': ['tracks', 'tread', 'wheel marks'],
    'tracks': ['wheel tracks', 'tread'],
    'layered': ['layers', 'strata', 'stratified', 'bedding', 'laminated', 'slabs'],
    'layers': ['layered', 'strata', 'bedding'],
    'rocks': ['stone', 'boulder', 'pebble', 'outcrop', 'bedrock'],
    'rock': ['stone', 'boulder', 'pebble', 'outcrop', 'bedrock'],
    'sand': ['dune', 'ripple', 'dust', 'soil', 'regolith'],
    'dune': ['sand', 'ripple'],
    'sky': ['cloud', 'atmosphere', 'haze'],
    'clouds': ['sky', 'haze'],
    'hole': ['pit', 'drill', 'borehole', 'cavity'],
    'drill': ['borehole', 'drill hole', 'sample'],
    'arm': ['robotic arm', 'turret'],
    'selfie': ['rover hardware', 'turret'],
    'shadow': ['shade', 'silhouette'],
    'dark': ['underexposed', 'dim'],
    'bright': ['overexposed', 'washed'],
    'mountain': ['hill', 'ridge', 'butte', 'mesa'],
    'hill': ['mountain', 'ridge', 'butte', 'mesa', 'slope'],
    'hills': ['mountain', 'ridge', 'butte', 'mesa', 'slope'],
    'microscope': ['close-up', 'macro', 'hand lens'],
    'closeup': ['close-up', 'macro'],
    'wheel': ['tire', 'tyre'],
    'pebbles': ['gravel', 'stones'],
    'gravel': ['pebble', 'rock chips', 'rubble']
  };
  var WEIGHTS = { t: 3, x: 2, k: 1 };

  function stemList(text) { return tokenize(text); }

  /* Turn a query into groups. Each group = list of alternatives; each alternative = {stems:[...], w:weight}. */
  function parseQuery(q) {
    var lower = ' ' + (q || '').toLowerCase().replace(/[^a-z0-9\- ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
    var groups = [], used = {};
    // phrases first
    Object.keys(SYNONYMS).filter(function (k) { return k.indexOf(' ') > -1; }).forEach(function (phrase) {
      var re = new RegExp(' ' + phrase.split(' ').map(function (p) { return p.replace(/s$/, '') + 's?'; }).join(' ') + ' ');
      if (re.test(lower)) {
        lower = lower.replace(re, ' ');
        groups.push(makeGroup(phrase));
      }
    });
    words(lower).forEach(function (w) {
      if (STOPWORDS.has(w) || w.length < 2) return;
      groups.push(makeGroup(w));
    });
    return groups;
  }
  function makeGroup(term) {
    var alts = [{ stems: stemList(term), w: 1 }];
    var syn = SYNONYMS[term] || SYNONYMS[term.replace(/s$/, '')] || [];
    syn.forEach(function (s) { alts.push({ stems: stemList(s), w: 0.8 }); });
    alts = alts.filter(function (a) { return a.stems.length; });
    var all = {};
    alts.forEach(function (a) { a.stems.forEach(function (s) { all[s] = 1; }); });
    return { term: term, alts: alts, stems: Object.keys(all) };
  }

  function prepareDoc(d) {
    if (d._p) return d._p;
    d._p = {
      t: new Set((d.t || '').split(' ').filter(Boolean)),
      x: new Set((d.x || '').split(' ').filter(Boolean)),
      k: new Set((d.k || '').split(' ').filter(Boolean))
    };
    return d._p;
  }
  function stemWeight(p, s) {
    return p.t.has(s) ? WEIGHTS.t : p.x.has(s) ? WEIGHTS.x : p.k.has(s) ? WEIGHTS.k : 0;
  }
  /* Returns {score, matched, total} for a doc. */
  function scoreDoc(d, groups) {
    var p = prepareDoc(d), score = 0, matched = 0;
    groups.forEach(function (g) {
      var best = 0;
      g.alts.forEach(function (a) {
        var sum = 0, ok = true;
        for (var i = 0; i < a.stems.length; i++) {
          var wgt = stemWeight(p, a.stems[i]);
          if (!wgt) { ok = false; break; }
          sum += wgt;
        }
        if (ok) best = Math.max(best, sum * a.w);
      });
      if (best > 0) { matched++; score += best; }
    });
    return { score: score, matched: matched, total: groups.length };
  }
  /* Rank docs. Full matches (every word) first; if there are none, partial matches. */
  function search(docs, q) {
    var groups = parseQuery(q);
    if (!groups.length) return { results: [], partial: false, groups: groups };
    var scored = [];
    docs.forEach(function (d) {
      var r = scoreDoc(d, groups);
      if (r.matched) scored.push({ doc: d, score: r.score, matched: r.matched });
    });
    var full = scored.filter(function (r) { return r.matched === groups.length; });
    var list = full.length ? full : scored;
    list.sort(function (a, b) { return b.score - a.score || b.doc.s - a.doc.s || (a.doc.i < b.doc.i ? -1 : 1); });
    return { results: list, partial: !full.length && list.length > 0, groups: groups };
  }
  function highlightStems(groups) {
    var s = {};
    groups.forEach(function (g) { g.stems.forEach(function (x) { s[x] = 1; }); });
    return s;
  }
  /* Split text into [{text, hit}] pieces for safe highlighting (no innerHTML needed). */
  function highlightPieces(text, stemSet) {
    var out = [], re = /[A-Za-z0-9]+|[^A-Za-z0-9]+/g, m;
    while ((m = re.exec(text))) {
      var tok = m[0], isWord = /^[A-Za-z0-9]/.test(tok);
      var hit = isWord && !STOPWORDS.has(tok.toLowerCase()) && stemSet[stem(tok)] === 1;
      out.push({ text: tok, hit: hit });
    }
    return out;
  }

  var api = { stem: stem, tokenize: tokenize, words: words, parseQuery: parseQuery, search: search, scoreDoc: scoreDoc,
    highlightStems: highlightStems, highlightPieces: highlightPieces, SYNONYMS: SYNONYMS, STOPWORDS: STOPWORDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MDSearch = api;
})(typeof window !== 'undefined' ? window : globalThis);
