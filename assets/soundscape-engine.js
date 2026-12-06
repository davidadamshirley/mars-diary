/* Mars Soundscape engine.
 *
 * A deterministic sonification of one Mars Diary photo. The same inputs always give the same sound:
 * every random choice comes from a PRNG seeded by the image id. No server, no model calls, no
 * Math.random. The sound is GENERATED from the picture and its Grok description; it is not a
 * recording (except the clearly labelled real NASA clips offered as a separate layer).
 *
 *   plan  = MDSound.buildPlan(image, features, weather)   pure function -> plain JSON "score"
 *   scene = MDSound.renderScene(ctx, buses, plan, t0)     schedules Web Audio nodes (live or offline)
 *   MDSound.Player                                        browser player with crossfades, analyser, volume
 *
 * Works in browsers and in Node (for tests): plan building has no DOM or audio dependencies.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MDSound = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ determinism */
  function hash32(str) {            // FNV-1a
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  function prng(seed) {             // mulberry32
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  /* ---------------------------------------------------------- description -> tags */
  // Each category: words found in the Grok description text, its tags and its feature list.
  var LEXICON = {
    rock:     /\b(rock|rocks|rocky|boulder|boulders|stone|stones|outcrop|outcrops|ledge|ledges|cliff|slab|slabs|crag|craggy|bedrock|layer|layers|layered|ridge|butte|mesa|fragment|fragments|cobble|cobbles|vein|veins|pebble|pebbles|ventifact)\b/g,
    sand:     /\b(sand|sandy|dune|dunes|ripple|ripples|regolith|soil|gravel|grit|gritty|granular|grain|grains|grainy|pebbly|loose|ground|terrain|surface)\b/g,
    dust:     /\b(dust|dusty|haze|hazy|whirlwind|devil|devils|plume|plumes|dusting|fine)\b/g,
    sky:      /\b(sky|skies|cloud|clouds|horizon|atmosphere|sun|sunset|sunrise|dawn|dusk|distant|vista|panorama|rim|crater rim|hills)\b/g,
    hardware: /\b(rover|deck|arm|turret|mast|camera|calibration|target|hazcam|bit|drill|drilled|borehole|tube|sample|cache|helicopter|ingenuity|instrument|cable|bracket|wheel|wheels|metal|hardware|shadow of the rover|fiducial|sundial)\b/g,
    tracks:   /\b(track|tracks|tread|treads|trail|drive|driving|imprint|imprints|furrow|rut)\b/g,
    closeup:  /\b(close-up|closeup|microscopic|macro|texture|textured|pitted|pits|speckled|crystal|crystals|mineral|minerals|detail|magnified|telescopic|zoomed)\b/g,
    dark:     /\b(dark|darkness|night|shadow|shadows|shadowed|underexposed|dim|black)\b/g,
    helicopter: /\b(helicopter|ingenuity|rotor|blade|airfield)\b/g,
    wind:     /\b(wind|windblown|wind-blown|gust|gusts|swirl|swirls|streak|streaks|streaked)\b/g
  };
  var CAMERA_HINTS = [
    [/HAZCAM/, { hardware: 0.35, sand: 0.3, rock: 0.2 }],
    [/NAVCAM|NAV_/, { sky: 0.25, rock: 0.15 }],
    [/MASTCAM|MCZ|MAST/, { sky: 0.3 }],
    [/SKYCAM/, { sky: 0.7, wind: 0.3 }],
    [/SUPERCAM|CHEMCAM|RMI/, { closeup: 0.5, rock: 0.4 }],
    [/SHERLOC|WATSON|ACI|MAHLI|MARDI/, { closeup: 0.8, sand: 0.3 }],
    [/PIXL|MCC/, { closeup: 0.8, rock: 0.3 }],
    [/CACHECAM/, { hardware: 0.7 }],
    [/EDL|PARACHUTE|DESCENT/, { sky: 0.4, wind: 0.3 }],
    [/LCAM|RDCAM|HELI|RTE/, { helicopter: 0.3, sky: 0.3 }]
  ];

  function textOf(image) {
    var d = image && image.description;
    if (!d) return '';
    var parts = [d.text || ''];
    if (d.tags) parts.push(d.tags.join(' '));
    if (d.features) parts.push(d.features.join(' '));
    return parts.join(' . ').toLowerCase();
  }

  /** Derive category weights (0..1) from the existing description text, tags and camera. No model calls. */
  function deriveTags(image) {
    var txt = textOf(image), w = {}, hits = {};
    Object.keys(LEXICON).forEach(function (k) {
      var m = txt.match(LEXICON[k]) || [];
      hits[k] = m.length;
      w[k] = clamp(m.length / 3, 0, 1);       // 3+ mentions = full weight
    });
    var cam = (image && image.camera) || '';
    CAMERA_HINTS.forEach(function (h) {
      if (h[0].test(cam)) Object.keys(h[1]).forEach(function (k) { w[k] = clamp((w[k] || 0) + h[1][k], 0, 1); });
    });
    return { weights: w, hits: hits };
  }

  /* ---------------------------------------------------------------- musical scales */
  var SCALES = {
    warm: [0, 3, 5, 7, 10],        // minor pentatonic: earthy, warm images
    neutral: [0, 2, 5, 7, 9],      // major-ish pentatonic
    cool: [0, 2, 4, 7, 11]         // open, airy (maj7 pentatonic)
  };

  /* ---------------------------------------------------------------- the score */
  var DEFAULT_FEATURES = { brightness: 0.5, contrast: 0.3, saturation: 0.3, warmth: 0.4, edge: 0.12, texture: 0.3, horizon: null, sky: 0, profile: null, mono: false, round: false };

  /**
   * Build a deterministic "score" for one image. Pure: image + features + weather in, JSON out.
   * `features` come from data/soundscape/features.json (measured from the picture).
   * `weather` comes from data/soundscape/weather.json for the image's sol.
   */
  function buildPlan(image, features, weather) {
    var f = {}, k;
    for (k in DEFAULT_FEATURES) f[k] = DEFAULT_FEATURES[k];
    var haveFeatures = !!features;
    if (features) for (k in features) if (features[k] !== undefined && features[k] !== null) f[k] = features[k];
    if (features && features.horizon === null) f.horizon = null;
    var id = (image && image.id) || 'unknown';
    var t = deriveTags(image);
    var tw = t.weights;
    var rnd = prng(hash32('mars-soundscape/v1/' + id));

    // texture of the picture raises "grit"; sky comes from the measured sky fraction and sky words
    var rock = clamp(0.25 + tw.rock * 0.75 + (f.contrast - 0.3) * 0.3, 0, 1);
    var sand = clamp(tw.sand * 0.7 + f.edge * 0.9 + tw.tracks * 0.3, 0, 1);
    var dust = clamp(tw.dust * 0.8 + (f.warmth > 0.6 ? 0.1 : 0) + (1 - f.contrast) * 0.15, 0, 1);
    var sky = clamp(f.sky * 0.9 + tw.sky * 0.6, 0, 1);
    var hardware = clamp(tw.hardware, 0, 1);
    var closeup = clamp(tw.closeup, 0, 1);
    var dark = clamp(tw.dark * 0.5 + (0.45 - f.brightness) * 1.2, 0, 1);

    var windMps = weather && isFinite(weather.wind_mps) ? weather.wind_mps : 3.5;
    var windNorm = clamp(windMps / 10, 0.05, 1);               // 10 m/s = full storm gust bed
    var windWord = tw.wind * 0.25 + tw.dust * 0.1;

    // pitch: darker picture, lower root. Warmer, more orange picture, minor scale.
    var root = Math.round(lerp(31, 45, clamp(f.brightness * 1.3, 0, 1)));   // MIDI note ~ 49 Hz .. 110 Hz
    var scaleName = f.warmth > 0.45 ? 'warm' : f.warmth < 0.2 ? 'cool' : 'neutral';
    var scale = SCALES[scaleName];

    var dur = Math.round(clamp(20 + 20 * (0.45 * f.edge * 2 + 0.3 * sky + 0.25 * f.contrast), 20, 40));

    var plan = {
      version: 1, id: id, rover: image && image.rover, sol: image && image.sol, camera: image && image.camera,
      seed: hash32('mars-soundscape/v1/' + id), duration: dur,
      inputs: {
        measured: haveFeatures,
        features: { brightness: f.brightness, contrast: f.contrast, warmth: f.warmth, edge: f.edge, texture: f.texture, horizon: f.horizon, sky: f.sky, saturation: f.saturation, mono: f.mono },
        tags: tw, windMps: windMps, windSource: (weather && weather.wind_source) || 'default',
        windNote: (weather && weather.wind_note) || 'No weather record for this sol; a default of 3.5 m/s was used.'
      },
      root: root, scaleName: scaleName, scale: scale,
      profile: (f.profile && f.profile.length) ? f.profile : fallbackProfile(rnd),
      levels: {
        drone: 0.35 + 0.65 * rock,
        wind: 0.12 + 0.55 * windNorm + windWord,
        hiss: 0.6 * dust + 0.15 * sand,
        grain: 0.15 + 0.7 * sand * (0.4 + 0.6 * (f.texture || 0)) + 0.4 * closeup * f.edge,
        pad: 0.12 + 0.6 * sky,
        ticks: hardware * 0.7 + (closeup > 0.6 ? 0.15 : 0),
        melody: 0.35 + 0.35 * f.contrast
      },
      dark: dark,
      droneCutoff: Math.round(lerp(110, 520, clamp(f.brightness * 1.4, 0, 1))),
      hissFreq: Math.round(lerp(650, 1900, clamp(f.texture, 0, 1))),
      windRate: +(0.22 + 0.9 * windNorm).toFixed(3),            // gusts per second
      windPeak: +clamp(0.3 + windNorm * 0.9, 0.3, 1).toFixed(3),
      grainPerSec: +clamp(1.5 + 16 * sand * (0.4 + (f.edge || 0)) + 6 * closeup, 1, 20).toFixed(2),
      horizonPitch: f.horizon === null ? 0.5 : 1 - f.horizon,   // high horizon (more ground) = lower pad
      tickCount: Math.round(hardware * 14 + (closeup > 0.6 ? 3 : 0)),
      helicopter: tw.helicopter > 0.3,
      real: chooseRealClip(image, tw, dust)
    };
    plan.layers = describeLayers(plan);
    return plan;
  }

  function fallbackProfile(rnd) {
    var p = []; var v = rnd();
    for (var i = 0; i < 16; i++) { v = clamp(v + (rnd() - 0.5) * 0.5, 0, 1); p.push(+v.toFixed(3)); }
    return p;
  }

  /** Which real NASA clip (if any) best matches this photo. */
  function chooseRealClip(image, tw, dust) {
    var cam = (image && image.camera) || '';
    if (/SUPERCAM|CHEMCAM|RMI/.test(cam)) return 'laser';
    if (dust > 0.55 || tw.wind > 0.6) return 'dustdevil';
    if (tw.sky > 0.45 || /NAVCAM|MASTCAM|MCZ|SKYCAM/.test(cam)) return 'wind';
    return 'firstsounds';
  }

  /** Human-readable explanation of which layer is on and why, for the UI. */
  function describeLayers(p) {
    var t = p.inputs.tags, f = p.inputs.features, out = [];
    function add(name, level, why) { out.push({ name: name, level: +clamp(level, 0, 1).toFixed(2), why: why, kind: 'generated' }); }
    add('Rock drone', p.levels.drone, 'rock words in the description (' + pct(t.rock) + ') and ' + (f.contrast > 0.4 ? 'high' : 'low') + ' contrast; pitch follows brightness');
    add('Wind', p.levels.wind, 'about ' + p.inputs.windMps + ' m/s (' + (p.inputs.windSource === 'model' ? 'estimated' : 'measured') + ')');
    add('Dust hiss', p.levels.hiss, 'dust words (' + pct(t.dust) + ') and low contrast');
    add('Grit crackle', p.levels.grain, 'edge density of the picture ' + pct(f.edge * 2) + (t.sand > 0.2 ? ' plus sand/ground words' : ''));
    add('Sky pad', p.levels.pad, f.sky > 0 ? 'sky covers about ' + pct(f.sky) + ' of the frame' : 'little or no sky in frame');
    add('Rover ticks', p.levels.ticks, t.hardware > 0.2 ? 'rover hardware words in the description' : 'no rover hardware mentioned');
    add('Image-scan melody', p.levels.melody, 'brightness across the picture, left to right, picks the notes (' + p.scaleName + ' scale)');
    return out;
  }
  function pct(x) { return Math.round(clamp(x, 0, 1) * 100) + '%'; }

  /* ------------------------------------------------------------ audio graph pieces */
  var noiseCache = (typeof WeakMap !== 'undefined') ? new WeakMap() : null;

  /** Seeded brown + white noise buffers, cached per audio context. */
  function noiseBuffers(ctx) {
    var c = noiseCache && noiseCache.get(ctx);
    if (c) return c;
    var sr = ctx.sampleRate, n = sr * 4;
    var rnd = prng(0xC0FFEE);
    var white = ctx.createBuffer(1, n, sr), brown = ctx.createBuffer(1, n, sr);
    var w = white.getChannelData(0), b = brown.getChannelData(0), last = 0;
    for (var i = 0; i < n; i++) {
      var x = rnd() * 2 - 1;
      w[i] = x;
      last = (last + 0.02 * x) / 1.02;
      b[i] = last * 3.5;
    }
    // equal-power loop seam: crossfade the last 0.1 s into the first 0.1 s
    var xf = Math.floor(sr * 0.1);
    [w, b].forEach(function (d) {
      for (var j = 0; j < xf; j++) {
        var a = j / xf;
        d[j] = d[j] * Math.sqrt(a) + d[n - xf + j] * Math.sqrt(1 - a);
      }
    });
    c = { white: white, brown: brown };
    if (noiseCache) noiseCache.set(ctx, c);
    return c;
  }
  function noiseSource(ctx, kind, rnd) {
    var s = ctx.createBufferSource();
    s.buffer = noiseBuffers(ctx)[kind];
    s.loop = true;
    s.loopStart = 0; s.loopEnd = s.buffer.duration - 0.1;
    return { node: s, offset: rnd() * 3 };
  }

  /**
   * The "thin Martian atmosphere" bus. Mars's CO2 air is ~1% of Earth's pressure; measurements by
   * Perseverance's microphone show high frequencies are absorbed strongly. We model that with two
   * cascaded low-pass filters. `setMars(false)` crossfades to Earth-air for comparison.
   */
  function createGeneratedBus(ctx, destination) {
    var input = ctx.createGain();
    var lp1 = ctx.createBiquadFilter(); lp1.type = 'lowpass'; lp1.frequency.value = 2400; lp1.Q.value = 0.5;
    var lp2 = ctx.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = 1500; lp2.Q.value = 0.4;
    var shelf = ctx.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 900; shelf.gain.value = -9;
    var mars = ctx.createGain(), earth = ctx.createGain();
    input.connect(lp1); lp1.connect(lp2); lp2.connect(shelf); shelf.connect(mars);
    input.connect(earth);
    mars.connect(destination); earth.connect(destination);
    earth.gain.value = 0;
    return {
      input: input,
      setMars: function (on, t) {
        t = t === undefined ? ctx.currentTime : t;
        mars.gain.cancelScheduledValues(t); earth.gain.cancelScheduledValues(t);
        mars.gain.setTargetAtTime(on ? 1 : 0, t, 0.15);
        earth.gain.setTargetAtTime(on ? 0 : 0.8, t, 0.15);
      }
    };
  }

  /** Master section: compressor -> gain -> analyser -> destination. */
  function createMaster(ctx, destination, opts) {
    opts = opts || {};
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 3; comp.attack.value = 0.02; comp.release.value = 0.4;
    var gain = ctx.createGain(); gain.gain.value = opts.volume === undefined ? 0.8 : opts.volume;
    var analyser = ctx.createAnalyser(); analyser.fftSize = 1024; analyser.smoothingTimeConstant = 0.82;
    comp.connect(gain); gain.connect(analyser); analyser.connect(destination);
    var generated = createGeneratedBus(ctx, comp);
    var realBus = ctx.createGain(); realBus.gain.value = 1; realBus.connect(comp);
    return { input: comp, gain: gain, analyser: analyser, generated: generated.input, setMars: generated.setMars, real: realBus };
  }

  /* ------------------------------------------------------------------- one scene */
  /**
   * Schedule one scene starting at ctx time `t0`. All automation is set up front, so this runs
   * identically on a live AudioContext and on an OfflineAudioContext.
   *   buses = { generated: AudioNode, real: AudioNode }
   *   opts  = { fade: seconds, realBuffer: AudioBuffer|null, realLevel: 0..1 }
   * Returns { end, stop(t) }.
   */
  function renderScene(ctx, buses, plan, t0, opts) {
    opts = opts || {};
    var dur = plan.duration, fade = Math.min(opts.fade === undefined ? 5 : opts.fade, dur / 3);
    var rnd = prng(plan.seed);
    var L = plan.levels;
    var darkGain = 1 - 0.35 * plan.dark;
    var sources = [];
    function track(n) { sources.push(n); return n; }

    var scene = ctx.createGain();
    // equal-power crossfade curves (sin in, cos out) so overlapping scenes keep a steady loudness
    var cin = new Float32Array(64), cout = new Float32Array(64);
    for (var ci = 0; ci < 64; ci++) { cin[ci] = Math.sin(ci / 63 * Math.PI / 2); cout[ci] = Math.cos(ci / 63 * Math.PI / 2); }
    scene.gain.setValueAtTime(0, t0);
    scene.gain.setValueCurveAtTime(cin, t0, fade);
    scene.gain.setValueAtTime(1, t0 + fade);
    scene.gain.setValueCurveAtTime(cout, t0 + dur - fade, fade);
    scene.gain.setValueAtTime(0, t0 + dur);
    scene.connect(buses.generated);
    var tEnd = t0 + dur + 0.05;

    function osc(type, freq, dest, t1, t2) {
      var o = track(ctx.createOscillator()); o.type = type; o.frequency.value = freq; o.connect(dest);
      o.start(t1 === undefined ? t0 : t1); o.stop(t2 === undefined ? tEnd : t2); return o;
    }
    function lfo(rate, depth, param, phaseT) {
      var o = track(ctx.createOscillator()), g = ctx.createGain();
      o.frequency.value = rate; g.gain.value = depth; o.connect(g); g.connect(param); o.start(t0); o.stop(tEnd); return o;
    }
    function pan(node, p) {
      if (!ctx.createStereoPanner) return node;
      var sp = ctx.createStereoPanner(); sp.pan.value = clamp(p, -1, 1); node.connect(sp); return sp;
    }

    /* 1. Rock drone: detuned saw stack + sub sine, low-passed by picture brightness. */
    (function () {
      var g = ctx.createGain(); g.gain.value = 0.11 * L.drone * darkGain;
      var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = plan.droneCutoff; lp.Q.value = 2.2;
      lfo(0.03 + rnd() * 0.05, plan.droneCutoff * 0.35, lp.frequency);
      var f0 = mtof(plan.root);
      [-6, 0, 7].forEach(function (cents) {
        var o = osc('sawtooth', f0, lp); o.detune.value = cents;
      });
      osc('sine', f0 / 2, g);
      var fifth = osc('triangle', f0 * 1.5, lp); fifth.detune.value = 3;
      lp.connect(g);
      var trem = ctx.createGain(); trem.gain.value = 1; g.connect(trem);
      lfo(0.08 + rnd() * 0.07, 0.25, trem.gain);
      trem.connect(scene);
    })();

    /* 2. Wind: brown noise, gust envelopes scaled by wind speed, filter opens with each gust. */
    (function () {
      var ns = noiseSource(ctx, 'brown', rnd); track(ns.node);
      var lp = ctx.createBiquadFilter(); lp.type = 'bandpass'; lp.frequency.value = 220; lp.Q.value = 0.7;
      var g = ctx.createGain(); g.gain.value = 0.0001;
      ns.node.connect(lp); lp.connect(g);
      var bed = 0.05 + 0.1 * (plan.inputs.windMps / 10);
      var base = 0.5 * L.wind;
      g.gain.setValueAtTime(bed * L.wind, t0);
      lp.frequency.setValueAtTime(180, t0);
      var t = t0 + rnd() * 2, gusts = 0;
      while (t < t0 + dur - 2 && gusts < 40) {
        var up = 1.2 + rnd() * 2.5, down = 2 + rnd() * 4, peak = base * plan.windPeak * (0.5 + rnd() * 0.7);
        g.gain.setTargetAtTime(peak, t, up / 3);
        g.gain.setTargetAtTime(bed * L.wind, t + up, down / 3);
        lp.frequency.setTargetAtTime(220 + 900 * plan.windPeak * (0.4 + rnd() * 0.6), t, up / 3);
        lp.frequency.setTargetAtTime(180, t + up, down / 3);
        t += (up + down) * (0.55 + rnd() * 0.7) / (0.6 + plan.windRate);
        gusts++;
      }
      ns.node.start(t0, ns.offset); ns.node.stop(tEnd);
      var sp = pan(g, rnd() * 0.8 - 0.4); sp.connect(scene);
      if (sp !== g) lfo(0.05, 0.35, sp.pan);
    })();

    /* 3. Dust and sand hiss: band-passed white noise with slow swell. */
    if (L.hiss > 0.03) (function () {
      var ns = noiseSource(ctx, 'white', rnd); track(ns.node);
      var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 400;
      var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = plan.hissFreq; bp.Q.value = 0.9;
      var g = ctx.createGain(); g.gain.value = 0.045 * L.hiss * darkGain;
      ns.node.connect(hp); hp.connect(bp); bp.connect(g);
      lfo(0.11 + rnd() * 0.1, 0.03 * L.hiss, g.gain);
      lfo(0.05, plan.hissFreq * 0.25, bp.frequency);
      ns.node.start(t0, ns.offset); ns.node.stop(tEnd);
      g.connect(scene);
    })();

    /* 4. Grit crackle: sparse noise grains. Density comes from the picture's edge density. */
    (function () {
      var bufs = noiseBuffers(ctx).white, n = Math.min(Math.round(plan.grainPerSec * dur), 480);
      for (var i = 0; i < n; i++) {
        var t = t0 + rnd() * dur, len = 0.008 + rnd() * 0.03;
        var s = track(ctx.createBufferSource()); s.buffer = bufs;
        var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 500 + rnd() * 1700; bp.Q.value = 2 + rnd() * 5;
        var g = ctx.createGain(), amp = 0.05 * L.grain * (0.3 + rnd() * 0.7) * darkGain;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(amp, t + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, t + len);
        s.connect(bp); bp.connect(g);
        var p = pan(g, rnd() * 1.6 - 0.8); p.connect(scene);
        s.start(t, rnd() * 3, len + 0.05);
      }
    })();

    /* 5. Sky pad: soft sines. Horizon height picks the pitch; more sky, louder. */
    if (L.pad > 0.1) (function () {
      var f0 = mtof(plan.root + 24 + plan.scale[Math.floor(plan.horizonPitch * (plan.scale.length - 0.01))]);
      var g = ctx.createGain(); g.gain.value = 0.0001;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.045 * L.pad, t0 + dur * 0.4);
      g.gain.linearRampToValueAtTime(0.02 * L.pad, t0 + dur);
      [1, 1.5, 2.01].forEach(function (mult, i) {
        var o = osc('sine', f0 * mult, g); o.detune.value = (i - 1) * 4;
      });
      lfo(0.07, 0.01 * L.pad, g.gain);
      var sp = pan(g, -0.3); sp.connect(scene);
    })();

    /* 6. Rover ticks and whirs: pings in a Mars-friendly band, plus the occasional actuator whir. */
    (function () {
      for (var i = 0; i < plan.tickCount; i++) {
        var t = t0 + 1 + rnd() * (dur - 2), kind = rnd() < 0.22 ? 'whir' : 'ping';
        var g = ctx.createGain(), amp = 0.07 * L.ticks * (0.5 + rnd() * 0.5);
        var pn = pan(g, rnd() * 1.6 - 0.8); pn.connect(scene);
        if (kind === 'ping') {
          var o = track(ctx.createOscillator()); o.type = 'sine';
          var fq = mtof(plan.root + 36 + plan.scale[Math.floor(rnd() * plan.scale.length)]);
          o.frequency.value = fq; o.connect(g);
          g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(amp, t + 0.004);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
          o.start(t); o.stop(t + 0.4);
        } else {
          var w = track(ctx.createOscillator()); w.type = 'sawtooth';
          var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 6; bp.frequency.value = 600;
          var f1 = 160 + rnd() * 120;
          w.frequency.setValueAtTime(f1, t); w.frequency.linearRampToValueAtTime(f1 * (1.3 + rnd() * 0.5), t + 0.5);
          bp.frequency.setValueAtTime(500, t); bp.frequency.linearRampToValueAtTime(1100, t + 0.5);
          w.connect(bp); bp.connect(g);
          g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(amp * 0.8, t + 0.08);
          g.gain.linearRampToValueAtTime(0.0001, t + 0.55);
          w.start(t); w.stop(t + 0.6);
        }
      }
    })();

    /* 7. Image-scan melody: 16 vertical bands, left to right. Brighter band = higher scale note. */
    (function () {
      var n = plan.profile.length, step = (dur - 3) / n, scale = plan.scale;
      for (var i = 0; i < n; i++) {
        if (rnd() < 0.3) continue;                          // leave some air
        var v = plan.profile[i], t = t0 + 1.5 + i * step + rnd() * 0.2;
        var deg = Math.max(0, Math.floor(v * scale.length * 2 - 0.001)), oct = Math.floor(deg / scale.length), idx = deg % scale.length;
        var fq = mtof(plan.root + 24 + scale[idx] + 12 * oct);
        var o = track(ctx.createOscillator()); o.type = 'sine'; o.frequency.value = fq;
        var o2 = track(ctx.createOscillator()); o2.type = 'sine'; o2.frequency.value = fq * 2.0;
        var g = ctx.createGain(), g2 = ctx.createGain(), amp = 0.075 * L.melody * darkGain;
        g2.gain.value = 0.18;
        o.connect(g); o2.connect(g2); g2.connect(g);
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(amp, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
        var p = pan(g, (i / (n - 1)) * 1.6 - 0.8); p.connect(scene);
        o.start(t); o.stop(t + 2.7); o2.start(t); o2.stop(t + 2.7);
      }
    })();

    /* 8. Optional real NASA microphone clip, on its own bus (it was recorded through Mars air already). */
    var realNode = null;
    if (opts.realBuffer && opts.realLevel > 0) (function () {
      var buf = opts.realBuffer, s = track(ctx.createBufferSource()); s.buffer = buf;
      var g = ctx.createGain(), len = Math.min(dur, buf.duration);
      var off = buf.duration > dur ? rnd() * (buf.duration - dur) : 0;
      var peak = 0.7 * opts.realLevel * (opts.realGain || 1);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + fade);
      g.gain.setValueAtTime(peak, t0 + Math.max(fade, len - fade));
      g.gain.linearRampToValueAtTime(0, t0 + len);
      s.connect(g); g.connect(buses.real);
      s.start(t0, off, len + 0.05);
      realNode = s;
    })();

    return {
      end: t0 + dur,
      stop: function (t) {
        sources.forEach(function (s) { try { s.stop(t); } catch (e) { } });
        try { scene.gain.cancelScheduledValues(t); scene.gain.setTargetAtTime(0.0001, t, 0.15); } catch (e) { }
      }
    };
  }

  /* ----------------------------------------------------------------- browser player */
  /**
   * Plays a queue of items {image, features, weather} one after another with overlapping
   * crossfades. Each scene is scheduled one at a time shortly before the previous one ends.
   */
  function Player(opts) {
    opts = opts || {};
    this.opts = opts;
    this.ctx = null; this.master = null;
    this.mars = opts.mars !== false;
    this.useReal = !!opts.real;
    this.volume = opts.volume === undefined ? 0.8 : opts.volume;
    this.realClips = opts.realClips || {};
    this.realBuffers = {};
    this.queue = []; this.index = -1; this.loop = false;
    this.timer = null; this.current = null; this.playing = false;
    this.onScene = opts.onScene || function () { };
    this.onEnd = opts.onEnd || function () { };
    this.crossfade = opts.crossfade || 5;
  }
  Player.prototype.init = function () {                    // must be called from a user gesture
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.master = createMaster(this.ctx, this.ctx.destination, { volume: this.volume });
    this.master.setMars(this.mars, this.ctx.currentTime);
    if (this.ctx.state === 'suspended') this.ctx.resume();
  };
  Player.prototype.analyser = function () { return this.master && this.master.analyser; };
  Player.prototype.setVolume = function (v) {
    this.volume = v;
    if (this.master) this.master.gain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  };
  Player.prototype.setMars = function (on) { this.mars = on; if (this.master) this.master.setMars(on); };
  Player.prototype.setReal = function (on) { this.useReal = on; };
  Player.prototype.loadReal = function (key) {
    var self = this, clip = this.realClips[key];
    if (!clip) return Promise.resolve(null);
    if (this.realBuffers[key]) return Promise.resolve(this.realBuffers[key]);
    return fetch(clip.file).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
      .then(function (ab) {
        return new Promise(function (res, rej) { self.ctx.decodeAudioData(ab, res, rej); });
      }).then(function (b) { self.realBuffers[key] = b; return b; })
      .catch(function () { return null; });
  };
  Player.prototype.start = function (items, startIndex, loop) {
    this.init();
    this.queue = items; this.loop = !!loop; this.index = (startIndex || 0) - 1; this.playing = true;
    this.next(true);
  };
  Player.prototype.next = function (first) {
    var self = this;
    if (!this.playing) return;
    this.index++;
    if (this.index >= this.queue.length) {
      if (this.loop && this.queue.length) this.index = 0; else { this.playing = false; this.onEnd(); return; }
    }
    var item = this.queue[this.index];
    var plan = item.plan || buildPlan(item.image, item.features, item.weather);
    var clip = this.useReal ? plan.real : null;
    (clip ? this.loadReal(clip) : Promise.resolve(null)).then(function (buf) {
      if (!self.playing) return;
      var ctx = self.ctx, t0 = Math.max(ctx.currentTime + 0.08, self.nextStart || 0);
      var cinfo = clip && self.realClips[clip];
      var scene = renderScene(ctx, { generated: self.master.generated, real: self.master.real }, plan, t0,
        { fade: self.crossfade, realBuffer: buf, realLevel: buf ? 0.8 : 0, realGain: cinfo && cinfo.gain });
      self.current = scene;
      self.nextStart = scene.end - self.crossfade;           // overlap by one crossfade
      var delay = Math.max(0, (scene.end - self.crossfade - ctx.currentTime - 0.3) * 1000);
      self.onScene(item, plan, { index: self.index, real: buf ? clip : null, startsIn: Math.max(0, t0 - ctx.currentTime) });
      clearTimeout(self.timer);
      self.timer = setTimeout(function () { self.next(); }, delay);
    });
  };
  Player.prototype.skip = function () {
    if (!this.playing || !this.ctx) return;
    if (this.current) this.current.stop(this.ctx.currentTime + 0.6);
    this.nextStart = this.ctx.currentTime + 0.1;
    clearTimeout(this.timer);
    this.next();
  };
  Player.prototype.stop = function () {
    this.playing = false; clearTimeout(this.timer);
    if (this.current && this.ctx) this.current.stop(this.ctx.currentTime + 0.4);
    this.nextStart = 0;
  };
  Player.prototype.pause = function () { if (this.ctx) this.ctx.suspend(); };
  Player.prototype.resume = function () { if (this.ctx) this.ctx.resume(); };

  return {
    hash32: hash32, prng: prng, deriveTags: deriveTags, buildPlan: buildPlan,
    renderScene: renderScene, createMaster: createMaster, Player: Player,
    LEXICON: LEXICON, version: 1
  };
});
