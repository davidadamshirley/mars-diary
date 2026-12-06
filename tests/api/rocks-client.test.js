'use strict';
/* assets/rocks.js must pick the same weekly rocks as api/_lib/rocks.js. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const R = require('../../api/_lib/rocks');

function loadClient() {
  const stub = { textContent: '', className: '', appendChild() {}, setAttribute() {} };
  const window = {};
  const ctx = {
    window, MD: { el: () => stub, ROVER_NAMES: {} }, MDUI: { skeleton() {}, done() {}, error() {}, empty() {} }, document: { getElementById: () => stub },
    location: { hostname: 'localhost' }, localStorage: { getItem: () => null, setItem() {} },
    fetch: () => new Promise(() => {}), Date, Math, JSON, Array, Object, Promise, console
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../assets/rocks.js'), 'utf8'), ctx);
  return window.MDRocks;
}

test('client and API choose the same featured rocks for every week, for pools of any size', () => {
  const C = loadClient();
  for (const n of [0, 1, 2, 3, 4, 7, 12, 36]) {
    const pool = { per_week: 3, rocks: Array.from({ length: n }, (_, i) => ({ id: 'r' + i })) };
    for (let w = 0; w < 60; w++) {
      const t = Date.UTC(2026, 0, 5) + w * 7 * 24 * 3600 * 1000 + (w % 7) * 24 * 3600 * 1000;
      assert.deepStrictEqual(Array.from(C.featuredIds(pool, t)), R.featuredIds(pool, t), 'n=' + n + ' week ' + w);
      assert.strictEqual(C.weekStart(t), R.weekStart(t));
    }
  }
});

test('the shipped pool has rocks and the same limits are used on both sides', () => {
  const pool = JSON.parse(fs.readFileSync(path.join(__dirname, '../../data/rocks/rocks.json'), 'utf8'));
  assert.ok(Array.isArray(pool.rocks) && pool.per_week === 3);
  const src = fs.readFileSync(path.join(__dirname, '../../assets/rocks.js'), 'utf8');
  assert.ok(src.includes('NAME_MIN = ' + R.NAME_MIN) && src.includes('NAME_MAX = ' + R.NAME_MAX));
});
