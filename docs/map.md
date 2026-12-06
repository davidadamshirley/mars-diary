# Mars map: where each photo was taken

`map.html` plots every **described** image at the rover's position when the photo was taken. The page is static (Leaflet + markercluster, vendored in `assets/vendor/`); it reads `data/index/map.json` and the traverse files in `data/map/`.

## Where the positions come from

NASA/JPL publishes the rovers' waypoints and drive paths as public GeoJSON (the feeds behind NASA's MMGIS maps; no key needed):

| Rover | Waypoints | Traverse |
|---|---|---|
| Perseverance | `https://mars.nasa.gov/mmgis-maps/M20/Layers/json/M20_waypoints.json` | `.../M20_traverse.json` |
| Curiosity | `https://mars.nasa.gov/mmgis-maps/MSL/Layers/json/MSL_waypoints.json` | `.../MSL_traverse.json` |

Each waypoint is identified by the rover's `site` and `drive` counters (`RMC` = `site_drive`) and carries latitude, longitude and the sol. Every raw image in NASA's image feeds also carries `site` and `drive`, so an image is placed at the waypoint with the same `site_drive`:

- `q: "exact"`: that waypoint exists in NASA's file.
- `q: "approx"`: no such waypoint; the nearest earlier waypoint of the same site is used, or (for images with no site/drive, such as some processed Curiosity products) the latest waypoint at or before the image's sol. The map says "Approximate position" for these.

Limits worth knowing: positions are the rover's location at the end of the nearest drive step, not the exact spot of a camera pointing somewhere else; NASA's Perseverance waypoint file may lag the images by some sols (the rover is then shown at its last published waypoint); the basemap is 232 m/pixel (Viking MDIM 2.1) so zoomed-in views are soft.

## Files

| File | What |
|---|---|
| `data/sols/<rover>/<sol>.json` | each image gains `site`, `drive` (when NASA provides them) and `loc: {lat, lon, q}` |
| `data/map/waypoints-<rover>.json` | compact waypoint index `{ "site_drive": [lat, lon, sol] }` used for placement |
| `data/map/traverse-<rover>.json` | simplified drive path (about 1 m tolerance) as `lines: [[[lon, lat], ...]]` plus total km |
| `data/index/map.json` | the plotted images (described and located), each rover's latest position and counts |

## Daily flow

`scripts/daily_batch.sh merge` (via `merge_results.py`) refreshes the two waypoint files from NASA (kept as they are if a download fails or looks incomplete), looks up `site`/`drive` for newly described images, places them, then rebuilds `map.json` together with the rest of the index. Nothing extra to run. Manually: `python3 scripts/locate.py` (or `--offline`). Set `NO_MAP_FETCH=1` to skip the NASA downloads (tests do).

## Basemaps and credits

NASA Trek WMTS tiles, free and keyless: Viking MDIM 2.1 colour mosaic and MGS MOLA colour shaded relief (`trek.nasa.gov/tiles/Mars/EQ/...`, equirectangular, native zoom 0 to 7). Attribution is shown on the map. Rover tracks: NASA/JPL-Caltech.

## 3D globe

`globe.html` shows the same photos, traverses and current positions on a spinnable Mars globe (three.js r160, vendored in `assets/vendor/three/`, no CDN and no build step). The map page and the globe page switch to each other from the panel ("2D map" / "3D globe"; the current `#preset` and `?image=` carry over). Deep links: `globe.html#global`, `#jezero`, `#gale`, `#olympus`, `#valles`, and `globe.html?image=<id>`.

- Surface: the Viking MDIM 2.1 colour mosaic (NASA/JPL/USGS, via NASA Trek) baked into equirectangular textures in `assets/globe/` (`mars-color-4096.jpg` desktop, `mars-color-2048.jpg` mobile).
- Terrain: real MOLA elevation (MGS MOLA DEM 463 m, USGS Astrogeology, public domain) as `mars-height-2048.png` / `mars-height-1024.png`, 8-bit greyscale (0 = -8200 m, 255 = +21300 m). It is applied as a displacement map. Real relief is under 1% of Mars's radius, so it is exaggerated (slider 1x to 20x, default 6x) and the page says so. Pins and drive paths follow the terrain height.
- Mobile / low power: 2048 colour, 1024 height and a coarser sphere; `?quality=low|high` overrides. Rendering is on demand (idle when nothing moves).
- Pins are the same located images as the 2D map (one pin per location, count badge). Labels for major features are static data in `assets/globe.js`.

Regenerate the textures with `python3 scripts/build_globe_assets.py` (needs rasterio, pillow, numpy; reads the public USGS COG and NASA Trek tiles with range requests).
