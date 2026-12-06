// Run with: node --test tests/soundscape_engine.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const E = require('../assets/soundscape-engine.js');
const feats = JSON.parse(fs.readFileSync(new URL('../data/soundscape/features.json', import.meta.url))).images;
const weather = JSON.parse(fs.readFileSync(new URL('../data/soundscape/weather.json', import.meta.url))).sols;

const images = [];
for (const rover of fs.readdirSync(new URL('../data/sols', import.meta.url)))
  for (const f of fs.readdirSync(new URL('../data/sols/' + rover, import.meta.url)))
    for (const im of JSON.parse(fs.readFileSync(new URL('../data/sols/' + rover + '/' + f, import.meta.url))).images) if (im.description) images.push(im);

function finite(o) { return Object.values(o).every((v) => typeof v === 'number' ? Number.isFinite(v) : v && typeof v === 'object' ? finite(v) : true); }

test('plans are deterministic and finite for every described image', () => {
  assert.ok(images.length > 0);
  for (const im of images) {
    const a = E.buildPlan(im, feats[im.id], weather[`${im.rover}-${im.sol}`]);
    const b = E.buildPlan(im, feats[im.id], weather[`${im.rover}-${im.sol}`]);
    assert.deepEqual(a, b);
    assert.ok(finite(a), im.id);
    assert.ok(a.duration >= 20 && a.duration <= 40);
  }
});

test('plans work without measured features or weather', () => {
  const p = E.buildPlan(images[0], undefined, undefined);
  assert.equal(p.inputs.measured, false);
  assert.ok(finite(p));
});

test('wind level rises with wind speed', () => {
  const im = images[0];
  const calm = E.buildPlan(im, feats[im.id], { wind_mps: 1, wind_source: 'model' });
  const gale = E.buildPlan(im, feats[im.id], { wind_mps: 12, wind_source: 'model' });
  assert.ok(gale.levels.wind > calm.levels.wind);
  assert.ok(gale.windRate > calm.windRate);
});

test('description words drive the layers', () => {
  const base = { id: 'x-1-a', rover: 'x', sol: 1, camera: 'NAVCAM_LEFT' };
  const dusty = E.buildPlan({ ...base, description: { text: 'A hazy dusty scene with a dust devil.', tags: ['dust'] } });
  const rocky = E.buildPlan({ ...base, description: { text: 'Layered rock outcrop with boulders and ledges.', tags: ['rock'] } });
  assert.ok(dusty.levels.hiss > rocky.levels.hiss);
  assert.ok(rocky.levels.drone > dusty.levels.drone);
  assert.equal(dusty.real, 'dustdevil');
});
