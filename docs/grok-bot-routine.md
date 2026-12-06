# Grok Bot routine: spec

Mars Diary descriptions are written by Grok through a **scheduled Grok Bot routine** (a subscription feature; no paid API, no API key). The routine is created by the owner inside Grok Bot. Nothing in this repo creates or calls it. The repo only produces the input file and merges the output file.

```
box:   scripts/daily_batch.sh prepare   ->  pending/YYYY-MM-DD.json
Grok Bot routine (scheduled)            ->  results/YYYY-MM-DD.json
box:   scripts/daily_batch.sh merge     ->  data/ + index, commit, pull --rebase, push
run:   Vercel connector create_deployment for project prj_QZQXCebnaxxiA0PcBOmWBSfmikIZ
```

Run `prepare` shortly **before** the routine fires and `merge` some time **after** it has finished, for example:

```cron
 5 6 * * *  cd /path/to/mars-diary && scripts/daily_batch.sh prepare
45 6 * * *  cd /path/to/mars-diary && scripts/daily_batch.sh merge
```
(Routine scheduled at about 06:15 in this example.) Both commands are idempotent. `prepare` re-run on the same day leaves an unprocessed pending file untouched; `merge` with no results file just reports that the routine has not run yet. Use `NO_PUSH=1 scripts/daily_batch.sh merge` to commit locally only, and `MERGE_ALL=1` to merge every waiting results file.

The public site is hosted on **Vercel** (Hobby) at https://marsdiary.app, project `prj_QZQXCebnaxxiA0PcBOmWBSfmikIZ`. Git auto-deploy is not linked, so a push alone does not update the live site. After a successful `merge` (and any other change that should go live), the Grok Bot / agent run that performed the merge must also create a **production** deployment with the Vercel connector: `user-Vercel` tool `create_deployment`, project `prj_QZQXCebnaxxiA0PcBOmWBSfmikIZ`, team `team_EOOqf6fxAK0VB8SvsSd6KdVW`. Deploy the static site files (`index.html`, `about.html`, `image.html`, `detective.html`, `assets/`, `data/`, `feed.xml`, `sitemap.xml`, `site.json`) **and** the voting functions (`api/`, `package.json`); leaving `api/` out would switch the Detective votes off. The votes live in the project's Vercel Blob store (`BLOB_READ_WRITE_TOKEN` is already set on the project); see [docs/detective.md](detective.md). Always deploy from a fresh clone of the latest `origin/main`, never from a shared working tree; `python3 scripts/vercel_manifest.py --root <clone> --out /tmp/vercel-site` lists every deployable file (including `api/`, `package.json`, `globe.html`, `assets/globe/`) with its sha1 and writes the base64 bodies for `upload_file`. After deploying, check that `https://marsdiary.app/api/votes` returns 200. Never print tokens. `scripts/merge_results.py` prints this reminder after a successful push.

The routine must be able to read `pending/YYYY-MM-DD.json` and write `results/YYYY-MM-DD.json` on the box (or in whatever shared location you configure with `grokbot.pending_dir` / `grokbot.results_dir` in `config.yml`). The `results_path` field inside each pending file is the absolute path to write.

## Pending file (`pending/YYYY-MM-DD.json`)

Written by `scripts/prepare_batch.py`. Up to `grokbot.batch_size` (default 20) undescribed images, newest sols first, spread across rovers and cameras.

```json
{
  "schema": 1,
  "date": "2026-12-06",
  "created_at": "2026-12-06T06:05:02Z",
  "results_path": "/path/to/mars-diary/results/2026-12-06.json",
  "items": [
    {
      "id": "perseverance-2058-NRF_2058_0802712345_123ECM_N0630000NCAM00501_01_195J01",
      "rover": "perseverance",
      "sol": 2058,
      "earth_date": "2026-12-04",
      "camera": "NAVCAM_LEFT",
      "camera_name": "Navigation Camera (left)",
      "image_url": "https://mars.nasa.gov/mars2020-raw-images/pub/ods/surface/sol/02058/ids/edr/browse/ncam/NRF_2058_0802712345_123ECM_N0630000NCAM00501_01_195J01_1200.jpg",
      "nasa_caption": "NASA's Mars Perseverance rover acquired this image using its Left Navigation Camera. This image was acquired on Dec. 4, 2026 (Sol 2058).",
      "page_url": "https://mars.nasa.gov/mars2020/multimedia/raw-images/image-detail/NRF_2058_0802712345_123ECM_N0630000NCAM00501_01_195J01/"
    },
    {
      "id": "curiosity-5094-3000000123MR0001230000000E01_DXXX",
      "rover": "curiosity",
      "sol": 5094,
      "earth_date": "2026-12-05",
      "camera": "MAHLI",
      "camera_name": "Mars Hand Lens Imager",
      "image_url": "https://mars.nasa.gov/msl-raw-images/msss/05094/mahli/3000000123MR0001230000000E01_DXXX.jpg",
      "nasa_caption": "This raw image was taken by MAHLI onboard NASA's Mars rover Curiosity on Sol 5094.",
      "page_url": "https://mars.nasa.gov/raw_images/987654"
    },
    {
      "id": "perseverance-2057-EXAMPLE_ID_OF_A_SCORE_ONLY_ITEM",
      "rover": "perseverance", "sol": 2057, "earth_date": "2026-12-03", "camera": "SHERLOC_WATSON",
      "camera_name": "Sherloc Watson", "image_url": "https://example.invalid/already-described.jpg",
      "nasa_caption": "", "page_url": "", "score_only": true,
      "description": "The description Grok already wrote for this image (context only; do not rewrite it)."
    }
  ]
}
```

(`image_url` is the medium/large JPG; always https. Ids and URLs above are illustrative; real files contain real ones.)

## Results file (`results/YYYY-MM-DD.json`)

Written by the routine. `generated_at` is stored as the description timestamp. `summaries` is optional.

```json
{
  "schema": 1,
  "date": "2026-12-06",
  "generated_at": "2026-12-06T06:21:44Z",
  "results": [
    {
      "id": "perseverance-2058-NRF_2058_0802712345_123ECM_N0630000NCAM00501_01_195J01",
      "description": "A flat, sandy plain with scattered pale rocks stretches towards a low, hazy horizon. Part of the rover's deck appears at the bottom edge of the frame.",
      "tags": ["sandy plain", "pale rocks", "horizon", "rover deck", "navcam view"],
      "features": ["rocks", "sand", "horizon", "rover hardware"],
      "quality": "ok",
      "oddity_score": 2,
      "oddity_reason": "Ordinary sandy ground with scattered pale rocks."
    },
    {
      "id": "perseverance-2057-EXAMPLE_ID_OF_A_SCORE_ONLY_ITEM",
      "oddity_score": 8,
      "oddity_reason": "A rock face with unusual spherical pits that look unlike the surrounding rocks."
    },
    {
      "id": "curiosity-5094-3000000123MR0001230000000E01_DXXX",
      "skipped": true,
      "reason": "image URL returned an error"
    }
  ],
  "summaries": [
    {
      "rover": "perseverance",
      "sol": 2058,
      "text": "Perseverance's navigation camera looked across a flat, sandy plain dotted with pale rocks."
    }
  ]
}
```

### Oddity scores (Citizen Mars Detective)

Every result also carries `oddity_score` (integer 0-10) and `oddity_reason` (one line, 8-160 characters) so the site can show Grok's daily picks of unusual photos on `detective.html`. 0 = ordinary ground or sky; 3-5 = mildly interesting; 6 or more = **flagged** ("Grok flagged this"); 9-10 = very unusual (odd rock shapes, tracks or marks, cloud or dust shapes, strange textures, unexpected objects). Judge only what is visible, the same way as for descriptions: no claims about life, water or origin. Scores are one model's opinion of one JPEG; the site says so.

`pending` items with `"score_only": true` are images Grok **already described** before oddity scoring existed. For these, return only `id`, `oddity_score` and `oddity_reason` (no new description). `prepare` adds up to `grokbot.oddity_backfill_per_batch` (default 20) of them to each batch until every Grok-described image has a real score. Nothing is ever scored by a script or by guesswork: images without a score are simply not on the Detective page.

### Validation (enforced by `scripts/merge_results.py`)
Invalid items are **rejected and reported**, never merged; valid items in the same file still are.

- every `id` must be in the matching pending file; no duplicates; image must still be undescribed
- `description`: 1-3 sentences, 40-400 characters
- `tags`: 3-10 strings, all lowercase, no duplicates
- `features`: zero or more, each from the vocabulary below
- `quality`: one of `ok`, `dark`, `blurry`, `partial`
- `oddity_score` / `oddity_reason`: both or neither (the prompt asks for both); score is an integer 0-10 (not a string, not a boolean); reason 8-160 characters, at most 2 short sentences. A bad value rejects the whole item so it is retried later. `score_only` pending items must return both fields and are only accepted for images that already have a Grok description and no score yet
- `skipped: true` (with a `reason`) is reported and left undescribed, to be retried in a later batch
- file-level: `generated_at` required; `date` (if present) must match the pending file
- `summaries` (optional): `rover` + `sol` must appear in the pending file; 40-700 chars, 1-4 sentences; an existing real summary is never overwritten

### Allowed `features` vocabulary
`rocks`, `layered rock`, `sand`, `dust devil`, `sky`, `rover hardware`, `helicopter`, `wheel tracks`, `calibration target`, `drill hole`, `shadow`, `horizon`, `close-up`

### Provenance written to the site data
`{provider: "grok-bot", label: "Described by Grok", model: "grok (Grok Bot)", source: "ai", generated_at: <results.generated_at>}`

## The routine prompt

Paste this as the routine's instructions. Replace `<REPO>` with the repo path on the box (or give the routine the pending file path directly).

```text
You are the Mars Diary describer. Work only with the two files named below.

1. Open the file <REPO>/pending/<TODAY>.json (TODAY = today's date in UTC, YYYY-MM-DD).
   If it does not exist, stop and do nothing.
2. For EACH object in "items": open and look at the image at "image_url".
   Use "camera_name", "rover", "sol" and "nasa_caption" only as context.
3. Write a factual, plain-English description of what is visible:
   - 2 or 3 sentences, 40 to 400 characters in total.
   - Describe only what you can see. Use "appears to" when unsure.
   - No speculation about science, water, life or geology beyond what is visible.
   - Do not invent place names or feature names. Do not just repeat the camera name.
   - Mention the camera or rover hardware only if it is actually visible in the frame.
4. Add "tags": 3 to 10 short, lowercase, distinct search tags (for example "layered rock", "sand ripples", "wheel tracks").
5. Add "features": zero or more of exactly these words, only where visible:
   rocks, layered rock, sand, dust devil, sky, rover hardware, helicopter, wheel tracks,
   calibration target, drill hole, shadow, horizon, close-up
6. Add "quality": one of "ok", "dark", "blurry", "partial"
   (partial = mostly empty, cropped, or a calibration frame).
6b. Add "oddity_score": an INTEGER from 0 to 10 for how unusual the photo looks compared with a typical
   rover photo, and "oddity_reason": ONE short line (8 to 160 characters) saying what is unusual, or
   why it is ordinary. 0-2 ordinary ground, sky or hardware; 3-5 mildly interesting; 6-8 clearly unusual
   (odd rock shape or texture, tracks or marks, unusual cloud or dust shape, unexpected object);
   9-10 very rare. Be strict: most images should score 0-3. Describe only what is visible; do not claim
   life, water or an origin.
6c. Items with "score_only": true were described before. Do NOT write a description for them: output
   only {"id": "<id>", "oddity_score": N, "oddity_reason": "<one line>"} (the "description" field in the
   pending item is only context).
7. If an image cannot be opened or viewed, do not guess: output
   {"id": "<id>", "skipped": true, "reason": "<short reason>"} for that item.
8. Optional: if three or more items share the same rover and sol, add one entry to "summaries":
   {"rover": "...", "sol": N, "text": "<2-3 sentence summary using only what your descriptions say>"}.
9. Build ONE JSON object, exactly:
   {"schema": 1, "date": "<TODAY>", "generated_at": "<current UTC time, YYYY-MM-DDTHH:MM:SSZ>",
    "results": [ ... one entry per pending item, same "id" ... ], "summaries": [ ... optional ... ]}
10. Write it ATOMICALLY: write to <REPO>/results/<TODAY>.json.tmp, then rename it to
    <REPO>/results/<TODAY>.json.
11. Never edit, create or delete any other file. Never run git. Do not change any "id".
```

## Box commands
```bash
scripts/daily_batch.sh prepare   # fetch new NASA metadata, write pending/<today>.json, print its path (before the routine)
scripts/daily_batch.sh merge     # validate + merge results/<today>.json, rebuild index, commit + pull --rebase + push (after the routine)
# then: Vercel connector create_deployment for project prj_QZQXCebnaxxiA0PcBOmWBSfmikIZ (production)
```
`merge` prints a REJECTED line for every invalid item and keeps a copy of the pending file, results file and a `.rejected.json` report in `pending/done/`. `pending/` and `results/` are git-ignored. After a successful push it also reminds you to deploy to Vercel (`prj_QZQXCebnaxxiA0PcBOmWBSfmikIZ`) with the Vercel connector, because Git auto-deploy is not linked.

## Optional: your own xAI API key
If you run your own copy and prefer the API, `python3 scripts/describe.py --provider xai` calls the xAI Responses API (`grok-4.7`) directly. It needs `XAI_API_KEY`, **is billed to that key**, and is untested live by this project. Its descriptions are labelled "Described by Grok (xAI API)". It is not part of the default flow.
