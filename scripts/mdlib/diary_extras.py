"""Facts for the daily diary pages that do not come from the rover image archive.

Everything here is free, public NASA data, fetched on the box when the daily merge rebuilds the site and cached in
`data/diary/extras.json`, so building the pages never needs the network:

* distance driven per sol: NASA/JPL MMGIS rover waypoint files (`dist_m` per drive waypoint)
* Curiosity weather: the REMS outreach JSON (`terrestrial_date`, `max_temp`, `min_temp`, `pressure`)
* NASA team-blog posts whose titles name a range of sols ("Sols 5091-5096: ..."), via NASA Science's public WordPress API

A failed download never blocks the merge: the stored file is kept. Nothing is ever estimated.
"""
from __future__ import annotations

import html
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from .common import read_json, utcnow_iso, write_json
from .http import request_json

EXTRAS_REL = "data/diary/extras.json"
MMGIS = "https://mars.nasa.gov/mmgis-maps"
WAYPOINTS = {"curiosity": f"{MMGIS}/MSL/Layers/json/MSL_waypoints.json",
             "perseverance": f"{MMGIS}/M20/Layers/json/M20_waypoints.json"}
REMS_URL = "https://mars.nasa.gov/rss/api/?feed=weather&category=msl&feedtype=json"
BLOG_API = ("https://science.nasa.gov/wp-json/wp/v2/posts?search=Sols&per_page=100&orderby=date&order=desc"
            "&_fields=link,title,date&page={page}")
BLOG_PAGES = 2
KEEP_SOLS = 200          # per-sol distance rows kept in the cache (sols before the newest waypoint)
KEEP_WEATHER_SOLS = 90   # REMS rows kept (sols before the newest published one)
SENTINEL_LIMIT = 50000   # dist_m above this is not a drive (NASA uses -9999 for "no value")
LANDING = {"curiosity": date(2012, 8, 6), "perseverance": date(2021, 2, 18)}
SOL_DAYS = 1.0274912510
TITLE_RANGE = re.compile(r"\bSols?\s+(\d{3,5})\s*(?:[-\u2010-\u2015]|to)\s*(\d{3,5})\b", re.I)


def extras_path(root: Path) -> Path:
    return Path(root) / EXTRAS_REL


def load(root: Path) -> dict:
    return read_json(extras_path(root), {}) or {}


# ------------------------------------------------------------------ parsing

def parse_traverse(payload: dict) -> dict | None:
    """MMGIS waypoint GeoJSON -> {last_sol, total_km, per_sol: {sol: {dist_m, drives}}}."""
    per: dict[int, list] = {}
    last = None
    for f in payload.get("features") or []:
        p = f.get("properties") or {}
        sol = p.get("sol")
        if not isinstance(sol, (int, float)) or isinstance(sol, bool):
            continue
        sol = int(sol)
        dm = p.get("dist_m")
        row = per.setdefault(sol, [0.0, 0])
        if isinstance(dm, (int, float)) and not isinstance(dm, bool) and 0 < dm < SENTINEL_LIMIT:
            row[0] += float(dm)
            row[1] += 1
        tk = p.get("dist_km")
        if isinstance(tk, (int, float)) and 0 < tk < SENTINEL_LIMIT:
            if last is None or (sol, tk) > (last[0], last[1]):
                last = (sol, float(tk))
    if not per:
        return None
    last_sol = max(per)
    keep = {str(s): {"dist_m": round(v[0], 2), "drives": v[1]} for s, v in sorted(per.items()) if s >= last_sol - KEEP_SOLS}
    return {"last_sol": last_sol, "total_km": last[1] if last else None, "per_sol": keep}


def _num(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if x == x and str(v).strip() != "--" else None


def parse_rems(payload: dict) -> dict | None:
    """REMS outreach JSON -> {latest_sol, latest_date, sols: {sol: {date, max, min, pressure}}}."""
    rows = []
    for s in payload.get("soles") or []:
        sol = _num(s.get("sol"))
        if sol is not None and s.get("terrestrial_date"):
            rows.append((int(sol), s))
    if not rows:
        return None
    rows.sort(key=lambda t: t[0])
    latest_sol, latest = rows[-1]
    sols = {}
    for sol, s in rows:
        if sol < latest_sol - KEEP_WEATHER_SOLS:
            continue
        sols[str(sol)] = {"date": s["terrestrial_date"], "max": _num(s.get("max_temp")), "min": _num(s.get("min_temp")),
                          "pressure": _num(s.get("pressure"))}
    return {"latest_sol": latest_sol, "latest_date": latest["terrestrial_date"], "sols": sols}


def _day(s: str) -> date | None:
    try:
        return datetime.strptime(s[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def rover_for_sols(sol_min: int, sol_max: int, posted: date) -> str | None:
    """Which rover's sols are these? A Curiosity team blog is posted around the first sol of the week it plans, or
    within weeks after the sols it covers, so the post date must sit between two days before the start of the range
    and about 90 days after its end for exactly one rover."""
    hits = []
    for rover, landing in LANDING.items():
        start = landing + timedelta(days=sol_min * SOL_DAYS)
        end = landing + timedelta(days=sol_max * SOL_DAYS)
        if (posted - start).days >= -2 and (posted - end).days <= 90:
            hits.append(rover)
    return hits[0] if len(hits) == 1 else None


def parse_blogs(posts: list) -> list[dict]:
    out = []
    for p in posts or []:
        title = html.unescape(((p.get("title") or {}).get("rendered")) or "").strip()
        url, posted = p.get("link"), _day(p.get("date") or "")
        m = TITLE_RANGE.search(title)
        if not (m and url and posted and url.startswith("https://science.nasa.gov/")):
            continue
        a, b = int(m.group(1)), int(m.group(2))
        if a > b or b - a > 40:
            continue
        rover = rover_for_sols(a, b, posted)
        if rover:
            out.append({"rover": rover, "title": title, "url": url, "date": posted.isoformat(), "sol_min": a, "sol_max": b})
    return out


def blogs_for(extras: dict, rover: str, sol: int) -> list[dict]:
    return [b for b in (extras.get("blogs") or []) if b["rover"] == rover and b["sol_min"] <= sol <= b["sol_max"]]


# ------------------------------------------------------------------ refresh

def _merge_blogs(old: list, new: list) -> list:
    by = {b["url"]: b for b in old or []}
    by.update({b["url"]: b for b in new})
    return sorted(by.values(), key=lambda b: (b["date"], b["url"]), reverse=True)


def refresh(root: Path, *, getter=None, log=print, now: str | None = None) -> bool:
    """Download what we can, merge into the stored cache, write only if something changed. Returns True if written."""
    getter = getter or (lambda u: request_json(u, timeout=120, retries=2))
    old = load(root)
    new = {k: v for k, v in old.items() if k not in ("fetched_at",)}
    traverse = dict(new.get("traverse") or {})
    for rover, url in WAYPOINTS.items():
        try:
            t = parse_traverse(getter(url))
            if t:
                prev = (traverse.get(rover) or {}).get("per_sol") or {}
                t["per_sol"] = {**prev, **t["per_sol"]}
                t["source"] = url
                traverse[rover] = t
        except Exception as e:  # never block the daily merge
            log(f"diary: {rover} waypoints not refreshed ({type(e).__name__}: {e}); keeping stored data")
    new["traverse"] = traverse
    try:
        r = parse_rems(getter(REMS_URL))
        if r:
            prev = (new.get("weather") or {}).get("curiosity", {}).get("sols") or {}
            r["sols"] = {**prev, **r["sols"]}
            r["source"] = REMS_URL
            new["weather"] = {"curiosity": r}
    except Exception as e:
        log(f"diary: REMS feed not refreshed ({type(e).__name__}: {e}); keeping stored data")
    try:
        posts = []
        for page in range(1, BLOG_PAGES + 1):
            posts += getter(BLOG_API.format(page=page))
        new["blogs"] = _merge_blogs(new.get("blogs"), parse_blogs(posts))
    except Exception as e:
        log(f"diary: NASA blog index not refreshed ({type(e).__name__}: {e}); keeping stored data")
    if new == {k: v for k, v in old.items() if k != "fetched_at"} and old:
        return False
    new["fetched_at"] = now or utcnow_iso()
    write_json(extras_path(root), new, pretty=True)
    return True
