#!/usr/bin/env python3
"""Cut full-resolution HiRISE RED tiles around each Starship candidate site for the Grok Bot boulder batch.

Inputs: a HiRISE RDR RED JP2 + its PDS label per site (public domain, NASA/JPL-Caltech/UArizona), listed in
a pick file of lines "<site_id> <PRODUCT_ID> <jp2_url> <label_url>" (see docs/landing-scout.md for how the pick
file is made from the PDS ODE REST API). Output: 3x3 grid of 1024 px JPEG tiles centred on the site point plus
tiles.json with the ground footprint of every tile. Needs: numpy, pillow, glymur (OpenJPEG). No network calls
except optional downloads with --download. No paid APIs.

  python3 scripts/plan/landing_hirise_tiles.py --pick pick.txt --jp2-dir /path/jp2 --out pending/landing-scout/tiles
"""
from __future__ import annotations
import argparse, json, math, re, subprocess
from pathlib import Path
import numpy as np
from PIL import Image

TILE = 1024
GRID = 3


def label_values(text: str) -> dict:
    keys = ["CENTER_LATITUDE", "CENTER_LONGITUDE", "MAP_SCALE", "LINE_PROJECTION_OFFSET", "SAMPLE_PROJECTION_OFFSET",
            "A_AXIS_RADIUS", "LINES", "LINE_SAMPLES", "MAP_PROJECTION_TYPE"]
    out = {}
    for k in keys:
        m = re.search(rf"^\s*{k}\s*=\s*\"?([^\s<\"]+)", text, re.M)
        if m:
            v = m.group(1)
            try:
                out[k] = float(v)
            except ValueError:
                out[k] = v
    return out


def latlon_to_pixel(lab: dict, lat: float, lon_e: float) -> tuple[float, float]:
    """HiRISE RDR EQUIRECTANGULAR (planetocentric, positive east). Returns 0-based (line, sample)."""
    if lab.get("MAP_PROJECTION_TYPE") != "EQUIRECTANGULAR":
        raise SystemExit("only EQUIRECTANGULAR RDRs are supported (polar stereographic is not needed for these sites)")
    R = lab["A_AXIS_RADIUS"] * 1000.0
    scale = lab["MAP_SCALE"]
    clat, clon = math.radians(lab["CENTER_LATITUDE"]), math.radians(lab["CENTER_LONGITUDE"])
    x = R * (math.radians(lon_e) - clon) * math.cos(clat)
    y = R * math.radians(lat)
    sample = x / scale + lab["SAMPLE_PROJECTION_OFFSET"]
    line = lab["LINE_PROJECTION_OFFSET"] - y / scale
    return line, sample


def pixel_to_latlon(lab: dict, line: float, sample: float) -> tuple[float, float]:
    R = lab["A_AXIS_RADIUS"] * 1000.0
    scale = lab["MAP_SCALE"]
    clat, clon = math.radians(lab["CENTER_LATITUDE"]), math.radians(lab["CENTER_LONGITUDE"])
    x = (sample - lab["SAMPLE_PROJECTION_OFFSET"]) * scale
    y = (lab["LINE_PROJECTION_OFFSET"] - line) * scale
    return math.degrees(y / R), math.degrees(clon + x / (R * math.cos(clat)))


def main(argv=None):
    import glymur
    ap = argparse.ArgumentParser()
    ap.add_argument("--pick", required=True)
    ap.add_argument("--sites", default=str(Path(__file__).resolve().parents[2] / "data/plan/landing/sites.json"))
    ap.add_argument("--jp2-dir", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--download", action="store_true", help="download missing JP2/LBL files with curl")
    a = ap.parse_args(argv)
    sites = {s["id"]: s for s in json.loads(Path(a.sites).read_text())}
    jdir, out = Path(a.jp2_dir), Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for row in Path(a.pick).read_text().split("\n"):
        if not row.strip():
            continue
        sid, pid, jp2_url, lbl_url = row.split()
        jp2, lbl = jdir / f"{pid}.JP2", jdir / f"{pid}.LBL"
        if a.download:
            for p, u in ((lbl, lbl_url), (jp2, jp2_url)):
                if not p.exists():
                    subprocess.run(["curl", "-sL", "--retry", "3", "-o", str(p), u], check=True)
        lab = label_values(lbl.read_text(errors="replace"))
        s = sites[sid]
        line, samp = latlon_to_pixel(lab, s["lat"], s["lon_e"])
        img = glymur.Jp2k(str(jp2))
        H, W = img.shape[:2]
        half = TILE * GRID // 2
        r0, c0 = int(round(line)) - half, int(round(samp)) - half
        if not (0 <= line < H and 0 <= samp < W):
            print(f"{sid}: site point is outside {pid} ({line:.0f},{samp:.0f} vs {H}x{W}); skipped")
            continue
        rr0, cc0, rr1, cc1 = max(r0, 0), max(c0, 0), min(r0 + 2 * half, H), min(c0 + 2 * half, W)
        block = img[rr0:rr1, cc0:cc1].astype(np.float32)
        full = np.zeros((2 * half, 2 * half), np.float32)
        full[rr0 - r0:rr1 - r0, cc0 - c0:cc1 - c0] = block
        valid = full > 0
        if valid.mean() < 0.2:
            print(f"{sid}: mostly no-data around the site in {pid}; skipped")
            continue
        lo, hi = np.percentile(full[valid], [0.5, 99.5])
        img8 = np.clip((full - lo) / max(hi - lo, 1) * 255, 0, 255).astype(np.uint8)
        img8[~valid] = 0
        tiles = []
        for i in range(GRID):
            for j in range(GRID):
                t = img8[i * TILE:(i + 1) * TILE, j * TILE:(j + 1) * TILE]
                name = f"{sid}_{pid}_r{i}c{j}.jpg"
                Image.fromarray(t).save(out / name, quality=90)
                cl, cs = r0 + i * TILE + TILE / 2, c0 + j * TILE + TILE / 2
                la, lo_e = pixel_to_latlon(lab, cl, cs)
                tiles.append({"file": str((out / name).resolve()), "row": i, "col": j, "center_lat": round(la, 5),
                              "center_lon_e": round(lo_e, 5), "contains_site_point": i == 1 and j == 1,
                              "valid_fraction": round(float(valid[i * TILE:(i + 1) * TILE, j * TILE:(j + 1) * TILE].mean()), 3)})
        manifest[sid] = {"product_id": pid, "page_url": f"https://www.uahirise.org/{pid.rsplit('_', 1)[0]}",
                         "jp2_url": jp2_url, "map_scale_m": lab["MAP_SCALE"], "tile_px": TILE,
                         "tile_ground_m": round(TILE * lab["MAP_SCALE"], 1),
                         "smallest_resolvable_m": round(3 * lab["MAP_SCALE"], 2), "tiles": tiles,
                         "credit": "NASA/JPL-Caltech/UArizona (public domain)"}
        print(f"{sid}: {pid} scale {lab['MAP_SCALE']} m/px, 9 tiles of {TILE * lab['MAP_SCALE']:.0f} m")
    (out / "tiles.json").write_text(json.dumps(manifest, indent=1))


if __name__ == "__main__":
    main()
