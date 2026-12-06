# Starship Landing Site Scout: data and Grok batch

Page: `plan/landing.html` (live at https://marsdiary.app/plan/landing.html). Code: `assets/plan/landing.js`, `assets/plan/landing.css`.
Data: `data/plan/landing/` (precomputed, about 0.6 MB). Everything is public data. No paid APIs.

## What the page does

It scores published candidate landing areas for a Starship-class lander from public orbital data, with sliders for
the weights, a coarse global heatmap (60S-60N, 0.5 degree cells), ranked cards and a compare view. It is a screening
tool, not a mission decision: real site selection needs 10 m-scale slopes, HiRISE rock counts, radar and
load-bearing checks.

## Sources

| Factor | Dataset | Resolution |
|---|---|---|
| Candidate sites, constraints | Golombek et al. (2021), *SpaceX Starship Landing Sites on Mars*, LPSC 52, abstract 2420 (https://www.hou.usra.edu/meetings/lpsc2021/pdf/2420.pdf); 2015 NASA First Landing Site/Exploration Zone workshop abstracts 1012, 1044, 1053 | points |
| Elevation, slope, relief | MGS MOLA MEGDR `megt90n000eb.img`, 16 px/degree (https://pds-geosciences.wustl.edu/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/meg016/) | ~3.7 km |
| Ice | SWIM4MIM Combined Ice Consistency 0-1 m, 1-5 m, >5 m GeoTIFFs (https://swim.psi.edu/SWIM4MIMProducts.php) | 3 km, 60S-60N |
| Power | Annual mean daily top-of-atmosphere insolation from Mars orbital elements (computed) | by latitude |
| Reference sites | Landing coordinates of Viking 1/2, Phoenix, InSight, Zhurong, Perseverance | points |
| Basemap | NASA Trek Viking MDIM 2.1 and MOLA shaded relief tiles | tiles |

Not included yet, and why: numeric rock abundance (TES/IRTM) and numeric thermal inertia. The ASU numeric map
service returned HTTP 500 and only colour-coded images were downloadable, so values were not read back from colours.
HiRISE boulder counts come from the Grok batch below.

## Rebuild the data

```bash
# raw downloads into $LANDING_RAW (about 160 MB)
curl -LO https://pds-geosciences.wustl.edu/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/meg016/megt90n000eb.img
for f in Ci_0_1 Ci_1_5 Ci_5; do
  curl -L -G https://swim.psi.edu/SWIM4MIMProducts.php --data-urlencode "files[]=$f:GeoTIFF" -o $f.zip
  unzip -o $f.zip -d swim4_$f      # the PSI server sometimes truncates: re-run until `unzip -t` passes
done
LANDING_RAW=$PWD/ python3 scripts/plan/build_landing_data.py   # writes data/plan/landing/
```

Candidate list: `scripts/plan/landing_sites_src.json`.

## Grok batch (subscription, no API)

Same pattern as `docs/grok-bot-routine.md`. Grok writes a plain-English assessment per site from the computed
factors, and counts boulders in full-resolution HiRISE tiles. The page shows "Grok assessment pending" until
`data/plan/landing/grok_notes.json` exists.

```
box:   python3 scripts/plan/landing_hirise_tiles.py --pick pick.txt --jp2-dir <jp2 dir> --out pending/landing-scout/tiles [--download]
box:   python3 scripts/plan/landing_grok_batch.py prepare     ->  pending/landing-scout/YYYY-MM-DD.json
Grok Bot routine (one-off or scheduled)                       ->  results/landing-scout/YYYY-MM-DD.json
box:   python3 scripts/plan/landing_grok_batch.py merge       ->  data/plan/landing/grok_notes.json
then:  commit, git pull --rebase, push, Vercel production deploy (project prj_QZQXCebnaxxiA0PcBOmWBSfmikIZ)
```

`pick.txt` has one line per site: `<site_id> <HiRISE RED product id> <JP2 url> <LBL url>`. It was made by querying
the PDS ODE REST API (`https://oderest.rsl.wustl.edu/live2/?query=product&results=fp&output=JSON&target=mars&ihid=MRO&iid=HIRISE&pt=RDRV11&minlat=..&maxlat=..&westernlon=..&easternlon=..`)
for RED RDRs that cover each site point, and taking the smallest file. The tiles are a 3x3 grid of 1024 px crops at
native scale (25 or 50 cm/px) centred on the site point. HiRISE images are public domain (NASA/JPL-Caltech/UArizona).

The pending file holds the instructions, every site's factors and tile paths, and `results_schema`:

```json
{"schema": 1, "date": "2026-12-06", "items": [
  {"id": "AP-1", "assessment": "60-110 plain-English words, only from the given numbers",
   "boulders": {"tiles": [{"file": "/abs/path/AP-1_..._r1c1.jpg", "count_ge_1m": 3, "count_ge_2m": 0,
                           "other_hazards": "polygonal ground, one small crater", "confidence": "medium"}],
                "summary": "Few metre-scale boulders in the central tile."}}]}
```

`merge` validates every item (known site id, non-empty assessment of reasonable length, counts are non-negative
integers or null, confidence is low/medium/high) and skips bad items. Both commands are idempotent.
