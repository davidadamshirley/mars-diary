#!/usr/bin/env python3
"""Grok Bot batch for the Starship Landing Site Scout (no paid API, no API key).

  prepare: data/plan/landing/sites.json + HiRISE tiles.json -> pending/landing-scout/YYYY-MM-DD.json
  merge:   results/landing-scout/YYYY-MM-DD.json            -> data/plan/landing/grok_notes.json

The Grok Bot routine (owner's subscription) reads the pending file, writes plain-English assessments from the
computed factors and boulder counts from the tiles, and writes the results file. Spec: docs/landing-scout.md.
"""
from __future__ import annotations
import argparse, datetime as dt, json, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data/plan/landing"
PENDING = ROOT / "pending/landing-scout"
RESULTS = ROOT / "results/landing-scout"
MAX_WORDS = 110
CONF = {"low", "medium", "high"}

INSTRUCTIONS = (
    "For each item: (1) write `assessment`, 60-110 plain-English words for the public, using ONLY the numbers in "
    "`factors`, `scores`, `flags` and `published_notes`; say what makes the site good or risky for a Starship-class "
    "lander, and do not invent any value. (2) If `tiles` is not empty, look at every tile image and count boulders "
    "you can see that are at least ~1 m and at least ~2 m across (use `tile_ground_m` / 1024 px for scale; objects "
    "smaller than `smallest_resolvable_m` cannot be judged). Report null instead of guessing when a tile is unclear, "
    "and give confidence low/medium/high. Note other hazards you see (craters, ridges, steep scarps, polygons, dunes). "
    "Write the results file to `results_path` in the schema given in `results_schema`."
)


def prepare(day: str) -> Path:
    sites = json.loads((DATA / "sites.json").read_text())
    tiles_path = PENDING / "tiles" / "tiles.json"
    tiles = json.loads(tiles_path.read_text()) if tiles_path.exists() else {}
    PENDING.mkdir(parents=True, exist_ok=True)
    out = PENDING / f"{day}.json"
    if out.exists():
        print(f"{out} already exists; leaving it")
        return out
    items = []
    for s in sites:
        if s["group"] == "reference":
            continue
        t = tiles.get(s["id"])
        items.append({
            "id": s["id"], "name": s["name"], "region": s["region"], "lat": s["lat"], "lon_e": s["lon_e"],
            "group": s["group"], "factors": s["factors"], "scores": s["scores"], "flags": s["flags"],
            "published_notes": s["published_notes"],
            "hirise": None if not t else {k: t[k] for k in ("product_id", "page_url", "map_scale_m", "tile_ground_m", "smallest_resolvable_m", "credit")},
            "tiles": [] if not t else [{"file": x["file"], "row": x["row"], "col": x["col"], "contains_site_point": x["contains_site_point"],
                                        "center_lat": x["center_lat"], "center_lon_e": x["center_lon_e"]} for x in t["tiles"]],
        })
    RESULTS.mkdir(parents=True, exist_ok=True)
    doc = {"schema": 1, "kind": "landing-scout", "date": day,
           "created_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "results_path": str((RESULTS / f"{day}.json").resolve()), "instructions": INSTRUCTIONS,
           "results_schema": {"schema": 1, "date": day, "items": [{
               "id": "AP-1", "assessment": "60-110 words", "boulders": {
                   "tiles": [{"file": "<tile path>", "count_ge_1m": "int or null", "count_ge_2m": "int or null",
                              "other_hazards": "short text", "confidence": "low|medium|high"}],
                   "summary": "1-2 sentences, or null when no tiles"}}]},
           "items": items}
    out.write_text(json.dumps(doc, indent=1))
    print(f"wrote {out} ({len(items)} sites, {sum(len(i['tiles']) for i in items)} tiles)")
    return out


def validate(item: dict, known: set[str]) -> list[str]:
    errs = []
    if item.get("id") not in known:
        errs.append(f"unknown id {item.get('id')}")
    a = item.get("assessment")
    if not isinstance(a, str) or not a.strip():
        errs.append("missing assessment")
    elif len(a.split()) > MAX_WORDS + 30:
        errs.append("assessment too long")
    b = item.get("boulders")
    if b is not None:
        for t in b.get("tiles", []):
            for k in ("count_ge_1m", "count_ge_2m"):
                v = t.get(k)
                if v is not None and (not isinstance(v, int) or v < 0):
                    errs.append(f"bad {k}")
            if t.get("confidence") not in CONF:
                errs.append("bad confidence")
    return errs


def merge(day: str | None) -> int:
    files = sorted(RESULTS.glob("*.json")) if day is None else [RESULTS / f"{day}.json"]
    files = [f for f in files if f.exists()]
    if not files:
        print("no landing-scout results yet (Grok Bot routine has not run)")
        return 0
    known = {s["id"] for s in json.loads((DATA / "sites.json").read_text())}
    notes_path = DATA / "grok_notes.json"
    notes = json.loads(notes_path.read_text()) if notes_path.exists() else {}
    n = 0
    for f in files:
        doc = json.loads(f.read_text())
        for item in doc.get("items", []):
            errs = validate(item, known)
            if errs:
                print(f"{f.name} {item.get('id')}: skipped ({'; '.join(errs)})")
                continue
            notes[item["id"]] = {"assessment": item["assessment"].strip(), "boulders": item.get("boulders"),
                                 "generated": doc.get("date", f.stem), "by": "Grok (Grok Bot routine batch)"}
            n += 1
    notes_path.write_text(json.dumps(notes, indent=1, ensure_ascii=False))
    print(f"merged {n} site notes into {notes_path}")
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["prepare", "merge"])
    ap.add_argument("--date", default=None)
    a = ap.parse_args(argv)
    if a.cmd == "prepare":
        prepare(a.date or dt.date.today().isoformat())
        return 0
    return merge(a.date)


if __name__ == "__main__":
    sys.exit(main())
