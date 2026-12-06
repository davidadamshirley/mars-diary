# Mars Base Planner (`plan/base.html`)

Drop a base anywhere on Mars and see what it could sustain: sunlight and solar power through the Mars year, dust-storm dips, ground temperature, NASA SWIM ice evidence, and how fast the site could make methane and oxygen for a Starship-class ship. Everything runs in the browser on small data grids baked from public datasets; no API, no key, no cost.

Live: https://marsdiary.app/plan/base.html. State is in the URL (`?lat=&lon=&area=&eff=&tilt=&clean=&scen=&ls0=&fis=&ship=&of=&ep=&ws=&ew=&ign=`; only values that differ from the defaults are written).

## Files
| File | What |
|---|---|
| `plan/base.html` | Page, methodology, sources, validation |
| `assets/base/engine.js` | Physics (no DOM; also loads in Node) |
| `assets/base/base.js`, `base.css` | UI: Leaflet map picker (NASA Trek Viking/MOLA tiles, as on `map.html`), inputs, cards, SVG charts, templated read-out |
| `data/base/*.bin.gz`, `manifest.json` | Baked grids (gzip, unpacked in the browser with `DecompressionStream`) |
| `scripts/build_base_data.py` | Rebuilds the grids from the source files below |
| `tests/base/engine.test.mjs` | `node --test tests/base/engine.test.mjs` |

## Data grids
| Grid | Source | Resolution | Notes |
|---|---|---|---|
| Elevation | MOLA 463 m DEM, USGS Astrogeology COG (public domain) | 0.5 deg block mean | metres from the MOLA areoid |
| Albedo | MGS TES bolometric albedo, USGS Astropedia, Christensen et al. (public domain) | 1 deg | |
| Thermal inertia | Putzig & Mellon (2007) MGS TES night-side map, PDS `MGS-M-TES-5-TIMAP-V1.0` | 1 deg, mean of valid pixels | tiu = J m^-2 K^-1 s^-1/2; 250 assumed where missing (flagged) |
| Dust opacity | Montabone et al. (2015, 2020) kriged "dust scenario" maps MY24-36 (`dustscenario_MY24..36`), https://www-mars.lmd.jussieu.fr/mars/dust_climatology/ (CC BY-SA 3.0) | 3 deg lat x 6 deg lon x 5 deg Ls x 13 years | IR 9.3 um absorption CDOD at 610 Pa, stored as `c = 10.2 (v/254)^2` |
| Ice | NASA SWIM4MIM combined ice consistency, 0-1 m, 1-5 m, >5 m (Morgan, Putzig et al., Aug 2025), https://swim.psi.edu/ | 0.25 deg (5 x 5 pixel mean of 3 km pixels, >half mapped) | 60S-60N only; -1 inconsistent, 0 inconclusive, +1 consistent; no depth |

## Physics and constants
| Item | Value | Source |
|---|---|---|
| Solar irradiance at 1 AU | 1,361 W/m2 | NASA Mars Fact Sheet (Earth column) |
| Semimajor axis, eccentricity, obliquity | 1.52366 AU, 0.09341, 25.19 deg | NASA Mars Fact Sheet |
| Perihelion | Ls 251 deg | Allison & McEwen (2000) |
| Sol | 88,775.244 s; 668.6 sols/year (669 steps used) | NASA Mars Fact Sheet |
| Surface sunlight | `G = S cos z f(z,tau,al)/(1-al)`, polynomial of Table III | Appelbaum & Flood (1990), NASA TM-103621; flux function from Pollack. Valid tau <= 6, z <= 85 deg (clamped). Re-implemented and checked against their Tables I and II (mean error 0.5-0.7%). |
| Direct beam | `S exp(-tau/cos z)` | same (Beer's law) |
| IR -> visible dust opacity | x 2.6 | Montabone et al. (2015) |
| Opacity at a site | `tau_vis = 2.6 x CDOD610 x P_site/610 Pa` | Montabone et al.; MCD convention |
| Pressure | `610 Pa exp(-h/11 km)`; seasonal range x 4.0/6.36 to 8.7/6.36 | NASA Mars Fact Sheet |
| Tilted arrays | equator-facing, isotropic sky + ground reflection | Liu & Jordan (1963) |
| Cell efficiency (default) | 27.4% | Mars-spectrum triple-junction cell, WCPEC 2006 (doi:10.1109/WCPEC.2006.279843); array packing/wiring losses not applied |
| Dust on the array | 0.2%/sol typical (0.05-2%); mean derate = 0.2% x cleaning interval / 2 | Lorenz et al. (2020), "Lander and rover histories of dust accumulation..." |
| CO2 frost point | `3182.48 / (23.3494 - ln(P/100))` K | Mars GCM fit (Forget et al. 1999, JGR 104, 24155) |
| CO2 latent heat | 5.9e5 J/kg | Forget et al. (1999) |
| Ground heat capacity | 1.2e6 J/m3/K (assumed) | assumption; conductivity from `k = TI^2/(rho c)` |
| Starship propellant | 1,200 t | SpaceX Starship page |
| O2:CH4 | 3.6 by mass | Raptor, as publicly stated |
| Net water, CO2 per kg CH4 | 2.25 kg, 2.75 kg | stoichiometry: CO2 + 4H2 -> CH4 + 2H2O, Sabatier water recycled to the electrolyser |
| Plant energy | 8.23 kWh/kg CH4+O2 | NASA (2023) "Kiloton Class ISRU Systems", NTRS 20230018562: ~190 kW continuous for ~18.5 kg/h O2 + ~4.6 kg/h CH4. TU Delft (2023) modelled 6.52. |
| Water mining energy | 5.35 kWh/kg (borehole), 11.8 kWh/kg (regolith) | same NASA report: 2 rigs x 27.5 kWe peak for 150 t in 20 months; water extraction rig ~55 kWe peak for 3.4 t/month. Peak power over throughput, so conservative. |
| Fission | 10 kWe per unit, continuous | NASA Kilopower (NTRS 20160012354) |
| Synodic period | 779.94 d | NASA Mars Fact Sheet |

## Model choices to know about
- Typical/worst/p90 dust are per-season statistics across 13 Mars years, taken separately at each 5 deg of Ls, so the "worst case" envelope is not a single real year. The "replay Mars Year N" option uses one real year.
- Production is blocked for ice-mined water where both shallow SWIM layers are below 0.15 (this page's own threshold, matching its "weakly consistent" label). A what-if checkbox overrides it. Poleward of 60 deg there is no SWIM map, so nothing is gated there; the page cites Phoenix (Smith et al. 2009) and neutron data (Boynton et al. 2002) for shallow high-latitude ice.
- The plant is assumed to have ideal energy storage and to run steadily on the daily energy. Cold, altitude (CO2 compression), plant and array mass, mining logistics and crew power are not modelled.
- Ground temperature is a bare-surface 1-D conduction model (22 layers, implicit, two spin-up years, 72 steps/sol) with no atmospheric infrared. Validation: Jezero (MEDA surface, Munguira et al. 2023, doi:10.1029/2022JE007559) measured 192/273, 191/277, 189/293 K (low/high at Ls 25, 90, 180) against 174/264, 176/263, 175/272 modelled; Gale (REMS, Martinez et al. 2017) about 173/289 K annual extremes against 162/280. The model runs 10-20 K cold.

## Sample results (defaults: 50,000 m2 array, 27.4%, cleaned every 100 sols, typical dust, start Ls 0, borehole water)
| | Jezero (18.44N, 77.45E) | Arcadia Planitia (47N, 168W) |
|---|---|---|
| Elevation, pressure | -2,126 m, 740 Pa | -4,001 m, 878 Pa |
| SWIM Ci 0-1 / 1-5 / >5 m | -0.18 / 0.07 / 0.00 | 0.59 / 0.35 / 0.63 |
| Sunlight on flat ground | 3.49 kWh/m2/sol | 2.69 kWh/m2/sol |
| Average array power | 1.74 MW | 1.34 MW |
| Ground temperature (annual low/high) | 164 / 273 K | 148 / 263 K, CO2 frost to 11 kg/m2 |
| Peak dust opacity on record | 4.5 | 2.0 |
| Local water mining | blocked (no ice evidence) | allowed |
| Propellant per Mars year | 2,654 t if water were available (what-if) | 2,045 t |
| Days to fill 1,200 t | none without ice; 285 d with the what-if | 293 d |

## Grok narration
The read-out card is a template that fills sentences from the computed numbers; it says so on the page. Grok-written summaries for the presets (Arcadia, Jezero, Gale, Phlegra, Hellas, poles) can be produced in a Grok Bot batch later from the `window.__baseResult` numbers and dropped into a `data/base/narration.json`; the UI does not read such a file yet.

## Rebuilding the grids
```bash
python3 -m venv venv && venv/bin/pip install numpy netcdf4 rasterio
# put the source files under one folder, as listed at the top of scripts/build_base_data.py, then:
venv/bin/python scripts/build_base_data.py <work-folder> data/base
```
SWIM4MIM GeoTIFFs are fetched from https://swim.psi.edu/SWIM4MIMProducts.php (select GeoTIFF for the three Combined Ice Consistency maps).

## Sources
- Appelbaum & Flood (1990), Solar radiation on Mars: update 1990, NASA TM-103621. https://ntrs.nasa.gov/citations/19910005804
- Montabone et al. (2015) Icarus 251, 65; Montabone et al. (2020) JGR Planets, doi:10.1029/2019JE006111. https://www-mars.lmd.jussieu.fr/mars/dust_climatology/
- Morgan, Putzig et al. (2025) and the SWIM project, Planetary Science Institute. https://swim.psi.edu/
- Putzig & Mellon (2007) Icarus 191, 68, doi:10.1016/j.icarus.2007.05.013
- Christensen et al., TES albedo, USGS Astropedia; MOLA DEM, USGS Astrogeology
- NASA Mars Fact Sheet. https://nssdc.gsfc.nasa.gov/planetary/factsheet/marsfact.html
- Allison & McEwen (2000) Planet. Space Sci. 48, 215
- NASA (2023) Kiloton Class ISRU Systems. https://ntrs.nasa.gov/citations/20230018562
- TU Delft (2023) Mars in-situ propellant production, MSc thesis. https://resolver.tudelft.nl/uuid:b003bd43-1479-48db-bcd0-eeb00975490e
- NASA Kilopower overview (2016). https://ntrs.nasa.gov/citations/20160012354
- Lorenz et al. (2020) dust accumulation on Mars solar arrays; Mars Exploration Rover array dust factor
- Munguira et al. (2023) JGR Planets, doi:10.1029/2022JE007559; Martinez et al. (2017) Space Sci. Rev., doi:10.1007/s11214-017-0360-x
- Smith et al. (2009) Science 325, 58; Boynton et al. (2002) Science 297, 81
