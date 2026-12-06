#!/usr/bin/env python3
"""Precompute the data behind Mars Soundscape (no model calls, no paid APIs).

Writes two small files that the browser sonification engine reads:

  data/soundscape/features.json  per-image visual features measured from the NASA image itself
  data/soundscape/weather.json   per-sol Mars Ls, temperature, pressure and a wind estimate

Why precompute? NASA's image host does not send CORS headers, so a web page may
display the picture but may not read its pixels. Measuring the pixels here, once,
keeps the site static and the browser engine deterministic.

Incremental: images and sols already in the files are skipped (use --force to redo).

Requires Pillow and numpy (dev-time only): pip install -r requirements-soundscape.txt
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "soundscape"
UA = "mars-diary-soundscape/1.0 (+https://github.com/davidadamshirley/mars-diary)"
MSL_WEATHER = "https://mars.nasa.gov/rss/api/?feed=weather&category=msl&feedtype=json"
MARS_YEAR_SOLS = 668.6


def http_get(url: str, timeout: int = 40) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


# ----------------------------------------------------------------- image features
def image_features(data: bytes) -> dict:
    import numpy as np
    from PIL import Image

    im = Image.open(io.BytesIO(data)).convert("RGB")
    im.thumbnail((320, 320))
    a = np.asarray(im, dtype=np.float32) / 255.0
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
    h, w = luma.shape
    valid = luma > 0.04                       # ignore black borders / round masks
    frac_valid = float(valid.mean()) or 1.0
    lv = luma[valid] if valid.any() else luma.ravel()
    brightness = float(lv.mean())
    contrast = float(min(1.0, lv.std() * 3.0))
    mx, mn = a.max(axis=2), a.min(axis=2)
    sat = float(np.where(mx > 0.02, (mx - mn) / np.maximum(mx, 1e-3), 0)[valid].mean()) if valid.any() else 0.0
    rm, bm = float(r[valid].mean()) if valid.any() else 0.0, float(b[valid].mean()) if valid.any() else 0.0
    warmth = float(max(-1.0, min(1.0, (rm - bm) / (rm + bm + 1e-6) * 2.2)))

    gy, gx = np.gradient(luma)
    mag = np.hypot(gx, gy)
    edge = float((mag[valid] > 0.06).mean()) if valid.any() else 0.0       # share of "edge" pixels
    texture = float(min(1.0, mag[valid].mean() * 10.0)) if valid.any() else 0.0

    # horizon: strongest step in the row-average brightness inside the middle of the frame
    rows = luma.mean(axis=1)
    k = max(3, h // 24)
    sm = np.convolve(rows, np.ones(k) / k, mode="same")
    d = np.abs(np.gradient(sm))
    lo, hi = int(h * 0.15), int(h * 0.85)
    horizon, strength, sky = None, 0.0, 0.0
    if hi > lo:
        y = int(np.argmax(d[lo:hi])) + lo
        strength = float(d[y] * h / 8.0)
        if strength > 0.35:
            horizon = round(y / h, 3)
            upper, lower = mag[:y].mean() if y > 2 else 1.0, mag[y:].mean()
            # sky = a smooth region above the step that is not much busier than the ground
            if upper < 0.7 * lower + 0.004:
                sky = round(y / h, 3)
    # eight-by-two light/dark profile across the width (drives the melody)
    prof = []
    bands = np.array_split(np.arange(w), 16)
    for cols in bands:
        seg = luma[:, cols]
        prof.append(float(seg[seg > 0.04].mean()) if (seg > 0.04).any() else 0.0)
    p = np.array(prof)
    span = p.max() - p.min()
    prof = [round(float((v - p.min()) / span), 3) if span > 1e-3 else 0.5 for v in p]

    return {
        "brightness": round(brightness, 3), "contrast": round(contrast, 3),
        "saturation": round(sat, 3), "warmth": round(warmth, 3),
        "edge": round(edge, 3), "texture": round(texture, 3),
        "horizon": horizon, "sky": sky, "profile": prof,
        "mono": bool(sat < 0.035), "round": bool(frac_valid < 0.9),
        "w": int(w), "h": int(h),
    }


# ----------------------------------------------------------------------- weather
def mars_ls(dt: datetime) -> float:
    """Areocentric solar longitude (deg) from a UTC datetime. Allison & McEwen (2000), as used by NASA Mars24."""
    jd_ut = dt.timestamp() / 86400.0 + 2440587.5
    jd_tt = jd_ut + (32.184 + 37) / 86400.0         # TT - UT ~ 69.2 s in 2026
    t = jd_tt - 2451545.0
    m = math.radians(19.3871 + 0.52402073 * t)
    afms = 270.3871 + 0.524038496 * t
    terms = [(0.0071, 2.2353, 49.409), (0.0057, 2.7543, 168.173), (0.0039, 1.1177, 191.837),
             (0.0037, 15.7866, 21.736), (0.0021, 2.1354, 15.704), (0.0020, 2.4694, 95.528),
             (0.0018, 32.8493, 49.095)]
    pbs = sum(A * math.cos(math.radians(0.985626 * t / tau + phi)) for A, tau, phi in terms)
    eoc = ((10.691 + 3.0e-7 * t) * math.sin(m) + 0.623 * math.sin(2 * m) + 0.050 * math.sin(3 * m)
           + 0.005 * math.sin(4 * m) + 0.0005 * math.sin(5 * m) + pbs)
    return (afms + eoc) % 360.0


def _num(v):
    try:
        x = float(v)
        return x if math.isfinite(x) else None
    except (TypeError, ValueError):
        return None


SITE_BASE_WIND = {"perseverance": 4.0, "curiosity": 4.5}     # m/s, rough annual-mean order of magnitude


def seeded01(key: str) -> float:
    return int(hashlib.sha256(key.encode()).hexdigest()[:8], 16) / 0xFFFFFFFF


def wind_estimate(rover: str, sol: int, ls: float, swing: float | None) -> tuple[float, str]:
    """A transparent *estimate*, not a measurement (public feeds carry no wind for these sols).

    base site wind  x  seasonal factor (windier in the dust season, Ls ~180-330)
                    x  (real daily temperature swing / 75 K)^0.5   [Curiosity only, from the REMS feed]
                    x  0.8..1.2 deterministic sol-to-sol variation
    """
    seasonal = 1.0 + 0.45 * math.cos(math.radians(ls - 250.0))
    thermal = 1.0 if swing is None else max(0.7, min(1.3, (swing / 75.0) ** 0.5))
    jitter = 0.8 + 0.4 * seeded01(f"{rover}-{sol}-wind")
    w = SITE_BASE_WIND[rover] * seasonal * thermal * jitter
    note = f"Modelled estimate: seasonal (Ls {ls:.0f}°)" + ("" if swing is None else f" and temperature-swing ({swing:.0f} K)") + " scaling; not a measurement."
    return round(max(0.5, min(14.0, w)), 1), note


def build_weather(sols: list[tuple[str, int, str]], existing: dict) -> dict:
    msl = {}
    try:
        feed = json.loads(http_get(MSL_WEATHER, 60))
        for row in feed.get("soles", []):
            s = _num(row.get("sol"))
            if s is not None:
                msl[int(s)] = row
        print(f"REMS feed: {len(msl)} sols (latest sol {max(msl) if msl else 'n/a'})")
    except Exception as e:  # network failure: fall back to the model only
        print("REMS feed unreachable, using the documented fallback:", e, file=sys.stderr)

    def climatology(sol: int):
        """Nearest REMS row with numeric temperatures at the same season in an earlier Mars year."""
        for k in (0, 1, 2, 3, 4, 5, 6, 7):
            base = round(sol - MARS_YEAR_SOLS * k)
            for off in (0, 1, -1, 2, -2, 3, -3):
                row = msl.get(base + off)
                if row and _num(row.get("min_temp")) is not None and _num(row.get("max_temp")) is not None:
                    return row, k
        return None, 0

    out = dict(existing)
    for rover, sol, date in sols:
        key = f"{rover}-{sol}"
        dt = datetime.fromisoformat(date + "T12:00:00+00:00") if date else datetime.now(timezone.utc)
        ls = mars_ls(dt)
        rec = {"rover": rover, "sol": sol, "earth_date": date, "ls": round(ls, 1)}
        swing = None
        row = msl.get(sol) if rover == "curiosity" else None
        measured_wind = _num(row.get("wind_speed")) if row else None
        if rover == "curiosity":
            src_row, yrs = (row, 0) if row and _num(row.get("min_temp")) is not None else climatology(sol)
            if src_row:
                mn, mxv = _num(src_row.get("min_temp")), _num(src_row.get("max_temp"))
                swing = mxv - mn
                rec.update({"min_temp": mn, "max_temp": mxv, "pressure": _num(src_row.get("pressure")),
                            "temp_source": "REMS (this sol)" if yrs == 0 else f"REMS climatology, sol {src_row['sol']} ({yrs} Mars year(s) earlier, same season)"})
        if measured_wind is not None:
            rec.update({"wind_mps": round(measured_wind, 1), "wind_source": "REMS (measured)", "wind_note": "Curiosity REMS public feed."})
        else:
            w, note = wind_estimate(rover, sol, ls, swing)
            rec.update({"wind_mps": w, "wind_source": "model", "wind_note": note})
        out[key] = rec
    return out


# --------------------------------------------------------------------------- main
def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--force", action="store_true", help="recompute everything")
    ap.add_argument("--only-described", action="store_true", help="skip images that have no description yet")
    ap.add_argument("--weather-only", action="store_true")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)

    imgs, sols = [], {}
    for f in sorted((ROOT / "data" / "sols").glob("*/*.json")):
        doc = json.loads(f.read_text())
        sols[(doc["rover"], int(doc["sol"]))] = doc.get("earth_date")
        for im in doc["images"]:
            if args.only_described and not im.get("description"):
                continue
            imgs.append(im)

    fpath, wpath = OUT / "features.json", OUT / "weather.json"
    old_f = json.loads(fpath.read_text()) if fpath.exists() and not args.force else {"images": {}}
    old_w = json.loads(wpath.read_text()) if wpath.exists() and not args.force else {"sols": {}}

    weather = build_weather([(r, s, d) for (r, s), d in sorted(sols.items())], old_w.get("sols", {}))
    wpath.write_text(json.dumps({
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sources": {
            "ls": "Computed from the Earth date (Allison & McEwen 2000 / NASA Mars24 algorithm).",
            "temperature": "Curiosity REMS public outreach feed (Centro de Astrobiologia / NASA), mars.nasa.gov/rss/api, same-sol or same-season climatology.",
            "wind": "Public feeds carry no wind speed for these sols (REMS wind is '--'; the Perseverance MEDA feed ends in 2024 and the PDS MEDA release stops at sol 1859). Wind is a labelled model estimate.",
        },
        "sols": weather}, indent=1, sort_keys=True) + "\n")
    print(f"weather: {len(weather)} sols -> {wpath.relative_to(ROOT)}")
    if args.weather_only:
        return 0

    feats = dict(old_f.get("images", {}))
    todo = [im for im in imgs if im["id"] not in feats]
    print(f"features: {len(feats)} cached, {len(todo)} to compute")
    for n, im in enumerate(todo, 1):
        url = im.get("image") or im.get("thumb")
        try:
            feats[im["id"]] = image_features(http_get(url))
            print(f"  [{n}/{len(todo)}] {im['id'][:60]}")
        except Exception as e:
            print(f"  skip {im['id']}: {e}", file=sys.stderr)
    fpath.write_text(json.dumps({
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "note": "Measured by scripts/soundscape_build.py from each NASA image (no model calls).",
        "images": feats}, separators=(",", ":"), sort_keys=True) + "\n")
    print(f"features -> {fpath.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
