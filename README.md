# Mars Diary

**An open, searchable, plain-English archive of NASA Perseverance and Curiosity raw rover images.** Every image gets a short plain-language description and tags written by Grok, so you can search for *"layered rocks"*, *"wheel tracks"* or *"the helicopter"* instead of camera codes.

**Live site:** https://marsdiary.app (also at https://davidadamshirley.github.io/mars-diary/; setup in [docs/custom-domain.md](docs/custom-domain.md))

![screenshot](docs/screenshot.png)
![image page](docs/screenshot-image.png)
![map](docs/screenshot-map.png)
![globe](docs/screenshot-globe.png)

> **Sample data notice.** The repository ships with 50 real recent NASA image records whose descriptions were **written by hand for the demo** (provider `sample`). The site labels them as such. The first Grok Bot batch (20 images, 6 Dec 2026) is merged and labelled “Described by Grok”; remaining sample descriptions stay clearly labelled.

## What it does
- **Diary view:** latest sols first, one card per rover per sol, with the Earth date, camera chips, a thumbnail strip and a one-paragraph summary.
- **Plain-English search** that runs entirely in your browser (stemming-lite plus a small synonym list: *helicopter → Ingenuity*, *dust devil → whirlwind*), with highlighted results.
- **Filters:** rover, camera, sol range. Per-sol pages list every saved image.
- **Image pages** with the large image, description, tags, NASA caption, credit line, links to NASA's raw image page and full-resolution file, and an honest provenance label.
- **Map** (`map.html`): every described photo plotted at the rover's position when it was taken, clustered markers (click for the thumbnail, sol, Grok description and a link to the image page), both rovers' full drive paths and current positions, Jezero / Gale / whole-planet presets, free NASA Trek Mars basemaps. A 3D globe (`globe.html`, three.js) shows the same photos and drive paths on real Mars imagery with exaggerated MOLA elevation, with fly-to buttons for Jezero, Gale, Olympus Mons and Valles Marineris. Image pages link to it ("See on map") and show a small locator map. Positions come from NASA/JPL's public rover waypoint feeds (see [docs/map.md](docs/map.md)).
- **Future missions timeline** (`missions.html`): a visual timeline of planned, approved and proposed Mars missions from late 2026 onward (as of 6 December 2026), with country flags, status pills, launch-window bands and source links. The facts live in [`data/missions.json`](data/missions.json); see [docs/missions.md](docs/missions.md).
- **Timelapse** (`timelapse.html`): short clips built from one rover camera's frames on one sol, in time order. Curiosity clips show its drive (the numbered traverse navigation-camera images it takes while driving); Perseverance's raw feed has no drive frames, so its clips show the frames taken at its stops. Built by `scripts/make_timelapse.py` with ffmpeg from NASA's free raw-image feeds; clip, poster and WebP fallback are each under 5 MB. See [docs/timelapse.md](docs/timelapse.md). Clips are unprocessed NASA/JPL-Caltech raw images.
- **Citizen Mars Detective** (`detective.html`): the daily Grok pass gives each photo an unusualness score (0-10) and a one-line reason; visitors vote *Interesting* or *Just a rock*, and the page shows Grok's view next to the crowd's, with a leaderboard and an open dataset (CSV/JSON, CC BY 4.0; `/api/dataset`). Votes are anonymous counts in a Vercel Blob store behind small Vercel Functions in `api/`; only photos with a real Grok score appear. See [docs/detective.md](docs/detective.md).
- **Live Mars Window** (`window.html`): a full-screen ambient page showing recent real Perseverance or Curiosity photos with the rover's current local Mars time, sol and season (Ls), computed in the browser from the NASA GISS Mars24 equations, plus the latest public MEDA/REMS weather record with its date, and Earth distance and one-way light delay from JPL orbital elements. A sky tint, stars and moons are simulated and labelled when a photo was taken at a different local time. Has a TV mode and screen wake lock; see [docs/window.md](docs/window.md).
- **Mars Soundscape** (`soundscape.html`, plus a Listen button on image pages): each described photo becomes a 20 to 40 second ambient soundscape generated in your browser with Web Audio from measured image features, the words of the Grok description and a labelled wind estimate, with a thin-air low-pass filter for Mars. The sound is generated, not recorded; optional real NASA Perseverance microphone clips are labelled REAL. See [docs/soundscape.md](docs/soundscape.md).
- **Earth to Mars Trip Planner** (`plan/trip.html`): choose a launch window (2026 to 2048) and dates; transfer orbits are solved with a Lambert solver on JPL's approximate planetary elements, shown in 3D with a porkchop plot, trip time, C3, delta-v from LEO and Mars entry speed, plus an editable Starship-class propellant check. Validated against NASA/TM-2010-216764 (40 trips, C3 within 0.02 km²/s²) and Mars 2020 (C3 14.49). See [docs/trip-planner.md](docs/trip-planner.md).
- **Meet the rovers** (`rovers.html`): interactive 3D models of Perseverance and Curiosity (NASA's free official GLB models, served from this repo and viewed with Google `<model-viewer>`). Tap numbered hotspots for a plain-English "what it is / what it does / did you know" panel; camera hotspots link to that camera's photos in the diary. Includes a side-by-side fact table, with every fact cited to a NASA/JPL page. Credit: NASA/JPL-Caltech.
- **Starship Landing Site Scout** (`plan/landing.html`, in the new Plan section at `plan/`): scores 16 published candidate and reference Mars landing sites for a Starship-class lander from public data (MOLA elevation, slope and relief; SWIM ice consistency maps; computed sunlight by latitude), with adjustable weights, a coarse 60S-60N heatmap, ranked cards, a compare view, methodology and sources. Grok site notes and HiRISE boulder counts are pending a Grok Bot batch. See [docs/landing-scout.md](docs/landing-scout.md).
- **Mars Base Planner** (`plan/base.html`): pick any point on Mars (map, presets or coordinates) and get its sunlight and solar-array power through the Mars year (Appelbaum & Flood 1990 flux model with 13 years of measured dust opacity), dust-storm dips, ground temperature, NASA SWIM ice-consistency values and methane/oxygen propellant production with days to fill a Starship-class ship; assumptions are editable and the state is in the URL. Methodology, sources and validation in [docs/base-planner.md](docs/base-planner.md).
- **RSS feed** (`feed.xml`), `sitemap.xml`, Open Graph tags, favicon, responsive, keyboard-accessible, dark, cinematic design. Image `alt` text is the description. Images are hot-linked from NASA and **never stored in this repo**; the only NASA-derived files committed are the small timelapse clips in `assets/timelapse/` and the Mars globe textures in `assets/globe/` (Viking imagery and MOLA elevation, public domain).

## How descriptions are generated (honestly)
Descriptions are written by **Grok, through the owner's Grok Bot subscription**, in a scheduled Grok Bot routine. There is no paid API, no API key, and nothing runs in GitHub Actions. The routine reads a batch of image URLs prepared by a script, looks at each image, and writes a results file; a second script validates it strictly and merges it. Each description records `provider: "grok-bot"`, `model: "grok (Grok Bot)"` and `generated_at`, and the site labels it **"Described by Grok"**. Descriptions written by hand for the demo are labelled "Sample description written for the demo, not Grok output". Spec, schemas and the exact routine prompt: [docs/grok-bot-routine.md](docs/grok-bot-routine.md).

**Optional:** `scripts/describe.py --provider xai` calls the xAI API (`grok-4.7`) directly for people who have their own `XAI_API_KEY`. It is billed to that key, written to the documented API and untested live; labelled "Described by Grok (xAI API)". It is not the default.

**AI descriptions can be wrong.** They are asked to describe only what is visible and to say "appears to" when unsure. Please [report mistakes](../../issues/new?template=wrong_description.yml).

## How it works
```mermaid
flowchart LR
  A[NASA raw image feeds<br/>Perseverance + Curiosity] -->|fetch.py<br/>skip thumbnails, dedupe, sample| B[data/sols/rover/sol.json]
  B -->|prepare_batch.py<br/>up to 20 undescribed, varied| P[pending/YYYY-MM-DD.json]
  P -->|Grok Bot routine<br/>views each image, writes results| R[results/YYYY-MM-DD.json]
  R -->|merge_results.py<br/>strict validation| B
  B -->|build_index.py| C[data/index manifest + latest + search shards<br/>feed.xml + sitemap.xml]
  C --> D[Static site on Vercel (marsdiary.app)<br/>also GitHub Pages at /mars-diary/]
  A -. hot-linked images .-> D
```

## Run locally
```bash
git clone https://github.com/davidadamshirley/mars-diary && cd mars-diary
python3 -m http.server 8000      # then open http://localhost:8000/
```
Python 3.11+, standard library only at runtime. Optional: `pip install -r requirements-dev.txt` for tests and PyYAML.

```bash
python3 scripts/fetch.py                       # new metadata since last run (writes data/state.json)
python3 scripts/prepare_batch.py               # fetch + write pending/<today>.json (the batch for the Grok Bot routine)
python3 scripts/merge_results.py --no-push     # validate + merge results/<today>.json, rebuild index, commit locally
python3 scripts/build_index.py                 # manifest, search shards, map.json, feed.xml, sitemap.xml
python3 scripts/make_timelapse.py --auto      # optional: timelapse of the newest drive sol (needs ffmpeg + Pillow; see docs/timelapse.md)
python3 scripts/locate.py                      # refresh NASA rover waypoints, place new images on the map, rebuild map.json
pytest                                         # tests (needs: pip install -r requirements-dev.txt)
```
Without a results file, fetch and index still work and images simply show "Awaiting description". Nothing is ever faked.

## Run daily on your own machine
Two steps around the Grok Bot routine (see [docs/grok-bot-routine.md](docs/grok-bot-routine.md) for the routine prompt and file schemas):

```bash
scripts/daily_batch.sh prepare   # before the routine: fetch NASA metadata, write pending/<today>.json
scripts/daily_batch.sh merge     # after the routine: validate, merge, rebuild index, commit, git pull --rebase, push; then deploy Vercel project prj_QZQXCebnaxxiA0PcBOmWBSfmikIZ
NO_PUSH=1 scripts/daily_batch.sh merge   # commit locally only
```
Both take a lock (`logs/.daily_batch.lock`), log to `logs/daily-YYYY-MM-DD.log` (git-ignored) and are idempotent. Env knobs: `PYTHON`, `NO_PUSH`, `NO_FETCH`, `DATE`, `MERGE_ALL`, and the optional `TIMELAPSE=1` (after the merge, also build the newest drive sol's timelapse; see [docs/timelapse.md](docs/timelapse.md)). Defaults (`grokbot.batch_size: 20`, directories) live in [`config.yml`](config.yml).

Cron example (routine scheduled around 06:15):
```cron
 5 6 * * *  cd /path/to/mars-diary && ./scripts/daily_batch.sh prepare
45 6 * * *  cd /path/to/mars-diary && ./scripts/daily_batch.sh merge
```
The repo needs a configured `origin` and push access (SSH key or credential helper) for the push step.

A push does not by itself update https://marsdiary.app: Git auto-deploy is not linked. After merge, the run should create a production deployment with the Vercel connector (`create_deployment`) for project `prj_QZQXCebnaxxiA0PcBOmWBSfmikIZ`. See [docs/grok-bot-routine.md](docs/grok-bot-routine.md). Never print tokens.

### GitHub Actions
- `ci.yml`: tests plus a site smoke test on push/PR. No secrets.
- `fetch-index.yml`: **manual dispatch only, no schedule**. Fetches metadata and rebuilds the index *without* descriptions. It runs only if the repository variable `MARS_DIARY_ENABLED` is `true`. Prefer the local daily batch; if you use both, `git pull` first to avoid conflicts.

## Controlling cost and growth
- `fetch.max_per_rover_per_run` (default 40) and `fetch.max_per_camera_per_sol` (default 4) cap how many **new** images are kept. **Tradeoff:** NASA publishes hundreds to thousands of raw frames per sol, so this archive is a *sample*, not a complete mirror. Images that are not selected are not saved. Raise the caps if you have the capacity.
- `grokbot.batch_size` (default 20) caps how many images go to the Grok Bot routine per day, so the archive grows slowly and within your subscription's limits.
- Only described images are searchable. With the optional `xai` provider each image is one Grok vision call billed to your xAI account.
- NASA's Perseverance feed ignores sol filters and the recent feed can have gaps, so the fetcher pages through newest-first and stops at the last sol it saw.

## Backfill
```bash
python3 scripts/backfill.py --rover curiosity    --from-sol 5000 --to-sol 5010 --max-per-sol 20
python3 scripts/backfill.py --rover perseverance --from-sol 1000 --to-sol 1010
# the new images then go through the normal prepare -> routine -> merge flow
```
Rate limited, resumable (completed sols are recorded in `data/backfill.json`; `--force` redoes them), and never duplicates images. Perseverance's feed cannot be filtered by sol, so the script binary-searches the page for the sol range.

## Data layout
```
data/state.json                  newest sol seen per rover (incremental fetch)
data/sols/<rover>/<sol>.json     every saved image for that sol, with its description + provenance, and an optional sol summary
data/index/manifest.json         sols per rover, counts, cameras, search shard list
data/index/latest.json           recent diary cards for the home page
data/index/search-<rover>-<start sol>.json   compact search shards (100 sols each; described images only)
feed.xml  sitemap.xml            generated by build_index.py using site.json's base_url
site.json                        base_url + title; change base_url when a custom domain is attached
```
Description object: `{text, tags[], features[], quality: ok|dark|blurry|partial, source: ai|sample, provider (grok-bot|xai|sample), model, generated_at, label}`.

## Contributing
See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Wrong description? Use the issue template.

## Credits and licence
- Code: [MIT](LICENSE), © 2026 David Adam Shirley ([@xdas83](https://x.com/xdas83)).
- Images and image metadata: **NASA/JPL-Caltech** (with credited partners such as MSSS, ASU, LANL/CNES/IRAP). NASA imagery is generally not copyrighted; see the [JPL image use policy](https://www.jpl.nasa.gov/jpl-image-use-policy). Raw images are unprocessed. **This project is not affiliated with or endorsed by NASA.**
- Country flags on the missions timeline are a local subset of [flag-icons](https://github.com/lipis/flag-icons) (MIT).
- Mission-timeline facts are taken from official agency pages and reputable news, cited on each card, as of 6 December 2026.
- Back to the [portfolio](https://davidadamshirley.github.io/portfolio/).

## CI workflows

The test workflow (`ci/ci.yml`) and the manual metadata-only refresh (`ci/fetch-index.yml`) are kept in [`ci/`](ci/) until they are moved to `.github/workflows/`. Neither has a schedule.
