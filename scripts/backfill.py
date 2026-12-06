#!/usr/bin/env python3
"""Backfill a sol range for one rover (rate limited, resumable).

  python3 scripts/backfill.py --rover perseverance --from-sol 1000 --to-sol 1010 [--max-per-sol 20]

Existing images are never duplicated. Sols already completed are recorded in
data/backfill.json and skipped on re-run (use --force to redo). Only metadata is
fetched; new images then go through prepare_batch.py -> Grok Bot routine -> merge_results.py.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import fetch  # noqa: E402
from mdlib import nasa  # noqa: E402
from mdlib.common import ROOT, load_config, read_json, write_json  # noqa: E402


def run(root: Path, client, cfg: dict, rover: str, sol_from: int, sol_to: int, *,
        max_per_sol: int, force: bool = False, log=print) -> dict:
    fc = cfg["fetch"]
    bf_path = Path(root) / "data" / "backfill.json"
    bf = read_json(bf_path, {}) or {}
    done = set(bf.get(rover, []))
    wanted = [s for s in range(sol_from, sol_to + 1) if force or s not in done]
    if not wanted:
        log("nothing to do (all sols already backfilled)")
        return {"added": 0}
    total = 0
    if rover == "curiosity":
        for sol in wanted:
            recs = fetch.collect_curiosity_sol(client, sol, per_page=fc["per_page"], max_pages=fc["max_pages_per_rover"])
            chosen = fetch.select_new(recs, fetch.existing_ids_for(root, rover, {sol}), max_total=max_per_sol,
                                      max_per_camera_per_sol=fc["max_per_camera_per_sol"])
            n = fetch.store_records(root, chosen)
            total += n
            done.add(sol)
            bf[rover] = sorted(done)
            write_json(bf_path, bf, pretty=True)  # resume point after every sol
            log(f"curiosity sol {sol}: {len(recs)} candidates, added {n}")
    else:
        lo, hi = min(wanted), max(wanted)
        start = fetch.find_perseverance_start_page(client, hi, fc["per_page"])
        recs, _ = fetch.collect_perseverance(client, lo, hi, per_page=fc["per_page"],
                                             max_pages=max(fc["max_pages_per_rover"], 200), start_page=start)
        by_sol: dict[int, list] = {}
        for r in recs:
            by_sol.setdefault(r["sol"], []).append(r)
        for sol in sorted(by_sol):
            if sol not in wanted:
                continue
            chosen = fetch.select_new(by_sol[sol], fetch.existing_ids_for(root, rover, {sol}), max_total=max_per_sol,
                                      max_per_camera_per_sol=fc["max_per_camera_per_sol"])
            n = fetch.store_records(root, chosen)
            total += n
            log(f"perseverance sol {sol}: {len(by_sol[sol])} candidates, added {n}")
        done.update(wanted)
        bf[rover] = sorted(done)
        write_json(bf_path, bf, pretty=True)
    return {"added": total}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--rover", choices=["perseverance", "curiosity"], required=True)
    ap.add_argument("--from-sol", type=int, required=True)
    ap.add_argument("--to-sol", type=int, required=True)
    ap.add_argument("--max-per-sol", type=int, default=20)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--root", default=str(ROOT))
    a = ap.parse_args(argv)
    if a.to_sol < a.from_sol:
        ap.error("--to-sol must be >= --from-sol")
    cfg = load_config(Path(a.root) / "config.yml")
    client = nasa.NasaClient(delay=cfg["fetch"]["request_delay_s"], timeout=cfg["fetch"]["timeout_s"])
    run(Path(a.root), client, cfg, a.rover, a.from_sol, a.to_sol, max_per_sol=a.max_per_sol, force=a.force)


if __name__ == "__main__":
    main()
