#!/usr/bin/env python3
"""Fetch new image metadata, then write pending/YYYY-MM-DD.json for the Grok Bot routine to describe.

Selection: undescribed images only, newest sols first, round-robin across rover/camera groups for
variety, skipping ids already in an unmerged pending file. Idempotent per day: if today's pending
file exists and has no results yet, it is left untouched and its path is printed.
"""
from __future__ import annotations

import argparse
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from mdlib.cameras import camera_long_name  # noqa: E402
from mdlib.common import (ROOT, iter_sol_docs, load_config, read_json, resolve_dir,  # noqa: E402
                          utcnow_iso, write_json)

SCHEMA = 1


def pending_ids(pending_dir: Path) -> set[str]:
    ids: set[str] = set()
    for f in pending_dir.glob("*.json"):
        doc = read_json(f, {}) or {}
        ids.update(i.get("id") for i in doc.get("items", []))
    return ids


def select_images(root: Path, n: int, skip: set[str]) -> list[tuple[dict, dict]]:
    """Newest sols first; round-robin across (rover, camera) groups so one camera cannot dominate."""
    groups: dict[tuple, list] = {}
    for doc in sorted(iter_sol_docs(root), key=lambda d: (-d["sol"], d["rover"])):
        for im in doc["images"]:
            if im.get("description") or im["id"] in skip:
                continue
            groups.setdefault((doc["rover"], im["camera"]), []).append((doc, im))
    # order groups by their newest sol, then name, for determinism
    order = sorted(groups, key=lambda k: (-groups[k][0][0]["sol"], k))
    out, depth = [], 0
    while len(out) < n and any(len(groups[k]) > depth for k in order):
        for k in order:
            if len(groups[k]) > depth and len(out) < n:
                out.append(groups[k][depth])
        depth += 1
    return out


def select_score_backfill(root: Path, n: int, skip: set[str]) -> list[tuple[dict, dict]]:
    """Images Grok already described but has not yet scored for oddity (newest first). Real scores only."""
    out = []
    for doc in sorted(iter_sol_docs(root), key=lambda d: (-d["sol"], d["rover"])):
        for im in doc["images"]:
            d = im.get("description") or {}
            if d.get("source") == "ai" and d.get("oddity_score") is None and im["id"] not in skip:
                out.append((doc, im))
    return out[:n]


def make_item(doc: dict, im: dict) -> dict:
    return {"id": im["id"], "rover": doc["rover"], "sol": doc["sol"],
            "earth_date": im.get("earth_date") or doc.get("earth_date"),
            "camera": im["camera"], "camera_name": camera_long_name(im["camera"]),
            "image_url": im.get("image_large") or im["image"],
            "nasa_caption": im.get("caption") or im.get("title") or "",
            "page_url": im.get("nasa_url") or ""}


def prepare(root: Path, cfg: dict, *, today: str | None = None, fetch=None, log=print) -> Path | None:
    root = Path(root)
    today = today or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    pdir = resolve_dir(root, cfg, "pending_dir", "pending")
    rdir = resolve_dir(root, cfg, "results_dir", "results")
    pdir.mkdir(parents=True, exist_ok=True)
    path = pdir / f"{today}.json"
    if path.exists() and not (rdir / f"{today}.json").exists():
        log(f"pending file for {today} already exists with no results yet; leaving it as is")
        return path
    if fetch:
        fetch()
    n = int(cfg["grokbot"]["batch_size"])
    skip = pending_ids(pdir)
    chosen = select_images(root, n, skip)
    backfill = select_score_backfill(root, int(cfg["grokbot"].get("oddity_backfill_per_batch", 20)), skip)
    if not chosen and not backfill:
        log("no undescribed images to put in a batch")
        return None
    items = [make_item(d, i) for d, i in chosen]
    # Extra score-only items: Grok scores images it described before oddity scoring existed (no new description).
    items += [{**make_item(d, i), "score_only": True, "description": i["description"]["text"]} for d, i in backfill]
    write_json(path, {"schema": SCHEMA, "date": today, "created_at": utcnow_iso(),
                      "results_path": str(rdir / f"{today}.json"), "items": items}, pretty=True)
    log(f"wrote {len(items)} items ({len(backfill)} score-only)")
    return path


def run_fetch(root: Path, cfg: dict) -> None:
    import fetch as fetch_mod
    from mdlib import nasa
    fc = cfg["fetch"]
    client = nasa.NasaClient(delay=fc["request_delay_s"], timeout=fc["timeout_s"])
    fetch_mod.run(root, client, cfg, fetch_mod.ROVER_LIST)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", default=str(ROOT))
    ap.add_argument("--date", help="YYYY-MM-DD (default: today UTC)")
    ap.add_argument("--no-fetch", action="store_true", help="skip the NASA fetch step")
    a = ap.parse_args(argv)
    root = Path(a.root)
    cfg = load_config(root / "config.yml")
    fetch = None
    if not a.no_fetch:
        def fetch():
            try:
                run_fetch(root, cfg)
            except Exception as e:  # noqa: BLE001  (continue with what we already have)
                print(f"fetch failed ({type(e).__name__}: {e}); continuing with existing data", file=sys.stderr)
    path = prepare(root, cfg, today=a.date, fetch=fetch)
    if path:
        print(path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
