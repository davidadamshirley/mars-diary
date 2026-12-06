/* "Listen" button for image.html. Adds a button next to the image links and a small player panel.
 * The audio engine is loaded only when someone presses Listen. */
(function () {
  'use strict';
  var content = document.getElementById('content');
  if (!content) return;
  var id = new URLSearchParams(location.search).get('id');
  var scripts = ['assets/soundscape-engine.js', 'assets/soundscape-ui.js'];

  var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'assets/soundscape.css'; document.head.appendChild(css);

  function load(src) {
    return new Promise(function (res, rej) {
      if (document.querySelector('script[data-ss="' + src + '"]')) return res();
      var s = document.createElement('script'); s.src = src; s.setAttribute('data-ss', src); s.onload = res; s.onerror = rej; document.head.appendChild(s);
    });
  }
  function mount() {
    var links = content.querySelector('.links'), desc = content.querySelector('.desc');
    if (!links || !desc || links.querySelector('.listen-btn') || /^awaiting/i.test(desc.textContent)) return;
    var MD = window.MD, el = MD.el;
    var btn = el('button', { type: 'button', class: 'btn listen-btn', 'aria-pressed': 'false', text: '\u25B6 Listen' });
    links.insertBefore(btn, links.firstChild);

    var box = el('div', { class: 'listen-box', hidden: true }, [
      el('strong', { text: 'Generated from this image' }),
      el('canvas', { 'aria-hidden': 'true' }),
      el('ul', { class: 'ss-layers' }),
      el('p', { class: 'fine', 'data-role': 'wind' }),
      el('p', { class: 'fine', text: 'This sound is generated from the picture and its description. It is not a recording of Mars. ' }, [
        el('a', { href: 'soundscape.html#how', text: 'How this works' }), ' · ', el('a', { href: 'soundscape.html', text: 'Keep listening: drift through today\u2019s photos' })])
    ]);
    var prov = content.querySelector('.prov-box');
    (prov && prov.parentNode ? prov.parentNode : links.parentNode).insertBefore(box, links);

    var player = null, stopViz = null, playing = false;
    function stop() {
      if (player) player.stop();
      if (stopViz) { stopViz(); stopViz = null; }
      playing = false; btn.textContent = '\u25B6 Listen'; btn.setAttribute('aria-pressed', 'false');
    }
    // Engine and data are loaded up front (small files) so the AudioContext can be created
    // synchronously inside the tap, which iOS and Android browsers require.
    var ready = Promise.all(scripts.map(load)).then(function () {
      var P = MD.parseId(id);
      return Promise.all([window.MDSoundUI.loadData(), MD.fetchJSON('data/sols/' + P.rover + '/' + P.sol + '.json')]);
    }).then(function (r) {
      var im = r[1].images.filter(function (i) { return i.id === id; })[0];
      return im && im.description ? { data: r[0], item: window.MDSoundUI.itemFor(im, r[0]) } : null;
    }).catch(function () { return null; });
    btn.disabled = true;
    ready.then(function (r) { if (!r) { btn.textContent = 'Listen unavailable'; return; } btn.disabled = false; });

    btn.addEventListener('click', function () {
      if (playing) { stop(); return; }
      ready.then(function (r) {
        if (!r) return;
        var ac = window.AudioContext || window.webkitAudioContext;
        if (!ac) { btn.textContent = 'Audio not supported'; btn.disabled = true; return; }
        var plan = window.MDSound.buildPlan(r.item.image, r.item.features, r.item.weather);
        player = player || new window.MDSound.Player({ mars: true, real: false, volume: 0.8, realClips: r.data.clips, crossfade: 3, onEnd: stop });
        player.init();
        player.start([r.item], 0, true);
        box.hidden = false;
        window.MDSoundUI.renderLayers(box.querySelector('.ss-layers'), plan, null, r.data.clips);
        box.querySelector('[data-role=wind]').textContent = window.MDSoundUI.windLine(plan);
        stopViz = window.MDSoundUI.visualiser(box.querySelector('canvas'), function () { return player.analyser(); });
        playing = true; btn.textContent = '\u25A0 Stop'; btn.setAttribute('aria-pressed', 'true');
      });
    });
  }
  mount();
  new MutationObserver(mount).observe(content, { childList: true, subtree: true });
})();
