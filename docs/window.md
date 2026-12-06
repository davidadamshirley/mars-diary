# Live Mars Window (`window.html`)

A full-screen ambient page: "what is outside the rover's window right now". Meant for a TV or second screen. URL options: `?rover=curiosity`, `?tv=1` (TV mode and wake lock), `?ui=1` (never auto-hide the controls), `?at=2026-12-06T20:30:00Z` (preview another moment; the page says so).

Files: `window.html`, `assets/window.js`, `assets/window.css`, `assets/mars-time.js` (Mars time and orbit maths, no dependencies), `tests/mars-time.test.js`.

## What is real and what is simulated
| Shown | Source | Status |
|---|---|---|
| Photos | NASA raw-image feed (`mars.nasa.gov/rss/api`, CORS-enabled), Mastcam-Z / Navcam (Perseverance), Mastcam / Navcam (Curiosity); falls back to this site's own `data/sols/` files if NASA does not answer | Real, hours to days old; **not** video |
| Caption | Grok description from `data/sols/` when that image has one (labelled), else NASA's caption | Real / labelled |
| Local mean solar time, sol, Ls | `assets/mars-time.js`: NASA GISS Mars24 algorithm (Allison & McEwen 2000) | Computed |
| Sunrise / sunset | Same solar geometry, shown on the LMST clock | Computed |
| Weather | NASA public feeds `feed=weather&category=mars2020` (MEDA) and `category=msl` (REMS); newest record with a temperature, shown with its own date and age | Real but often stale (see below) |
| Earth distance, light delay | JPL approximate Keplerian elements 1800 to 2050 (Standish), Earth-Moon barycentre to Mars | Computed |
| Sky tint, darkening, stars, Phobos and Deimos | `assets/window.js` | **Simulated.** Applied only when a photo's local time differs from now by more than about 25 minutes, and labelled |

## Checks (run `node tests/mars-time.test.js`)
- LMST computed for the exposure time of four raw images matches the "local mean solar time" in NASA's own captions to within 10 seconds, and gives the right sol for both rovers. NASA captions use each mission's landing-site reference longitude (Perseverance 77.4509 E, Curiosity 137.4417 E), so the clock does too.
- REMS feed sol 4995 (Ls 341): sunrise 06:46 and sunset 18:51; computed 06:46:45 and 18:52:05.
- Earth to Mars at 2026-12-06 11:00 UTC: JPL Horizons 1.129767 AU; computed 1.129732 AU (about 5,000 km, 0.02 s of light time).

## Weather fallback
NASA's public weather feeds are outreach products and lag. On 6 Dec 2026 the Perseverance MEDA feed's newest record was sol 1133 (27 Apr 2024) and Curiosity's REMS feed was at sol 4995 (25 Aug 2026). The page shows the newest record available, prints its sol and date and says how old it is, and never presents it as current. If the feed fails, it says so and only the computed sunrise/sunset remain.

## Sky model
Sun altitude comes from latitude, solar declination and local true solar time. Brightness scales with altitude (long, dusty twilight); a blue glow appears around the horizon near sunrise and sunset; below about -8 degrees a star field fades in. Phobos and Deimos use circular equatorial orbits with arbitrary starting phases, so they illustrate rather than predict. Whether a photo looks the right brightness for its own time is not corrected.

## Notes
- Headless Chrome identifies as `HeadlessChrome` and NASA's CDN returns 403 for that user agent; real browsers work. Use a normal user agent when screenshotting.
- The wake lock needs a browser that supports the Screen Wake Lock API (Chrome, Edge, Safari 16.4+); otherwise the button says so.
- Credit: NASA/JPL-Caltech (images, weather), CAB (REMS outreach data).
