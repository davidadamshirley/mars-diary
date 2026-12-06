/* Meet the rovers: interactive 3D viewers (model-viewer) with learning hotspots.
   Every fact below comes from a NASA/JPL page listed in rovers.html#sources (src: [n] = source number). */
(function () {
  'use strict';
  var MD = window.MD;

  var ROVERS = [
    { id: 'perseverance', name: 'Perseverance', sub: 'Mars 2020 \u00b7 Jezero Crater',
      model: 'assets/models/perseverance.glb', focus: 1.6, orbit: '35deg 68deg auto',
      alt: 'Interactive 3D model of NASA\u2019s Perseverance rover',
      note: 'NASA\u2019s model shows the mast folded down on the deck, so the camera \u201chead\u201d sits low. Dots under the rover are best seen from below: drag to tilt up.',
      parts: [
        { id: 'supercam', label: 'SuperCam', pos: [0.067, 1.297, 0.305], nrm: [-0.28, 0.86, -0.43],
          what: 'An instrument in the mast \u201chead\u201d that examines rocks and soil with a camera, a laser and spectrometers.',
          does: 'It can identify the chemical and mineral makeup of an area as small as a pencil point from more than 20 feet (7 meters) away.',
          fact: 'It has a microphone. The \u201cpop\u201d of its laser hitting rock tells scientists how hard the rock is.',
          cams: ['SUPERCAM_RMI'], src: [3, 2] },
        { id: 'mastcam', label: 'Mastcam-Z', pos: [0.085, 1.377, 0.403], nrm: [0.01, 1, 0.02],
          what: 'A pair of zoom cameras on the mast, mounted at the eye level of a 6\u00bd-foot-tall (2-meter) person.',
          does: 'They take high-definition video, panoramic color pictures and 3D pictures, and can zoom in on distant targets.',
          fact: 'The two cameras sit 9.5 inches (24.2 centimeters) apart, which gives the rover stereo vision.',
          cams: ['MCZ_LEFT', 'MCZ_RIGHT'], src: [3] },
        { id: 'navcam', label: 'Navcams', pos: [-0.102, 1.287, 0.376], nrm: [-0.33, 0.79, -0.51],
          what: 'Two color stereo navigation cameras, mounted high on the mast either side of the Mastcam-Z cameras.',
          does: 'They help engineers plan safe routes, especially when the rover drives itself.',
          fact: 'They can spot an object as small as a golf ball from 82 feet (25 meters) away.',
          cams: ['NAVCAM_LEFT', 'NAVCAM_RIGHT'], src: [2, 3] },
        { id: 'hazfront', label: 'Front Hazcams', pos: [-0.074, 0.694, 1.006], nrm: [0, -0.44, 0.9],
          what: 'Hazard-detection cameras at the front of the body, pointing down at the ground. Perseverance has six Hazcams: four at the front and two at the rear.',
          does: 'They look for large rocks, trenches and sand dunes, and help engineers place the robotic arm.',
          fact: 'Their 3D views let the rover decide for itself where to drive, without waiting for the team on Earth.',
          cams: ['FRONT_HAZCAM_LEFT_A', 'FRONT_HAZCAM_RIGHT_A'], src: [2] },
        { id: 'hazrear', label: 'Rear Hazcams', pos: [0.009, 0.881, -1.085], nrm: [0, 1, 0],
          what: 'The two Hazcams at the back of the rover, pointing down toward the ground.',
          does: 'They watch the path behind the rover for hazards such as rocks, trenches and dunes.',
          fact: 'Hazcams are mounted at the front and rear of the body, pointing down toward the ground.',
          cams: ['REAR_HAZCAM_LEFT', 'REAR_HAZCAM_RIGHT'], src: [2] },
        { id: 'drill', label: 'Robotic arm and coring drill', pos: [0.4, 1.417, 1.257], nrm: [-0.16, 0, 0.99],
          what: 'The 7-foot-long (2.1-meter) robotic arm holds a \u201chand\u201d called the turret. The turret carries the rotary percussive drill, two science instruments and a color camera.',
          does: 'The drill cuts rock cores. Its bits include coring bits, regolith bits and an abrader for scraping rock.',
          fact: 'The arm has five joints (shoulder azimuth, shoulder elevation, elbow, wrist and turret), moved by tiny rotary motors.',
          cams: [], src: [2] },
        { id: 'pixl', label: 'PIXL', pos: [0.212, 1.452, 1.045], nrm: [0.04, 0, 1],
          what: 'The Planetary Instrument for X-ray Lithochemistry, on the arm\u2019s turret.',
          does: 'Its X-ray spectrometer identifies chemical elements at a tiny scale, and its camera takes close-ups of rock and soil textures.',
          fact: 'It can see features as small as a grain of salt.',
          cams: ['PIXL_MCC'], src: [3] },
        { id: 'sherloc', label: 'SHERLOC and WATSON', pos: [0.707, 1.457, 0.983], nrm: [0.19, 0, 0.98],
          what: 'SHERLOC uses cameras, spectrometers and a laser to search for organic molecules and minerals changed by water. WATSON is its color close-up camera. Both ride on the turret.',
          does: 'WATSON photographs rock grains and surface textures up close.',
          fact: 'WATSON took the picture of the Ingenuity helicopter standing upright beneath the rover on 29 March 2021.',
          cams: ['SHERLOC_WATSON', 'SHERLOC_ACI'], src: [3, 4] },
        { id: 'sample', label: 'Sample caching system', pos: [0, 0.748, 1.03], nrm: [-0.44, 0.77, 0.46],
          what: 'The sampling equipment in the rover\u2019s belly: a rotating drill-bit carousel, sample tubes and a small interior robotic arm that NASA calls a \u201clab assistant\u201d.',
          does: 'After the big arm drills a core, the small arm moves the tube to be inspected and sealed, then stores it until the team picks a place to leave it on the surface.',
          fact: 'The belly holds 43 sample tubes. A camera called CacheCam looks down into the top of each tube.',
          cams: ['CACHECAM'], src: [2] },
        { id: 'moxie', label: 'MOXIE', pos: [0.758, 1.042, 0.715], nrm: [0.92, -0.39, 0],
          what: 'The Mars Oxygen In-Situ Resource Utilization Experiment, inside the rover at the front on the right side. The dot marks the outside of the body.',
          does: 'It tested a way to make oxygen from the carbon dioxide in Mars\u2019 atmosphere, to prepare for future human exploration.',
          fact: 'From landing to its final run on 7 August 2023, MOXIE made 122 grams of oxygen, about what a small dog breathes in 10 hours.',
          cams: [], src: [3] },
        { id: 'ingenuity', label: 'Where Ingenuity rode', pos: [0.001, 0.726, -0.295], nrm: [0, -1, 0],
          what: 'The Ingenuity helicopter rode to Mars strapped to the belly of Perseverance. The dot shows the underside, and the exact spot is approximate.',
          does: 'On the surface it was rotated outward from its horizontal position on the belly into an upright position before it flew.',
          fact: 'Ingenuity made the first powered flight on another planet on 19 April 2021, and flew 72 times, the last on 18 January 2024.',
          cams: [], src: [4] },
        { id: 'rimfax', label: 'RIMFAX', pos: [-0.021, 0.719, -1.225], nrm: [0, 0.51, -0.86],
          what: 'The Radar Imager for Mars\u2019 Subsurface Experiment. Its antenna is on the lower rear of the rover.',
          does: 'It uses radar waves to see geologic layers under the ground the rover drives over.',
          fact: 'It takes a measurement about every 4 inches (10 centimeters) along the rover\u2019s track and can see more than 30 feet (10 meters) down, depending on the material.',
          cams: [], src: [3] },
        { id: 'rtg', label: 'Power source (MMRTG)', pos: [-0.095, 1.425, -1.175], nrm: [0.92, 0.33, 0.19],
          what: 'A multi-mission radioisotope thermoelectric generator at the rear. It turns the heat from decaying plutonium dioxide into electricity.',
          does: 'It provides the rover\u2019s steady supply of electricity. Two lithium-ion batteries cover peak demands.',
          fact: 'It made about 110 watts at launch, declining a few percent per year, from 10.6 pounds (4.8 kilograms) of plutonium dioxide.',
          cams: [], src: [2] },
        { id: 'hga', label: 'High-gain antenna', pos: [0.42, 1.255, -0.482], nrm: [0, 1, 0],
          what: 'A hexagonal X-band antenna about 1 foot (0.3 meters) across, on the mid-aft port side of the deck.',
          does: 'It sends data directly to and from Earth through NASA\u2019s Deep Space Network.',
          fact: 'It was provided by Spain.',
          cams: [], src: [2] },
        { id: 'uhf', label: 'UHF antenna', pos: [-0.528, 1.701, -1.182], nrm: [-0.29, 0, -0.96],
          what: 'The rover\u2019s ultra-high-frequency antenna on the deck.',
          does: 'It sends data to Earth through Mars orbiters.',
          fact: 'On the rover-to-orbiter link it can send up to 2 megabits per second.',
          cams: [], src: [2] },
        { id: 'wheel', label: 'Wheels', pos: [1.15, 0.321, 1.34], nrm: [0.07, 0.23, 0.97],
          what: 'Six aluminum wheels, each with its own motor, 20.7 inches (52.5 centimeters) across. Curved titanium spokes make them springy.',
          does: 'Each wheel has 48 cleats (grousers) for grip in soft sand and on hard rock. The two front and two rear wheels also steer.',
          fact: 'Four-wheel steering lets the rover turn in place a full 360 degrees.',
          cams: [], src: [2] },
        { id: 'names', label: 'Names on Mars', pos: [-0.016, 1.496, -0.97], nrm: [0, 0.34, -0.94],
          what: 'A plate on the rover\u2019s aft crossbeam carrying three fingernail-sized silicon chips.',
          does: 'The chips carry 10,932,295 names submitted to NASA\u2019s \u201cSend Your Name to Mars\u201d campaign, plus essays from 155 finalists in the \u201cName the Rover\u201d contest.',
          fact: 'The plate\u2019s artwork hides a Morse code message in the Sun\u2019s rays: \u201cExplore as one.\u201d',
          cams: [], src: [10] }
      ] },
    { id: 'curiosity', name: 'Curiosity', sub: 'Mars Science Laboratory \u00b7 Gale Crater',
      model: 'assets/models/curiosity.glb', focus: 1.2, orbit: '35deg 68deg auto',
      alt: 'Interactive 3D model of NASA\u2019s Curiosity rover',
      note: 'Curiosity\u2019s model is NASA\u2019s official \u201cstatic\u201d model, with the robotic arm held out in front.',
      parts: [
        { id: 'chemcam', label: 'ChemCam', pos: [-0.418, 2.137, 0.829], nrm: [0, 0, 1],
          what: 'The Chemistry and Camera instrument. Its laser, telescope and camera sit on the mast (its \u201cforehead\u201d). Its spectrometers are inside the body.',
          does: 'The laser vaporizes a tiny spot on a rock, and the spectrometers read the glowing gas to work out what the rock is made of.',
          fact: 'Its Remote Micro-Imager takes detailed pictures of the spot the laser hits.',
          cams: ['CHEMCAM_RMI'], src: [6, 7] },
        { id: 'mastcam', label: 'Mastcam', pos: [-0.451, 1.919, 0.757], nrm: [0, -0.17, 0.99],
          what: 'Two color cameras on the mast at about human-eye height (about 6.5 feet, or 2 meters), roughly 10 inches (25 centimeters) apart.',
          does: 'They take color panoramas and video of the surface and sky, and help plan driving and sampling.',
          fact: 'The left eye (Mastcam-34) has a roughly 34 mm lens and the right eye (Mastcam-100) a roughly 100 mm lens, so the right can see finer detail.',
          cams: ['MAST_LEFT', 'MAST_RIGHT'], src: [6] },
        { id: 'navcam', label: 'Navcams', pos: [-0.66, 1.966, 0.845], nrm: [0, 0, 1],
          what: 'Black-and-white stereo cameras on the mast, set to the outside of the Mastcam cameras.',
          does: 'They help engineers drive the rover around Mars.',
          fact: 'They can see a golf ball from 82 feet (25 meters) away.',
          cams: ['NAV_LEFT_B', 'NAV_RIGHT_B', 'NAV_LEFT_A', 'NAV_RIGHT_A'], src: [7] },
        { id: 'turret', label: 'Robotic arm and MAHLI', pos: [0.677, 1.965, 2.001], nrm: [0.83, 0, 0.55],
          what: 'A 7-foot (2.1-meter) arm with a \u201chand\u201d called the turret. The turret carries a drill, a dust-removal brush, a soil scoop and two science tools, including the MAHLI hand-lens camera.',
          does: 'MAHLI takes close-up pictures of the minerals, textures and structures in rocks and soil.',
          fact: 'MAHLI can see detail smaller than the width of a human hair.',
          cams: ['MAHLI'], src: [6, 7] },
        { id: 'hazfront', label: 'Front Hazcams', pos: [-0.144, 0.753, 1.153], nrm: [-0.18, 0.98, 0.1],
          what: 'Hazard-avoidance cameras at the front of the body, pointing down toward the ground. Curiosity has four pairs, two at the front and two at the rear.',
          does: 'They watch for large rocks, trenches and sand dunes, and help plan where to put the arm, drill and scoop.',
          fact: 'Each has a fisheye lens and a one-time-removable cover that protected it from dust kicked up at landing.',
          cams: ['FHAZ_LEFT_B', 'FHAZ_RIGHT_B', 'FHAZ_LEFT_A', 'FHAZ_RIGHT_A'], src: [7] },
        { id: 'labs', label: 'Onboard labs (SAM and CheMin)', pos: [0.864, 0.91, 0.24], nrm: [0.98, 0.21, 0],
          what: 'Two chemistry labs inside the rover\u2019s body. SAM (Sample Analysis at Mars) looks for carbon-based compounds. CheMin identifies minerals. The dot marks the outside of the body.',
          does: 'Rock and soil samples gathered by the rover are delivered to these labs for analysis.',
          fact: 'SAM has ovens that heat most rock samples to about 1,000 \u00b0C (about 1,800 \u00b0F) to release gases for analysis.',
          cams: [], src: [6, 7] },
        { id: 'rems', label: 'REMS weather station', pos: [-0.532, 1.73, 0.831], nrm: [0.31, 0, 0.95],
          what: 'The Rover Environmental Monitoring Station. Two bolt-like booms on the mast measure wind, temperature and humidity. Other sensors are on the deck and in the body.',
          does: 'It reports Mars\u2019 weather: air pressure, temperature, humidity, winds and ultraviolet light.',
          fact: 'It was designed to survive temperatures from \u2212130 \u00b0C to +70 \u00b0C.',
          cams: [], src: [6] },
        { id: 'rtg', label: 'Power source (MMRTG)', pos: [0.4, 1.3, -1.321], nrm: [1, 0, 0],
          what: 'The rover\u2019s \u201ctail\u201d: a radioisotope power generator that turns heat from the natural decay of plutonium-238 into electricity.',
          does: 'It runs the instruments, arm, wheels, computers and radio. Warm fluids heated by its extra heat keep electronics and other systems at acceptable temperatures.',
          fact: 'It supplied about 110 watts at launch and was still giving more than 100 watts two years after landing.',
          cams: [], src: [8, 7] },
        { id: 'hga', label: 'High-gain antenna', pos: [0.401, 1.417, -0.295], nrm: [0.18, 0.98, 0.06],
          what: 'The \u201cBig Ear\u201d: a steerable antenna on the mid-aft port side of the deck.',
          does: 'The team normally uses it for the daily uplink of commands.',
          fact: 'Because the antenna can point itself at Earth, the whole rover does not have to turn, which saves energy.',
          cams: [], src: [7] },
        { id: 'uhf', label: 'UHF antenna', pos: [-0.403, 1.69, -1.049], nrm: [0.98, 0, 0.2],
          what: 'The \u201cBig Mouth\u201d: a UHF radio antenna on the aft side of the deck.',
          does: 'It sends large amounts of data to Mars orbiters, which relay it to Earth.',
          fact: 'Curiosity has three antennas in total, giving the team backups.',
          cams: [], src: [7] },
        { id: 'wheel', label: 'Wheels', pos: [1.15, 0.291, 1.086], nrm: [1, 0, 0],
          what: 'Six aluminum wheels about 20 inches (0.5 meters) across, with cleats for traction and curved titanium springs. Each has its own motor.',
          does: 'The rocker-bogie \u201clegs\u201d keep all six wheels on the ground over uneven terrain. The front and rear wheels also steer.',
          fact: 'Curiosity was engineered to roll over obstacles up to 25 inches (65 centimeters) high.',
          cams: [], src: [7, 8] }
      ] }
  ];

  var SRC_LABELS = {
    1: 'NASA Science: Mars 2020 Perseverance Rover', 2: 'NASA Science: Perseverance rover components',
    3: 'NASA Science: Perseverance science instruments', 4: 'NASA Science: Ingenuity Mars Helicopter',
    5: 'NASA Science: Curiosity rover', 6: 'NASA Science: Curiosity science instruments',
    7: 'NASA/JPL: Learn About Me, Curiosity', 8: 'NASA/JPL: Curiosity fact sheet', 9: 'JPL: Perseverance driving record',
    10: 'JPL: 10.9 million names aboard Perseverance'
  };

  var manifest = null;
  var camCounts = {};

  function hotspotName(r, p) { return 'hotspot-' + r.id + '-' + p.id; }
  function camHref(r, codes) {
    return 'index.html?rover=' + r.id + '&camera=' + encodeURIComponent(codes.join(',')).replace(/%2C/g, ',');
  }

  function build(r, idx) {
    var sec = document.getElementById(r.id);
    var mv = document.createElement('model-viewer');
    mv.setAttribute('src', r.model);
    mv.setAttribute('alt', r.alt);
    mv.setAttribute('camera-controls', '');
    mv.setAttribute('touch-action', 'pan-y');
    mv.setAttribute('auto-rotate', '');
    mv.setAttribute('auto-rotate-delay', '1500');
    mv.setAttribute('rotation-per-second', '14deg');
    mv.setAttribute('ar', '');
    mv.setAttribute('ar-modes', 'webxr scene-viewer quick-look');
    mv.setAttribute('loading', 'lazy');
    mv.setAttribute('reveal', 'auto');
    mv.setAttribute('shadow-intensity', '0.9');
    mv.setAttribute('shadow-softness', '1');
    mv.setAttribute('environment-image', 'neutral');
    mv.setAttribute('exposure', '1.15');
    mv.setAttribute('camera-orbit', r.orbit);
    mv.setAttribute('min-camera-orbit', 'auto 5deg 0.6m');
    mv.setAttribute('max-camera-orbit', 'auto 150deg auto');
    mv.setAttribute('field-of-view', '32deg');
    mv.setAttribute('interaction-prompt', 'none');
    mv.className = 'rv-mv';

    var bar = document.createElement('div');
    bar.slot = 'progress-bar'; bar.className = 'rv-progress';
    bar.innerHTML = '<span></span>';
    mv.appendChild(bar);
    var arb = document.createElement('button');
    arb.slot = 'ar-button'; arb.className = 'rv-ar'; arb.type = 'button'; arb.textContent = 'View in your room (AR)';
    mv.appendChild(arb);

    r.parts.forEach(function (p, i) {
      var b = document.createElement('button');
      b.className = 'rv-hs'; b.type = 'button'; b.slot = hotspotName(r, p);
      b.setAttribute('data-position', p.pos.join(' '));
      b.setAttribute('data-normal', p.nrm.join(' '));
      b.setAttribute('data-visibility-attribute', 'visible');
      b.setAttribute('aria-label', p.label);
      b.dataset.part = p.id;
      b.innerHTML = '<span>' + (i + 1) + '</span><em>' + p.label + '</em>';
      mv.appendChild(b);
    });

    var stage = sec.querySelector('.rv-stage');
    stage.insertBefore(mv, stage.firstChild);
    var prog = bar.firstChild;
    mv.addEventListener('progress', function (e) { prog.style.width = Math.round(e.detail.totalProgress * 100) + '%'; });
    mv.addEventListener('load', function () { stage.classList.add('loaded'); });
    mv.addEventListener('error', function () { stage.classList.add('failed'); });

    var detail = sec.querySelector('.rv-detail');
    var list = sec.querySelector('.rv-parts');
    var current = null;

    function focusPart(p) {
      var n = p.nrm, th = Math.atan2(n[0], n[2]) * 180 / Math.PI;
      var phi = Math.max(40, Math.min(125, Math.acos(Math.max(-1, Math.min(1, n[1]))) * 180 / Math.PI));
      mv.removeAttribute('auto-rotate'); mv.autoRotate = false;
      mv.cameraTarget = p.pos.map(function (v) { return v + 'm'; }).join(' ');
      mv.cameraOrbit = th.toFixed(0) + 'deg ' + phi.toFixed(0) + 'deg ' + r.focus + 'm';
      mv.fieldOfView = '28deg';
    }
    function select(id, move) {
      var p = r.parts.filter(function (x) { return x.id === id; })[0];
      if (!p) return;
      current = id;
      Array.prototype.forEach.call(sec.querySelectorAll('[data-part]'), function (el) {
        var on = el.dataset.part === id;
        el.classList.toggle('on', on); el.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      detail.innerHTML = '';
      var h = MD.el('h3', { text: p.label });
      detail.appendChild(h);
      [['What it is', p.what], ['What it does', p.does], ['Did you know?', p.fact]].forEach(function (row) {
        detail.appendChild(MD.el('p', { class: 'rv-row' }, [MD.el('strong', { text: row[0] }), ' ' + row[1]]));
      });
      var links = MD.el('p', { class: 'rv-links' });
      var n = (p.cams || []).reduce(function (a, c) { return a + (camCounts[r.id + ':' + c] || 0); }, 0);
      if (n > 0) {
        var codes = p.cams.filter(function (c) { return camCounts[r.id + ':' + c] > 0; });
        links.appendChild(MD.el('a', { class: 'rv-photos', href: camHref(r, codes), text: 'See ' + n + ' photo' + (n === 1 ? '' : 's') + ' from this camera in the diary \u2192' }));
      }
      var srcs = MD.el('span', { class: 'rv-src' }, ['Sources: ']);
      p.src.forEach(function (s, i) {
        if (i) srcs.appendChild(document.createTextNode(', '));
        srcs.appendChild(MD.el('a', { href: '#src-' + s, title: SRC_LABELS[s], text: '[' + s + ']' }));
      });
      links.appendChild(srcs);
      detail.appendChild(links);
      if (move) focusPart(p);
    }
    function reset() {
      current = null;
      Array.prototype.forEach.call(sec.querySelectorAll('[data-part]'), function (el) { el.classList.remove('on'); el.setAttribute('aria-pressed', 'false'); });
      detail.innerHTML = '<h3>Tap a part</h3><p class="rv-row">Tap a numbered dot on the rover, or pick a part from the list, to learn what it is, what it does, and one fact. Camera parts link to the photos in the diary.</p>';
      mv.cameraTarget = 'auto auto auto'; mv.cameraOrbit = r.orbit; mv.fieldOfView = '32deg';
      mv.setAttribute('auto-rotate', ''); mv.autoRotate = true;
    }

    r.parts.forEach(function (p, i) {
      var li = document.createElement('li');
      var b = document.createElement('button');
      b.type = 'button'; b.dataset.part = p.id; b.setAttribute('aria-pressed', 'false');
      b.innerHTML = '<span class="n">' + (i + 1) + '</span>' + p.label;
      b.addEventListener('click', function () { select(p.id, true); });
      li.appendChild(b); list.appendChild(li);
    });
    mv.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('.rv-hs');
      if (t) select(t.dataset.part, true);
    });
    sec.querySelector('.rv-reset').addEventListener('click', reset);
    var spin = sec.querySelector('.rv-spin');
    spin.addEventListener('click', function () {
      var on = !mv.hasAttribute('auto-rotate');
      if (on) mv.setAttribute('auto-rotate', ''); else mv.removeAttribute('auto-rotate');
      mv.autoRotate = on; spin.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    reset();
    var want = (location.hash || '').replace('#', '').split('/');
    if (want[0] === r.id && want[1]) select(want[1], false);
  }

  function boot() {
    customElements.whenDefined('model-viewer').then(function () {
      customElements.get('model-viewer').dracoDecoderLocation = 'assets/vendor/draco/';
    });
    MD.fetchJSON('data/index/manifest.json').then(function (m) {
      manifest = m;
      Object.keys(m.rovers).forEach(function (rv) {
        m.rovers[rv].cameras.forEach(function (c) { camCounts[rv + ':' + c.code] = c.count; });
      });
    }).catch(function () {}).then(function () {
      ROVERS.forEach(build);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
