#!/usr/bin/env python3
"""One-off helper: bake the static textures used by globe.html (not part of the daily run).

  pip install rasterio pillow numpy
  python3 scripts/build_globe_assets.py

Outputs (assets/globe/):
  mars-color-4096.jpg / mars-color-2048.jpg   Viking MDIM 2.1 colour mosaic (NASA/JPL/USGS), stitched from the free NASA Trek WMTS tiles
  mars-height-2048.png / mars-height-1024.png MOLA elevation (USGS Astrogeology MOLA DEM 463 m, CC0), 8-bit: 0 = -8200 m, 255 = +21300 m
Both are equirectangular, longitude -180..180 left to right. No API keys.
"""
from __future__ import annotations

import io
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[1] / "assets" / "globe"
TREK = ("https://trek.nasa.gov/tiles/Mars/EQ/Mars_Viking_MDIM21_ClrMosaic_global_232m/1.0.0/default/default028mm/"
        "{z}/{y}/{x}.jpg")
DEM = ("/vsicurl/https://asc-pds-services.s3.us-west-2.amazonaws.com/wms_basemaps3/Mars/MOLA/"
       "mola128_mola64_merge_90Nto90S_SimpleC_clon0_cog.tif")
H_MIN, H_MAX = -8200.0, 21300.0


def color(z: int = 3) -> Image.Image:
    cols, rows = 2 ** (z + 1), 2 ** z
    img = Image.new("RGB", (cols * 256, rows * 256))
    for y in range(rows):
        for x in range(cols):
            req = urllib.request.Request(TREK.format(z=z, y=y, x=x), headers={"User-Agent": "mars-diary-build/1.0"})
            with urllib.request.urlopen(req, timeout=60) as r:
                img.paste(Image.open(io.BytesIO(r.read())).convert("RGB"), (x * 256, y * 256))
    return img


def height(width: int) -> Image.Image:
    import rasterio
    from rasterio.enums import Resampling
    with rasterio.open(DEM) as ds:
        a = ds.read(1, out_shape=(width // 2, width), resampling=Resampling.average).astype("float32")
    a = np.clip((a - H_MIN) / (H_MAX - H_MIN), 0, 1)
    return Image.fromarray((a * 255 + 0.5).astype("uint8"), "L")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    c = color(3)
    c.save(OUT / "mars-color-4096.jpg", quality=80, optimize=True, progressive=True)
    c.resize((2048, 1024), Image.LANCZOS).save(OUT / "mars-color-2048.jpg", quality=82, optimize=True, progressive=True)
    height(2048).save(OUT / "mars-height-2048.png", optimize=True)
    height(1024).save(OUT / "mars-height-1024.png", optimize=True)
    for p in sorted(OUT.iterdir()):
        print(p.name, p.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
