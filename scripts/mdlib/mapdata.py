"""Rover positions for the Mars map.

Source: NASA/JPL MMGIS public rover waypoint + traverse GeoJSON feeds (mars.nasa.gov/mmgis-maps).
Each raw image carries the rover's `site` and `drive` counters; NASA's waypoint file lists the
position (lat/lon) of every `site_drive` (RMC). An image is placed at the waypoint with the same
site+drive ("exact"). If that waypoint is not published (yet), the nearest earlier waypoint of the
same site is used, then the latest waypoint at or before the image's sol ("approx").

No API keys. All files written here are static JSON served with the site.
"""
from __future__ import annotations

import math
from pathlib import Path

from .common import iter_sol_docs, read_json, save_sol, utcnow_iso, write_json
from .http import request_json
from .nasa import curiosity_page_url, perseverance_page_url

MMGIS = "https://mars.nasa.gov/mmgis-maps"
FEEDS = {
    "perseverance": {
        "waypoints": f"{MMGIS}/M20/Layers/json/M20_waypoints.json",
        "traverse": f"{MMGIS}/M20/Layers/json/M20_traverse.json",
    },
    "curiosity": {
        "waypoints": f"{MMGIS}/MSL/Layers/json/MSL_waypoints.json",
        "traverse": f"{MMGIS}/MSL/Layers/json/MSL_traverse.json",
    },
}
SOURCE_NOTE = "NASA/JPL-Caltech rover waypoints and traverse (MMGIS public feeds)"
TRAVERSE_TOLERANCE_DEG = 1.5e-5   # about 0.9 m on Mars; keeps files small
MIN_WAYPOINTS = 50                # sanity floor before a downloaded file may replace the stored one


def map_dir(root: Path) -> Path:
    return Path(root) / "data" / "map"


def waypoints_path(root: Path, rover: str) -> Path:
    return map_dir(root) / f"waypoints-{rover}.json"


def traverse_path(root: Path, rover: str) -> Path:
    return map_dir(root) / f"traverse-{rover}.json"


# ------------------------------------------------------------------ parsing NASA files

def rmc_key(site, drive) -> str | None:
    try:
        return f"{int(site)}_{int(drive)}"
    except (TypeError, ValueError):
        return None


def parse_waypoints(payload: dict) -> dict:
    """GeoJSON FeatureCollection -> {"site_drive": [lat, lon, sol]} (6 decimals)."""
    pts: dict[str, list] = {}
    for f in payload.get("features") or []:
        p = f.get("properties") or {}
        key = p.get("RMC") or rmc_key(p.get("site"), p.get("drive"))
        lat, lon, sol = p.get("lat"), p.get("lon"), p.get("sol")
        if key is None or lat is None or lon is None or sol is None:
            continue
        try:
            lat, lon, sol = float(lat), float(lon), int(sol)
        except (TypeError, ValueError):
            continue
        if not (-90 <= lat <= 90 and -360 <= lon <= 360) or lat == -9999 or lon == -9999:
            continue
        pts[str(key)] = [round(lat, 6), round(lon, 6), sol]
    return pts


def _dp(points: list, tol: float) -> list:
    """Iterative Douglas-Peucker on [lon, lat] pairs (planar degrees; fine at this scale)."""
    n = len(points)
    if n < 3:
        return points
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = points[a]
        bx, by = points[b]
        dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy)
        best, idx = -1.0, -1
        for i in range(a + 1, b):
            px, py = points[i]
            d = math.hypot(px - ax, py - ay) if norm == 0 else abs(dy * (px - ax) - dx * (py - ay)) / norm
            if d > best:
                best, idx = d, i
        if best > tol:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(points, keep) if k]


def parse_traverse(payload: dict, tol: float = TRAVERSE_TOLERANCE_DEG) -> list:
    """GeoJSON (LineString / MultiLineString features) -> list of simplified [[lon, lat], ...] lines.

    Consecutive segments that join end-to-start are merged into one line.
    """
    segs: list[list] = []
    for f in payload.get("features") or []:
        g = f.get("geometry") or {}
        if g.get("type") == "LineString":
            lines = [g.get("coordinates") or []]
        elif g.get("type") == "MultiLineString":
            lines = g.get("coordinates") or []
        else:
            continue
        for ln in lines:
            pts = [[c[0], c[1]] for c in ln if len(c) >= 2 and c[0] is not None and c[1] is not None]
            if len(pts) >= 2:
                segs.append(pts)
    merged: list[list] = []
    for s in segs:
        if merged and abs(merged[-1][-1][0] - s[0][0]) < 1e-6 and abs(merged[-1][-1][1] - s[0][1]) < 1e-6:
            merged[-1].extend(s[1:])
        else:
            merged.append(list(s))
    return [[[round(x, 5), round(y, 5)] for x, y in _dp(m, tol)] for m in merged]


# ------------------------------------------------------------------ refresh from NASA

def refresh_rover(root: Path, rover: str, *, getter=None, log=print, now: str | None = None) -> bool:
    """Download waypoints + traverse for one rover; replace stored files only if they validate."""
    getter = getter or (lambda u: request_json(u, timeout=120))
    urls = FEEDS[rover]
    now = now or utcnow_iso()
    pts = parse_waypoints(getter(urls["waypoints"]))
    old = read_json(waypoints_path(root, rover), {}) or {}
    if len(pts) < MIN_WAYPOINTS or len(pts) < len(old.get("points", {})) * 0.9:
        log(f"map: {rover}: waypoint download looks incomplete ({len(pts)}); keeping stored file")
        return False
    changed = pts != old.get("points")
    if changed:
        write_json(waypoints_path(root, rover), {
            "rover": rover, "source": SOURCE_NOTE, "updated": now,
            "last_sol": max(v[2] for v in pts.values()), "points": pts})
    lines = parse_traverse(getter(urls["traverse"]))
    if lines:
        old_t = read_json(traverse_path(root, rover), {}) or {}
        if lines != old_t.get("lines"):
            km = round(sum(_len_km(l) for l in lines), 1)
            write_json(traverse_path(root, rover), {"rover": rover, "source": SOURCE_NOTE,
                                                   "updated": now, "km": km, "lines": lines})
            changed = True
    log(f"map: {rover}: {len(pts)} waypoints, {sum(len(l) for l in lines)} traverse points"
        + ("" if changed else " (unchanged)"))
    return True


def _len_km(line: list) -> float:
    r = 3389.5
    tot = 0.0
    for (x1, y1), (x2, y2) in zip(line, line[1:]):
        a1, a2 = math.radians(y1), math.radians(y2)
        h = math.sin((a2 - a1) / 2) ** 2 + math.cos(a1) * math.cos(a2) * math.sin(math.radians(x2 - x1) / 2) ** 2
        tot += 2 * r * math.asin(min(1, math.sqrt(h)))
    return tot


def refresh_all(root: Path, *, getter=None, log=print) -> None:
    for rover in FEEDS:
        try:
            refresh_rover(root, rover, getter=getter, log=log)
        except Exception as e:  # network or format trouble must never block the daily merge
            log(f"map: {rover}: could not refresh NASA waypoints ({type(e).__name__}: {e}); using stored files")


# ------------------------------------------------------------------ locating images

def locate(points: dict, site, drive, sol) -> dict | None:
    """Return {"lat","lon","q","site","drive","wp_sol"} or None.  `points` is waypoints["points"]."""
    if not points:
        return None
    key = rmc_key(site, drive)
    if key and key in points:
        lat, lon, wsol = points[key]
        return {"lat": lat, "lon": lon, "q": "exact", "site": int(site), "drive": int(drive), "wp_sol": wsol}
    best = None
    if key:
        s, d = int(site), int(drive)
        for k, (lat, lon, wsol) in points.items():
            ks, _, kd = k.partition("_")
            if ks == str(s) and kd.lstrip("-").isdigit() and int(kd) <= d:
                if best is None or int(kd) > best[0]:
                    best = (int(kd), lat, lon, wsol)
        if best:
            return {"lat": best[1], "lon": best[2], "q": "approx", "site": s, "drive": d, "wp_sol": best[3]}
    if sol is not None:
        cand = [(v[2], v) for v in points.values() if v[2] <= int(sol)]
        if cand:
            v = max(cand, key=lambda t: t[0])[1]
            out = {"lat": v[0], "lon": v[1], "q": "approx", "wp_sol": v[2]}
            if key:
                out.update(site=int(site), drive=int(drive))
            return out
    return None


def site_drive_of(rover: str, item: dict):
    """(site, drive) from a raw NASA feed item (either feed shape)."""
    return item.get("site"), item.get("drive")


def lookup_site_drive(rover: str, sol: int, wanted: set, *, getter=None, max_pages: int = 8, log=print) -> dict:
    """Find site/drive for raw image ids on one sol: {imageid: (site, drive)}. Network, best effort."""
    getter = getter or (lambda u: request_json(u, timeout=60))
    found: dict = {}
    if rover == "perseverance":
        for imageid in sorted(wanted):
            url = (perseverance_page_url(0, 1).split("?")[0]
                   + f"?feed=raw_images&category=mars2020&feedtype=json&id={imageid}")
            try:
                payload = getter(url)
            except Exception as e:
                log(f"map: lookup {imageid} failed ({type(e).__name__})")
                continue
            for it in payload.get("image") or payload.get("images") or []:
                if it.get("imageid") == imageid:
                    found[imageid] = site_drive_of(rover, it)
        return found
    for page in range(max_pages):
        try:
            payload = getter(curiosity_page_url(page, 100, sol))
        except Exception as e:
            log(f"map: lookup sol {sol} page {page} failed ({type(e).__name__})")
            break
        for it in payload.get("items") or []:
            if it.get("imageid") in wanted:
                found[it["imageid"]] = site_drive_of(rover, it)
        if wanted <= set(found) or not payload.get("more"):
            break
    return found


def load_points(root: Path, rover: str) -> dict:
    return (read_json(waypoints_path(root, rover), {}) or {}).get("points", {})


def fill_locations(root: Path, *, getter=None, log=print, lookup=True) -> int:
    """Add `site`, `drive` and `loc` to images that lack them. Returns images newly located.

    Only described images trigger network lookups of site/drive (undescribed ones are not on the map).
    """
    root = Path(root)
    n = 0
    for rover in FEEDS:
        points = load_points(root, rover)
        if not points:
            continue
        for doc in iter_sol_docs(root, rover):
            todo = [im for im in doc["images"] if "loc" not in im]
            if not todo:
                continue
            missing = {im["imageid"] for im in todo if im.get("description") and "site" not in im}
            found = lookup_site_drive(rover, doc["sol"], missing, getter=getter, log=log) if (lookup and missing) else {}
            dirty = False
            for im in todo:
                if "site" not in im and im["imageid"] in found:
                    site, drive = found[im["imageid"]]
                    if site is not None:
                        im["site"] = int(site)
                    if drive is not None and str(drive).lstrip("-").isdigit():
                        im["drive"] = int(drive)
                    dirty = True
                if "site" not in im and not im.get("description"):
                    continue
                loc = locate(points, im.get("site"), im.get("drive"), im["sol"])
                if loc:
                    im["loc"] = {"lat": loc["lat"], "lon": loc["lon"], "q": loc["q"]}
                    n += 1
                    dirty = True
            if dirty:
                save_sol(root, doc)
    return n


# ------------------------------------------------------------------ site data (map.json)

def build_map(root: Path, *, now: str | None = None) -> dict:
    """Write data/index/map.json: described + located images and each rover's latest position."""
    root = Path(root)
    now = now or utcnow_iso()
    images, rovers = [], {}
    for rover in FEEDS:
        wp = read_json(waypoints_path(root, rover), {}) or {}
        tr = read_json(traverse_path(root, rover), {}) or {}
        latest = None  # newest image with an exact position
        n_total = n_grok = 0
        for doc in iter_sol_docs(root, rover):
            for im in doc["images"]:
                loc = im.get("loc")
                if not loc:
                    continue
                if loc["q"] == "exact" and (latest is None or (im["sol"], im.get("date_taken") or "") >= latest[0]):
                    latest = ((im["sol"], im.get("date_taken") or ""), im, loc)
                d = im.get("description")
                if not d:
                    continue
                n_total += 1
                n_grok += d.get("source") == "ai"
                images.append({
                    "id": im["id"], "rover": rover, "sol": im["sol"], "camera": im["camera"],
                    "lat": loc["lat"], "lon": loc["lon"], "q": loc["q"],
                    "thumb": im["thumb"], "text": d["text"], "provider": d["provider"],
                    "date": im.get("earth_date"), **({"site": im["site"]} if "site" in im else {}),
                    **({"drive": im["drive"]} if "drive" in im else {})})
        cur = None
        if latest:
            _, im, loc = latest
            cur = {"lat": loc["lat"], "lon": loc["lon"], "sol": im["sol"], "site": im.get("site"), "drive": im.get("drive")}
        elif wp.get("points"):
            k, v = max(wp["points"].items(), key=lambda kv: kv[1][2])
            cur = {"lat": v[0], "lon": v[1], "sol": v[2]}
        rovers[rover] = {"waypoints": len(wp.get("points", {})), "last_waypoint_sol": wp.get("last_sol"),
                         "traverse_km": tr.get("km"), "current": cur, "plotted": n_total, "plotted_grok": n_grok}
    images.sort(key=lambda i: (i["rover"], i["sol"], i["id"]))
    out = {"generated_at": now, "source": SOURCE_NOTE, "plotted": len(images), "rovers": rovers, "images": images}
    path = Path(root) / "data" / "index" / "map.json"
    prev = read_json(path)
    if prev and {**prev, "generated_at": None} == {**out, "generated_at": None}:
        out["generated_at"] = prev["generated_at"]  # unchanged data => no timestamp churn in git
    write_json(path, out)
    return out
