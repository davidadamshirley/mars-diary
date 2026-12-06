# Mars Soundscape

`soundscape.html` and the **Listen** button on image pages turn a described photo into a 20 to 40 second ambient soundscape. The sound is **generated from the image, not recorded**. The only recordings are the optional real NASA clips, which are labelled REAL in the UI.

Everything runs in the browser with the Web Audio API. There is no server, no model call and no paid API. The same photo always sounds the same: every random choice is seeded by the image id (`mulberry32(fnv1a(id))`).

## Files

| File | Role |
|---|---|
| `assets/soundscape-engine.js` | The engine. `buildPlan()` (pure: image + features + weather -> JSON score), `renderScene()` (schedules Web Audio nodes on a live or offline context), `Player` (queue, crossfades, volume). Also loads in Node. |
| `assets/soundscape-ui.js` | Data loading, visualiser, "what you are hearing" list. |
| `assets/soundscape.js`, `soundscape.html`, `assets/soundscape.css` | The drift page. |
| `assets/soundscape-button.js` | Adds Listen to `image.html` (one `<script>` line there). |
| `scripts/soundscape_build.py` | Precomputes `data/soundscape/features.json` and `weather.json`. Incremental. Needs Pillow + numpy (`requirements-soundscape.txt`). |
| `scripts/soundscape_render.mjs` | Renders scenes offline with the same engine in headless Chrome (`puppeteer-core`), to WAV/MP3. |
| `data/soundscape/real-audio.json`, `assets/audio/*.mp3` | The real NASA clips, with credits and sources. |
| `tests/soundscape_engine.test.mjs` | `node --test tests/soundscape_engine.test.mjs` checks determinism and finite numbers. |

After each daily merge, run `scripts/daily_batch.sh soundscape` (or `python3 scripts/soundscape_build.py`) so new photos get features and weather. Photos without features still play, using defaults derived from their description, and the UI says so.

## How a photo becomes sound

Inputs:

1. **Measured image features** (`features.json`, from `scripts/soundscape_build.py`): brightness, contrast, colour warmth, edge density, texture, horizon row, sky fraction, and a 16-band left-to-right brightness profile. They are measured ahead of time because NASA's image host sends no CORS headers, so a web page can show the picture but not read its pixels.
2. **Description words**: the Grok description text, tags and features are matched against small word lists (rock, sand, dust, sky, rover hardware, tracks, close-up, dark, wind, helicopter). Camera codes add small hints (a hazard camera implies ground and hardware, a SuperCam image implies close rock).
3. **Weather** (`weather.json`): Ls, temperature and a wind speed per sol.

Layers:

| Layer | Driven by |
|---|---|
| Rock drone (detuned saws + sub) | rock words, contrast; root pitch and filter follow brightness |
| Wind (brown noise, gust envelopes) | wind speed (m/s) sets gust rate, peak and bed level |
| Dust hiss (band-passed noise) | dust words, low contrast; band follows texture |
| Grit crackle (sparse noise grains) | edge density, sand and close-up words |
| Sky pad (soft sines) | sky fraction and sky words; horizon height picks the pitch |
| Rover ticks and whirs | hardware words |
| Image-scan melody | the 16-band profile picks notes left to right; scale from warmth (warm: minor pentatonic, cool: maj7 pentatonic) |
| Real Mars audio (optional) | one NASA clip chosen to match: laser zaps for SuperCam, dust devil for dusty scenes, wind for skies, otherwise the first-sounds clip |

## Mars physics

Mars's atmosphere is mostly CO2 at about 1% of Earth's sea-level pressure. Perseverance's microphone showed that sound is slower there (about 240 m/s at low pitch versus 343 m/s) and that high frequencies fade quickly. The generated sound goes through two cascaded low-pass filters (2.4 kHz and 1.5 kHz) and a high shelf (-9 dB above 900 Hz). The "Mars air" switch bypasses them for comparison. The slower speed of sound is **not** modelled. The real clips bypass the filter because they were already recorded through Mars air.

## Weather data: what is real

- **Ls** is computed from the Earth date (Allison & McEwen 2000, as in NASA Mars24). Checked against the REMS feed: 25 Aug 2026 gives 341.6 deg, the feed says 341.
- **Temperature** (Curiosity only): REMS public outreach feed, `mars.nasa.gov/rss/api/?feed=weather&category=msl`. That feed lags the rover by months, so for current sols the script uses the same season in an earlier Mars year and labels it as climatology.
- **Wind**: no public feed has a measured wind speed for these sols. REMS reports wind as `--`, the Perseverance outreach feed (`category=mars2020`) stops in 2024 and has no wind, and the PDS MEDA release (as of this build) stops at sol 1859. So wind is a **labelled estimate**: site base speed (Jezero 4.0, Gale 4.5 m/s) x seasonal factor `1 + 0.45 cos(Ls - 250)` x (Curiosity) `sqrt(temperature swing / 75 K)` x a deterministic 0.8 to 1.2 sol-to-sol variation. It is shown as "estimated" next to the sound. If the REMS feed ever carries a numeric `wind_speed` for a sol, the script uses it and labels it measured.

## Real NASA audio

All clips are Perseverance microphone recordings published by NASA, re-encoded to mono 32 kHz 64 kbps MP3 and otherwise unaltered. They were recorded in 2021, not on the day of the photo, and the page says so. Credits and source URLs are in `data/soundscape/real-audio.json` and shown on the page.

| Clip | Recorded | Credit |
|---|---|---|
| Wind, SuperCam microphone | 2021-02-22 (sol 4) | NASA/JPL-Caltech/LANL/CNES/CNRS/ISAE-Supaero |
| SuperCam laser zaps | 2021-03-02 (sol 12) | NASA/JPL-Caltech/LANL/CNES/CNRS/ISAE-Supaero |
| Dust devil | 2021-09-27 (sol 215) | NASA/JPL-Caltech/LANL/CNES/CNRS/INTA-CSIC/Space Science Institute/ISAE-Supaero |
| First sounds from Mars (rover noise filtered) | 2021-02-20 (sol 2) | NASA/JPL-Caltech |

## Render a sample offline

```bash
npm i puppeteer-core
node scripts/soundscape_render.mjs --out sample.mp3 --seconds 40          # first described photos
node scripts/soundscape_render.mjs --out sample.mp3 --ids <id1>,<id2> --earth   # --earth bypasses the Mars-air filters
```
