# Science pages

`science/` holds pages built on free public NASA/JPL data, plus a citizen-science directory. Everything runs in the browser except the Earth–Mars
distance, which needs a small server function because JPL Horizons sends no CORS header.

| Page | Data | Label on page |
|---|---|---|
| `science/clock.html` | Mars24 maths in `assets/science/mars24.js`; `/api/mars-distance` (JPL Horizons) | Computed, Ephemeris |
| `science/weather.html` | Curiosity REMS outreach JSON (`mars.nasa.gov/rss/api/?feed=weather&category=msl&feedtype=json`, CORS open) | Measured, Delayed |
| `science/traverse.html` | MMGIS waypoint GeoJSON for M20 and MSL (`mars.nasa.gov/mmgis-maps/...`, CORS open) | Measured |
| `science/cameras.html` | Static, from NASA instrument pages and PIA16799 / PIA16800 | Reference |
| `science/seasons.html` | Ls from Mars24, NASA's 2019 list of global dust storms, Lemmon et al. tau archive (linked) | Computed, Reference, Archive |
| `science/citizen.html` | Official joinable projects only (Cloudspotting on Mars, Cloudspotting on Mars: Shapes, HiWish), checked 6 Dec 2026 against project pages and the Zooniverse API | Reference |

## Mars clock

- `assets/science/mars24.js` follows the NASA GISS algorithm page (updated 2025-01-07) step by step (A-1 to D-6).
  `tests/science/mars24.test.js` checks both GISS worked examples, the NAIF Sol 0 midnights, NASA raw-image caption
  times and the Mars Year start dates.
- TT−UTC uses the leap-second table (69.184 s since 2017). If IERS announces a new leap second, add it to `LEAPS`.
- Mission sols count whole mission-clock sols since the Sol 0 midnight in the NAIF kernels
  (`msl_lmst_gc120806_v3.tsc`, `m2020_lmst_jez_v3.tsc`), 88775.244 ET seconds per sol.
- `R_M` is the Mars–Sun distance. It is never shown as the Earth–Mars distance.

## `/api/mars-distance`

`api/mars-distance.js` asks Horizons for geocentric Mars range (`CENTER=500@399`, `COMMAND=499`, `QUANTITIES=20`) for the
current hour plus four, and returns `{ok, points:[{t, au, km, light_s, deldot_km_s}], ...}` with
`Cache-Control: public, s-maxage=3600, stale-while-revalidate=3600`, so Horizons sees at most about one request per hour
per CDN region. On failure it returns 502 with a 60 s cache; the page then says the distance is unavailable and does not
estimate it. No key, no storage, free on the Hobby plan. Tests: `tests/science/mars-distance.test.js` (offline fixture).

## Known limits

- REMS outreach JSON lags the rover (latest sol 4995, 25 Aug 2026, when this was built). The page shows the sol and date
  of the reading and how many sols old it is. Wind and humidity are empty in that feed; `atmo_opacity` ("Sunny") is not
  shown because it is not optical depth.
- The public Perseverance MEDA daily feed has not updated since sol 1133 (27 Apr 2024). The page says so and links PDS.
- Curiosity's `dist_km` field is not monotonic over history, so the distance chart is the running sum of per-drive
  `dist_m`. The headline total is NASA's latest `dist_km`.
- Rover local times use the landing-site coordinates, not the rover's current position (a difference under a minute).


## Citizen science

`science/citizen.html` lists only projects verified as accepting public volunteers on 6 December 2026:
Cloudspotting on Mars (NASA JPL, Zooniverse), Cloudspotting on Mars: Shapes (CSUSB/JPL, MAVEN; re-checked live
via the Zooniverse API the same day), and HiWish (University of Arizona HiRISE). A short note records that
AI4Mars and Planet Four (including Terrains and Ridges) have finished and are not offered as joinable.
Re-check Shapes before a later reprint; volunteer workflows can finish when their data is complete.

## Tests

`pytest` runs `tests/test_science.py`, which also runs `node --test tests/science/*.test.js`.

## Navigation

The header nav and footer on every page are written by `scripts/sync_nav.py` (the `Science` dropdown lists the hub and the five
science pages; the current page and its group get `aria-current`). After editing a science page's header, run `python3 scripts/sync_nav.py`.
