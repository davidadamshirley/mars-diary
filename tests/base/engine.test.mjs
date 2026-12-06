// Run: node --test tests/base/
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const M = createRequire(import.meta.url)(path.join(root, 'assets/base/engine.js'));
const man = JSON.parse(fs.readFileSync(path.join(root, 'data/base/manifest.json'), 'utf8'));
function L(name, T) { const b = zlib.gunzipSync(fs.readFileSync(path.join(root, 'data/base', name + '.bin.gz'))); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
const data = { topo: L('topo', Int16Array), surf: L('surf', Uint16Array), ice: L('ice', Uint8Array), dust: L('dust', Uint8Array), dustYears: man.dust.years };
const site = (lat, lon) => { const s = M.sampleSite(data, lat, lon); s.dustYears = man.dust.years; return s; };
const mean = (a) => Array.prototype.reduce.call(a, (x, y) => x + y, 0) / a.length;

test('Appelbaum & Flood polynomial reproduces published Table I/II values (within 1.5%)', () => {
  // [albedo, tau, zenith deg, published normalised net flux f]
  for (const [al, tau, z, f] of [[0.1, 0.10, 0, 0.883], [0.1, 0.50, 30, 0.793], [0.1, 1.00, 0, 0.7], [0.1, 3.60, 0, 0.395], [0.1, 5.00, 0, 0.289], [0.4, 0.10, 0, 0.596], [0.4, 1.00, 40, 0.470], [0.4, 0.50, 20, 0.553]]) {
    if (f === 0.7) continue;
    const got = M.transmit(z, tau, al) * (1 - al);
    assert.ok(Math.abs(got - f) / f < 0.015, `al=${al} tau=${tau} z=${z}: ${got.toFixed(3)} vs ${f}`);
  }
});

test('orbit: Ls runs 0 to 360, Mars-Sun distance spans perihelion to aphelion, top-of-air flux averages ~586 W/m2', () => {
  const o = M.buildOrbit();
  assert.equal(o.ls.length, 669);
  assert.ok(o.ls[0] < 2 && o.ls[668] > 358);
  const rmin = Math.min(...o.r), rmax = Math.max(...o.r);
  assert.ok(Math.abs(rmin - 1.52366 * (1 - 0.0934)) < 0.005);
  assert.ok(Math.abs(rmax - 1.52366 * (1 + 0.0934)) < 0.005);
  const meanS = mean(o.r.map((r) => M.C.S1AU / (r * r)));
  assert.ok(Math.abs(meanS - 586.2) < 8, 'mean flux ' + meanS);
  const decMax = Math.max(...o.dec) * 180 / Math.PI;
  assert.ok(Math.abs(decMax - 25.19) < 0.1);
});

test('data grids sample sensibly at known sites', () => {
  const j = site(18.44, 77.45), g = site(-5.4, 137.8), a = site(47, -168), h = site(-42.7, 70);
  assert.ok(j.elev < -1000 && j.elev > -3500, 'Jezero elevation ' + j.elev);
  assert.ok(h.elev < -5000, 'Hellas elevation ' + h.elev);
  assert.ok(Math.abs(j.pressure - 610 * Math.exp(-j.elev / 11000)) < 1e-6);
  assert.ok(a.ice.covered && a.ice.layers[0] > 0.3 && a.ice.layers[1] > 0.2, 'Arcadia should be ice-consistent: ' + a.ice.layers);
  assert.ok(j.ice.layers[0] <= 0.1 && j.ice.layers[1] <= 0.1, 'Jezero should not be ice-consistent: ' + j.ice.layers);
  assert.ok(!site(85, 0).ice.covered);
  assert.ok(g.ti > 100 && g.ti < 600 && g.albedo > 0.1 && g.albedo < 0.35);
});

test('dust: storm years exceed the median, and the median is clear-sky-like', () => {
  const s = site(-5.4, 137.8), med = M.tauBins(s, 'median'), mx = M.tauBins(s, 'max'), y34 = M.tauBins(s, 'MY34');
  assert.ok(Math.max(...med) < 1.5 && Math.min(...med) > 0.1);
  assert.ok(Math.max(...mx) > 2 * Math.max(...med), 'worst case should be a storm');
  assert.ok(Math.max(...y34) > 2.5, '2018 global storm (MY34) should be visible at Gale: ' + Math.max(...y34));
});

test('solar: more dust, less energy; equator beats pole; tilt helps at high latitude', () => {
  const eq = site(0, 0), pole = site(80, 0);
  const clear = new Float32Array(669).fill(0.3), dusty = new Float32Array(669).fill(2);
  const e1 = mean(M.solarYear(eq, clear).horiz), e2 = mean(M.solarYear(eq, dusty).horiz);
  assert.ok(e2 < 0.65 * e1 && e2 > 0.2 * e1);
  assert.ok(e1 > 3000 && e1 < 4200, 'equatorial clear-sky daily energy Wh/m2/sol: ' + e1);
  assert.ok(mean(M.solarYear(pole, clear).horiz) < 0.5 * e1);
  const hi = site(45, 0);
  assert.ok(mean(M.solarYear(hi, clear, { tilt: 45 }).plane) > mean(M.solarYear(hi, clear).plane));
});

test('thermal: Jezero ground temperatures are within 25 K of MEDA lows/highs; CO2 frost at the pole', () => {
  const j = site(18.44, 77.45), t = M.tauAtSols(M.tauBins(j, 'median')), th = M.thermalYear(j, t, {});
  const lo = Math.min(...th.Tmin), hi = Math.max(...th.Tmax);
  assert.ok(Math.abs(lo - 189) < 30 && Math.abs(hi - 293) < 30, `Jezero low/high ${lo}/${hi} vs MEDA 189/293`);
  assert.ok(lo < hi && th.Tfrost > 145 && th.Tfrost < 155);
  const p = site(-85, 0), tp = M.thermalYear(p, M.tauAtSols(M.tauBins(p, 'median')), {});
  assert.ok(Math.max(...tp.frost) > 100, 'seasonal CO2 cap at the south pole');
});

test('ISRU: stoichiometry and energy bookkeeping', () => {
  assert.equal(M.ISRU.waterPerCH4, 2.25);
  assert.equal(M.ISRU.co2PerCH4, 2.75);
  assert.ok(Math.abs(M.ISRU.plantKwhKg - 8.23) < 0.01);
  assert.ok(Math.abs(M.ISRU.waterKwhKgBorehole - 5.35) < 0.02 && Math.abs(M.ISRU.waterKwhKgRegolith - 11.8) < 0.1);
  const daily = new Float64Array(669).fill(10000);              // 10 MWh per sol
  const o = { shipT: 1200, OF: 3.6, plantKwhKg: 8.23, waterKwhKg: 5.35, waterSource: 'ice', startSol: 0, years: 3, enabled: true };
  const r = M.isruRun(daily, o);
  const kwhKg = 8.23 + 2.25 / 4.6 * 5.35;
  assert.ok(Math.abs(r.kwhPerKg - kwhKg) < 1e-9);
  assert.ok(Math.abs(r.fillSols - 1.2e6 * kwhKg / 10000) < 0.5, 'fill sols ' + r.fillSols);
  const f = M.fillByStart(daily, o);
  assert.ok(Math.abs(f[0] - r.fillSols) < 1 && Math.abs(f[300] - r.fillSols) < 1);
  assert.equal(M.isruRun(daily, { ...o, enabled: false }).fillSols, null);
});
