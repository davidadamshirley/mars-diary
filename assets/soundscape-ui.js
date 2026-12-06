/* Shared UI helpers for Mars Soundscape: data loading, the visualiser and the "what you are hearing" list. */
(function (root) {
  'use strict';
  var UI = {};

  var cache = {};
  function once(key, fn) { return cache[key] || (cache[key] = fn()); }
  function getJSON(path) {
    return fetch(path, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(path + ' ' + r.status); return r.json(); });
  }
  /** Load features, weather and the real-audio catalogue. Missing files degrade gracefully. */
  UI.loadData = function () {
    return once('data', function () {
      return Promise.all([
        getJSON('data/soundscape/features.json').then(function (j) { return j.images || {}; }).catch(function () { return {}; }),
        getJSON('data/soundscape/weather.json').then(function (j) { return j.sols || {}; }).catch(function () { return {}; }),
        getJSON('data/soundscape/real-audio.json').then(function (j) { return j.clips || {}; }).catch(function () { return {}; })
      ]).then(function (r) { return { features: r[0], weather: r[1], clips: r[2] }; });
    });
  };
  UI.itemFor = function (image, data) {
    return { image: image, features: data.features[image.id], weather: data.weather[image.rover + '-' + image.sol] };
  };

  /** Draw a calm spectrum + waveform line from an AnalyserNode. Returns stop(). Honours reduced motion. */
  UI.visualiser = function (canvas, getAnalyser) {
    var ctx2 = canvas.getContext('2d'), raf = 0, run = true;
    var reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var freq = null, wave = null;
    function size() {
      var dpr = Math.min(root.devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      return { w: canvas.width, h: canvas.height, dpr: dpr };
    }
    function frame() {
      if (!run) return;
      raf = root.requestAnimationFrame(frame);
      var s = size(), a = getAnalyser();
      ctx2.clearRect(0, 0, s.w, s.h);
      if (!a) return;
      if (!freq) { freq = new Uint8Array(a.frequencyBinCount); wave = new Uint8Array(a.fftSize); }
      a.getByteFrequencyData(freq); a.getByteTimeDomainData(wave);
      // spectrum: the first ~half of the bins (up to about 10 kHz), mirrored from the centre
      var bars = 64, usable = Math.floor(freq.length * 0.5), mid = s.w / 2, bw = (s.w / 2) / bars;
      ctx2.fillStyle = 'rgba(255,255,255,.55)';
      for (var i = 0; i < bars; i++) {
        var v = freq[Math.floor(Math.pow(i / bars, 1.6) * usable)] / 255;
        var h = Math.max(1 * s.dpr, v * v * s.h * 0.9);
        ctx2.fillRect(mid + i * bw, s.h - h, Math.max(1, bw - 2 * s.dpr), h);
        ctx2.fillRect(mid - (i + 1) * bw, s.h - h, Math.max(1, bw - 2 * s.dpr), h);
      }
      // waveform
      ctx2.strokeStyle = 'rgba(255,255,255,.9)'; ctx2.lineWidth = 1.2 * s.dpr; ctx2.beginPath();
      for (var x = 0; x < s.w; x += 2 * s.dpr) {
        var y = wave[Math.floor(x / s.w * wave.length)] / 255;
        var py = s.h * 0.5 + (y - 0.5) * s.h * 0.8;
        if (x === 0) ctx2.moveTo(x, py); else ctx2.lineTo(x, py);
      }
      ctx2.stroke();
    }
    if (reduce) {                       // draw a still frame only, once per second
      var t = root.setInterval(function () { var a = getAnalyser(); if (a) { run = true; frame(); run = false; } }, 1000);
      return function () { root.clearInterval(t); };
    }
    frame();
    return function () { run = false; root.cancelAnimationFrame(raf); };
  };

  /** Render the layer list for a plan. `realKey`/`clips` add the labelled REAL row. */
  UI.renderLayers = function (ul, plan, realKey, clips) {
    ul.innerHTML = '';
    var el = root.MD.el;
    plan.layers.forEach(function (l) {
      ul.appendChild(el('li', {}, [
        el('span', { class: 'nm', text: l.name }),
        el('span', { class: 'bar' }, [el('i', { style: 'width:' + Math.round(l.level * 100) + '%' })]),
        el('span', { class: 'tag', text: 'GENERATED' }),
        el('span', { class: 'why', text: l.why })]));
    });
    if (realKey && clips && clips[realKey]) {
      var c = clips[realKey];
      ul.appendChild(el('li', {}, [
        el('span', { class: 'nm', text: 'Real Mars audio' }),
        el('span', { class: 'bar' }, [el('i', { style: 'width:80%' })]),
        el('span', { class: 'tag real', text: 'REAL' }),
        el('span', { class: 'why', text: 'NASA recording: ' + c.title + ', recorded ' + c.recorded + '. Credit ' + c.credit + '.' })]));
    }
  };

  UI.windLine = function (plan) {
    var i = plan.inputs;
    return 'Wind about ' + i.windMps + ' m/s. ' + i.windNote + (i.measured ? '' : ' Picture features were not available for this image, so defaults were used.');
  };

  UI.fadeFor = function (plan) { return Math.min(5, plan.duration / 3); };

  root.MDSoundUI = UI;
})(typeof self !== 'undefined' ? self : this);
