# Earth to Mars Trip Planner (`plan/trip.html`)

Pick a launch window and a departure date; the page solves the transfer orbit, flies it in 3D, draws the porkchop plot for the window and checks what a Starship-class ship would need. Everything runs in the browser from static files (three.js is vendored in `assets/vendor/three/`). No paid APIs, no build step.

| File | Role |
|---|---|
| `assets/trip-core.js` | Physics, no DOM: ephemeris, Lambert solver, propagation, porkchop grid, ship budget. Runs in Node too. |
| `assets/trip.js` | UI: 3D scene, porkchop canvas, transit chart, narrator template, live validation table, share URL. |
| `assets/trip.css`, `plan/trip.html` | Layout and style. |
| `scripts/trip_validate.mjs`, `scripts/trip_validate.test.mjs` | Validation against published numbers (`node --test scripts/trip_validate.test.mjs`). |

## Method
- **Planet positions:** Keplerian elements and rates for the Earth-Moon barycentre and Mars from E. M. Standish, *Keplerian Elements for Approximate Positions of the Major Planets*, JPL SSD, Table 1 (valid 1800-2050): <https://ssd.jpl.nasa.gov/planets/approx_pos.html>. JPL's stated errors for Mars: 40" in longitude, 25,000 km in range. Velocities are a central difference of the same ephemeris. Venus and Mercury are drawn for context only.
- **Transfer:** Lambert's problem, universal-variable formulation (Bate, Mueller & White; Curtis, *Orbital Mechanics for Engineering Students*, Alg. 5.2), zero revolutions, prograde, solved by bisection on the universal variable. Type I = transfer angle < 180 deg, Type II > 180 deg. A +-1.5 deg band round 180 deg is masked (transfer plane undefined). The transfer arc is drawn by propagating the departure state with universal-variable Kepler propagation.
- **Departure:** C3 = |v_transfer - v_Earth|^2 (Earth = EM barycentre). Delta-v from a circular parking orbit (default 300 km), impulsive: sqrt(v_inf^2 + 2 mu/r) - sqrt(mu/r).
- **Arrival:** v_inf at Mars; entry speed at 125 km = sqrt(v_inf^2 + 2 mu/r) (inertial; planet-relative is about 0.2 km/s lower for an eastbound entry).
- **Ship:** ideal rocket equation. Defaults (all editable): 1,200 t propellant, 120 t dry, 100 t payload, vacuum Isp 380 s, 0.05 km/s mid-course, 0.8 km/s landing burn, 5 % reserve, 7.5 km/s maximum Mars entry speed, 100 t per tanker flight. Feasible = delta-v closes **and** entry speed is within the limit. Sources: SpaceX Starship page (<https://www.spacex.com/vehicles/starship/technical-specifications>, now lists 1,600 t; button provided); Wilken, Sippel & Berger, DLR, HiSST 2022 (1,200 t propellant, 130 t dry, Raptor vacuum Isp 374-375 s); SpaceX's ~380 s Raptor Vacuum figure; entry-speed limit as summarised in Sci. Rep. 14 (2024) Table 1 (<https://www.nature.com/articles/s41598-024-54012-0>). These are public estimates, not data for a specific vehicle.
- **Windows:** 2026, 2028, 2031, 2033, 2035, 2037, 2039, 2041, 2043, 2046 (NASA's handbook calls it "2045"), 2048. The centre of each is the departure date of our minimum C3. Later windows are not offered because the JPL element fit ends in 2050.
- **Not modelled:** gravity losses, boil-off, tanker logistics, aerocapture, orbit insertion, return trip, launch-site and declination limits, planetary protection, crew limits. Earth-Moon barycentre stands in for Earth.

## Validation (run `node scripts/trip_validate.mjs`)
All numbers below are produced by that script and re-computed live in the page.

**1. NASA/TM-2010-216764** (Burke, Falck, McGuire, *Interplanetary Mission Design Handbook: Earth-to-Mars Mission Opportunities 2026 to 2045*, NASA Glenn, Oct 2010; <https://ntrs.nasa.gov/citations/20100037210>). Tables 2-11 give four optimised trips per window (Type I and II minimum C3, Type I and II minimum arrival v_inf) with departure/arrival dates, C3 and v_inf. Feeding the same dates to our solver:

- **40 of 40 trips** match: largest C3 difference 0.02 km2/s2, largest arrival v_inf difference 0.002 km/s. (e.g. 2026 Type II 31 Oct to 19 Aug 2027: NASA C3 9.144, v_inf 2.729; ours 9.143, 2.730. 2028 Type II 2 Dec to 16 Oct 2029: 8.928, 3.261; ours 8.928, 3.262.)
- **Date offset in three tables:** for 2035, 2037 and 2039 the dates printed in the handbook do not reproduce (as printed our C3 would be 34.7 instead of 10.19 for the first 2035 row), but all four rows of each table match to the numbers above once every date in the table is shifted by a constant: **+63 d (2035), +81 d (2037), +75 d (2039)**. The shifted dates agree with the Mars opposition dates (below) while the printed ones put launch 5 months before opposition, so we read this as a date error in those tables, not in the solver. We have not contacted the authors.
- **Minimum C3 per window**, found independently by search, versus NASA's Table 1 / table minima: 2026 9.138 (NASA 9.144), 2028 8.928 (8.928), 2031 8.237 (8.237), 2033 7.780 (7.781), 2035 10.197 (10.19), 2037 14.847 (14.84), 2039 12.174 (12.17), 2041 9.809 (9.818), 2043 8.967 (8.969), 2046 8.586 (8.587). Optimal departure dates agree with the (unshifted) tables to within about two days for 2026-2033 and 2041-2046.

**2. Mars 2020 / Perseverance.** Launch 30 Jul 2020 11:50 UTC; entry interface 18 Feb 2021 20:36:50 UTC (landing 20:43:49), 203.4 days. Our heliocentric Lambert arc gives **C3 = 14.494 km2/s2**; the Atlas V injection at separation was **C3 14.49** (ULA Mars 2020 launch booklet). Arrival v_inf 2.55 km/s; inertial entry speed 5.56 km/s at 125 km versus the reconstructed planet-relative 5.32-5.33 km/s (Way et al. 2021; Karlgaard et al. 2021): the ~0.2 km/s gap is Mars's rotation for an eastbound entry. Flight time is exact because the dates are inputs; the launch C3 agreement is the real test.

**3. Ephemeris check.** Mars oppositions computed from the elements vs the almanac: 2020-10-13, 2022-12-08, 2025-01-16, 2027-02-19, 2029-03-25, 2031-05-04, 2035-09-15 all agree to the day (difference under 1.1 d in the test).

**4. Solver self-consistency.** Propagating the solved departure velocity for the flight time lands within 50 km of Mars's position (test); C3 and v_inf are insensitive to the 0.05 d velocity differencing.

**What this does not validate:** the Starship budget (no flight data exists to check it against), and anything past 2050.

## Sample trips (defaults: 120 t dry, 100 t payload, 1,200 t propellant, 380 s)
| Window | Trip | Time | C3 | Burn from 300 km LEO | Arrival v_inf | Entry | Propellant | Feasible |
|---|---|---|---|---|---|---|---|---|
| 2026 | 31 Oct 2026 to 19 Aug 2027 (Type II, NASA min C3) | 292 d | 9.14 | 3.61 km/s | 2.73 | 5.64 | 508 t | yes, 632 t spare |
| 2026 | 14 Nov 2026 to 9 Aug 2027 (Type I) | 268 d | 11.11 | 3.70 | 2.92 | 5.73 | 525 t | yes |
| 2026 | 20 Dec 2026 to 30 May 2027 | 161 d | 40.45 | 4.92 | 6.29 | 8.00 | 814 t | no: entry 8.0 > 7.5 km/s |
| 2026 | fastest feasible, 2 Jan to 10 Jun 2027 | ~160 d | 65.7 | 6.7 total | 5.55 | 7.43 | - | yes, marginal |
| 2028 | 2 Dec 2028 to 16 Oct 2029 (Type II, NASA min C3) | 318 d | 8.93 | 3.60 | 3.26 | 5.92 | 506 t | yes |
| 2028 | 10 Dec 2028 to 20 Jul 2029 (Type I) | 222 d | 9.05 | 3.61 | 4.89 | 6.95 | 507 t | yes |
| 2028 | 5 Jan 2029 to 25 Jun 2029 | 171 d | 17.12 | 3.96 | 6.68 | 8.30 | 579 t | no: entry 8.3 km/s |
| 2028 | fastest feasible, 10 Feb to 12 Jul 2029 | ~152 d | 65.6 | - | 5.61 | 7.47 | - | yes, marginal |

Finding: with these assumptions a 3-month transit is far out of reach (the best 90-day trips need entry above 15 km/s and more delta-v than a full tank holds), and 4 months is not reachable either; **about 5 months (150-160 days) is the practical floor, and it is set by the assumed entry-speed limit, not by propellant**. Raise the limit and the ship's delta-v becomes the constraint.

## Limits
Two-body heliocentric patched conics with an approximate ephemeris: good to a few hundredths of a km2/s2 against NASA's tabulated optima, not a navigation tool. The page is a planning toy, not affiliated with NASA, JPL or SpaceX. Grok-written explainers are not implemented yet; the plain-English summary is a template and can be replaced by batch-written text later.
