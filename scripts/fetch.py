#!/usr/bin/env python3
"""Fetch NEW raw images for Perseverance and Curiosity into data/sols/<rover>/<sol>.json.

Incremental: data/state.json remembers the newest sol seen per rover. Thumbnails are
skipped, images are de-duplicated by id, and a configurable sample (per camera per sol,
per rover per run) is kept to control how many images later need a description.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from mdlib import nasa  # noqa: E402
from mdlib.common import (ROOT, load_config, load_sol, read_json, save_sol,  # noqa: E402
                          utcnow_iso, write_json)

ROVER_LIST = ["perseverance", "curiosity"]


def load_state(root: Path) -> dict:
    st = read_json(Path(root) / "data" / "state.json", {}) or {}
    for r in ROVER_LIST:
        st.setdefault(r, {"last_sol": None})
    return st


def save_state(root: Path, state: dict) -> None:
    state["updated"] = utcnow_iso()
    write_json(Path(root) / "data" / "state.json", state, pretty=True)


# ---------------------------------------------------------------- collection

def collect_perseverance(client, sol_min: int | None, sol_max: int | None, *, per_page: int,
                         max_pages: int, start_page: int = 0):
    """Page through the sol-desc feed collecting records with sol_min <= sol <= sol_max.

    The feed ignores sol filters, so we walk pages (newest first) and stop once a page's
    lowest sol is below sol_min. Returns (records, newest_sol_seen).
    """
    records, newest, page = [], None, start_page
    while page < start_page + max_pages:
        payload = client.perseverance_page(page, per_page)
        sols = nasa.page_sols("perseverance", payload)
        if not sols:
            break
        if newest is None:
            newest = max(sols)
        for rec in nasa.parse_page("perseverance", payload):
            if (sol_min is None or rec["sol"] >= sol_min) and (sol_max is None or rec["sol"] <= sol_max):
                records.append(rec)
        if sol_min is not None and min(sols) < sol_min:
            break
        page += 1
    return records, newest


def find_perseverance_start_page(client, sol_max: int, per_page: int, total_hint: int | None = None) -> int:
    """Binary search the first page whose lowest sol <= sol_max (feed is sol-descending)."""
    first = client.perseverance_page(0, per_page)
    total = int(first.get("total_results") or 0)
    sols0 = nasa.page_sols("perseverance", first)
    if not sols0 or min(sols0) <= sol_max:
        return 0
    lo, hi = 0, max(0, (total - 1) // per_page)
    while lo < hi:
        mid = (lo + hi) // 2
        sols = nasa.page_sols("perseverance", client.perseverance_page(mid, per_page))
        if sols and min(sols) <= sol_max:
            hi = mid
        else:
            lo = mid + 1
    return lo


def collect_curiosity_sol(client, sol: int, *, per_page: int, max_pages: int):
    records = []
    for page in range(max_pages):
        payload = client.curiosity_page(page, per_page, sol)
        n = nasa.raw_count("curiosity", payload)
        records.extend(r for r in nasa.parse_page("curiosity", payload) if r["sol"] == sol)
        if n < per_page or not payload.get("more"):
            break
    return records


def curiosity_latest_sol(client, per_page: int = 100) -> int | None:
    sols = nasa.page_sols("curiosity", client.curiosity_page(0, per_page))
    return max(sols) if sols else None


# ----------------------------------------------------------------- selection

def _spread(items: list, n: int) -> list:
    """Pick n evenly spaced items (deterministic)."""
    if n >= len(items):
        return list(items)
    if n <= 0:
        return []
    step = len(items) / n
    return [items[int(i * step)] for i in range(n)]


def select_new(records: list[dict], existing_ids: set[str], *, max_total: int, max_per_camera_per_sol: int) -> list[dict]:
    """De-duplicate, cap per (sol, camera), then cap in total with round-robin across groups."""
    seen, fresh = set(), []
    for r in records:
        if r["id"] in existing_ids or r["id"] in seen:
            continue
        seen.add(r["id"])
        fresh.append(r)
    groups: dict[tuple, list[dict]] = {}
    for r in fresh:
        groups.setdefault((r["sol"], r["camera"]), []).append(r)
    capped = {}
    for key, items in groups.items():
        items.sort(key=lambda r: (r.get("date_taken") or "", r["imageid"]))
        capped[key] = _spread(items, max_per_camera_per_sol)
    order = sorted(capped, key=lambda k: (-k[0], k[1]))
    out: list[dict] = []
    depth = 0
    while len(out) < max_total and any(len(capped[k]) > depth for k in order):
        for k in order:
            if len(capped[k]) > depth and len(out) < max_total:
                out.append(capped[k][depth])
        depth += 1
    return out


# ------------------------------------------------------------------- storage

def store_records(root: Path, records: list[dict]) -> int:
    """Merge records into per-sol files. Returns number of images added."""
    by_sol: dict[tuple, list[dict]] = {}
    for r in records:
        by_sol.setdefault((r["rover"], r["sol"]), []).append(r)
    added = 0
    for (rover, sol), recs in by_sol.items():
        doc = load_sol(root, rover, sol)
        have = {i["id"] for i in doc["images"]}
        for r in recs:
            if r["id"] not in have:
                doc["images"].append(r)
                added += 1
        doc["images"].sort(key=lambda i: (i.get("date_taken") or "", i["imageid"]))
        dates = [i["earth_date"] for i in doc["images"] if i.get("earth_date")]
        if dates:
            doc["earth_date"] = max(set(dates), key=dates.count)
        save_sol(root, doc)
    return added


def existing_ids_for(root: Path, rover: str, sols: set[int]) -> set[str]:
    ids: set[str] = set()
    for sol in sols:
        ids.update(i["id"] for i in load_sol(root, rover, sol)["images"])
    return ids


def run(root: Path, client, cfg: dict, rovers: list[str], log=print) -> dict:
    fc = cfg["fetch"]
    state = load_state(root)
    summary = {}
    for rover in rovers:
        last = state[rover].get("last_sol")
        floor = None if last is None else max(0, int(last) - int(fc["overlap_sols"]))
        if rover == "perseverance":
            records, newest = collect_perseverance(client, floor if floor is not None else None, None,
                                                   per_page=fc["per_page"], max_pages=fc["max_pages_per_rover"])
            if floor is None and newest is not None:  # first run: only the newest sol
                records = [r for r in records if r["sol"] == newest]
        else:
            newest = curiosity_latest_sol(client, fc["per_page"])
            records = []
            if newest is not None:
                start = newest if floor is None else floor
                for sol in range(start, newest + 1):
                    records.extend(collect_curiosity_sol(client, sol, per_page=fc["per_page"],
                                                          max_pages=fc["max_pages_per_rover"]))
        sols = {r["sol"] for r in records}
        chosen = select_new(records, existing_ids_for(root, rover, sols),
                            max_total=fc["max_per_rover_per_run"],
                            max_per_camera_per_sol=fc["max_per_camera_per_sol"])
        added = store_records(root, chosen)
        if newest is not None:
            state[rover]["last_sol"] = max(newest, int(last) if last is not None else newest)
        summary[rover] = {"seen": len(records), "added": added, "newest_sol": newest}
        log(f"{rover}: saw {len(records)} candidate images, added {added} (newest sol {newest})")
    save_state(root, state)
    return summary


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--rover", choices=ROVER_LIST + ["all"], default="all")
    ap.add_argument("--root", default=str(ROOT))
    ap.add_argument("--max-per-rover", type=int, help="override fetch.max_per_rover_per_run")
    args = ap.parse_args(argv)
    cfg = load_config(Path(args.root) / "config.yml")
    if args.max_per_rover:
        cfg["fetch"]["max_per_rover_per_run"] = args.max_per_rover
    client = nasa.NasaClient(delay=cfg["fetch"]["request_delay_s"], timeout=cfg["fetch"]["timeout_s"])
    rovers = ROVER_LIST if args.rover == "all" else [args.rover]
    run(Path(args.root), client, cfg, rovers)


if __name__ == "__main__":
    main()
