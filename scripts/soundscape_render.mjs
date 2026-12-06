#!/usr/bin/env node
/* Render Mars Soundscape scenes to a WAV/MP3 file, offline, using the exact browser engine.
 *
 *   npm i puppeteer-core            # once, anywhere on NODE_PATH (not a runtime dependency of the site)
 *   node scripts/soundscape_render.mjs --out sample.mp3 --ids id1,id2 [--earth] [--seconds 40]
 *
 * Without --ids it uses the first described images in data/index/latest.json. Needs a Chrome/Chromium
 * binary (CHROME_PATH or google-chrome). Generated layers only: the real NASA clips are not mixed in here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let puppeteer;
try { puppeteer = require('puppeteer-core'); } catch (e) {
  puppeteer = require(path.join(process.env.PUPPETEER_DIR || '/workspace/soundscape-work', 'node_modules/puppeteer-core'));
}
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const out = arg('out', 'soundscape-sample.mp3');
const seconds = +arg('seconds', 40);
const mars = !arg('earth', false);
const rd = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const feats = rd('data/soundscape/features.json').images, weather = rd('data/soundscape/weather.json').sols;

let ids = (arg('ids', '') || '').split(',').filter(Boolean);
const items = [];
for (const f of fs.readdirSync(path.join(root, 'data/sols'))) for (const g of fs.readdirSync(path.join(root, 'data/sols', f))) {
  const doc = rd(`data/sols/${f}/${g}`);
  for (const im of doc.images) if (im.description && (!ids.length || ids.includes(im.id))) items.push({ image: im, features: feats[im.id], weather: weather[`${im.rover}-${im.sol}`] });
}
if (!items.length) { console.error('no matching described images'); process.exit(1); }
const order = ids.length ? ids.map((i) => items.find((x) => x.image.id === i)).filter(Boolean) : items.slice(0, 3);

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
await page.goto('about:blank');
await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'assets/soundscape-engine.js'), 'utf8') });
const result = await page.evaluate(async (order, seconds, mars) => {
  const sr = 44100, ctx = new OfflineAudioContext(2, sr * seconds, sr);
  const m = MDSound.createMaster(ctx, ctx.destination, { volume: 0.85 });
  m.setMars(mars, 0);
  const fade = 5; let t = 0.1; const log = [];
  for (const it of order) {
    const plan = MDSound.buildPlan(it.image, it.features, it.weather);
    const sc = MDSound.renderScene(ctx, { generated: m.generated, real: m.real }, plan, t, { fade });
    log.push({ id: plan.id, t0: +t.toFixed(1), duration: plan.duration, levels: plan.levels, windMps: plan.inputs.windMps, scale: plan.scaleName });
    t = sc.end - fade;
    if (t > seconds) break;
  }
  const buf = await ctx.startRendering();
  const l = Array.from(buf.getChannelData(0)), r = Array.from(buf.getChannelData(1));
  return { l, r, sr, log };
}, order, seconds, mars);
await browser.close();

// 16-bit stereo WAV
const n = result.l.length, wav = Buffer.alloc(44 + n * 4);
let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(result.l[i]), Math.abs(result.r[i]));
const g = peak > 0.9 ? 0.9 / peak : 1;
wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 4, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
wav.writeUInt32LE(result.sr, 24); wav.writeUInt32LE(result.sr * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 4, 40);
for (let i = 0; i < n; i++) { wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, result.l[i] * g)) * 32767), 44 + i * 4); wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, result.r[i] * g)) * 32767), 46 + i * 4); }
const wavPath = out.replace(/\.[^.]+$/, '') + '.wav';
fs.writeFileSync(wavPath, wav);
if (/\.mp3$/.test(out)) { execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', wavPath, '-b:a', '160k', out]); fs.unlinkSync(wavPath); }
console.log(JSON.stringify({ out, peak: +peak.toFixed(3), scenes: result.log }, null, 1));
