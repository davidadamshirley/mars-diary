# Vendored libraries

Served from the site itself so the map works as a static site with no CDN and no build step.

| File | Library | Version | License |
|---|---|---|---|
| `leaflet.js`, `leaflet.css` | [Leaflet](https://leafletjs.com) | 1.9.4 | BSD-2-Clause (`LEAFLET-LICENSE.txt`) |
| `leaflet.markercluster.js`, `MarkerCluster.css`, `MarkerCluster.Default.css` | [Leaflet.markercluster](https://github.com/Leaflet/Leaflet.markercluster) | 1.5.3 | MIT |
| `three/three.module.min.js`, `three/OrbitControls.js` | [three.js](https://threejs.org) (ES modules) | r160 | MIT (`three/LICENSE-three.txt`) |

Unmodified copies from npm (`unpkg.com/leaflet@1.9.4`, `unpkg.com/leaflet.markercluster@1.5.3`). three.js r160 comes from `cdn.jsdelivr.net/npm/three@0.160.0` (`build/three.module.min.js`, `examples/jsm/controls/OrbitControls.js`).
