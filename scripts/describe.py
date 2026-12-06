#!/usr/bin/env python3
"""OPTIONAL: describe undescribed images by calling the xAI API directly (--provider xai).

This is NOT the default pipeline (that is prepare_batch.py -> Grok Bot routine -> merge_results.py,
which needs no API key). Use this only if you have your own XAI_API_KEY; calls are billed to that
key. Resumable and capped:
only images without a description are processed, results are saved after every batch,
and --max-images limits how many are attempted in one run. Never fabricates output:
images the provider fails on simply stay undescribed.
"""
from __future__ import annotations

import argparse
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from mdlib import providers as prov  # noqa: E402
from mdlib.cameras import provenance_label  # noqa: E402
from mdlib.common import (ROOT, iter_sol_docs, load_config, save_sol, utcnow_iso)  # noqa: E402
from mdlib.http import backoff_delay, download  # noqa: E402


def pending_images(root: Path, rover: str | None = None, sol_min=None, sol_max=None):
    """Yield (sol_doc, image) for undescribed images, newest sol first."""
    docs = [d for d in iter_sol_docs(root, rover)
            if (sol_min is None or d["sol"] >= sol_min) and (sol_max is None or d["sol"] <= sol_max)]
    docs.sort(key=lambda d: (-d["sol"], d["rover"]))
    for d in docs:
        for im in d["images"]:
            if not im.get("description"):
                yield d, im


def make_description(item: dict, provider, model: str) -> dict:
    return {**item, "source": "ai", "provider": provider.name, "model": model,
            "generated_at": utcnow_iso(), "label": provenance_label(provider.name)}


def run(root: Path, provider, cfg: dict, *, rover=None, sol_min=None, sol_max=None,
        max_images: int | None = None, batch_size: int | None = None, sleep_between: float | None = None,
        sleep=time.sleep, downloader=download, log=print) -> dict:
    dc = cfg["describe"]
    max_images = dc["max_images_per_run"] if max_images is None else max_images
    batch_size = batch_size or dc["batch_size"]
    sleep_between = dc["sleep_between_batches_s"] if sleep_between is None else sleep_between
    retries = int(dc["retries"])

    todo = []
    for d, im in pending_images(root, rover, sol_min, sol_max):
        todo.append((d["rover"], d["sol"], im["id"]))
        if len(todo) >= max_images:
            break
    stats = {"pending_selected": len(todo), "described": 0, "failed": 0, "batches": 0}
    if not todo:
        log("nothing to describe")
        return stats

    from mdlib.common import load_sol
    for start in range(0, len(todo), batch_size):
        chunk = todo[start:start + batch_size]
        docs = {}
        items = []
        for r, s, iid in chunk:
            doc = docs.setdefault((r, s), load_sol(root, r, s))
            items.append(next(i for i in doc["images"] if i["id"] == iid))
        if stats["batches"] and sleep_between:
            sleep(sleep_between)
        stats["batches"] += 1
        results: dict = {}
        with tempfile.TemporaryDirectory(prefix="mars-diary-") as tmp:
            tmpdir = Path(tmp)
            files, ok_items = [], []
            if provider.uses_local_files:  # False for xai (URLs are sent directly)
                for n, it in enumerate(items, 1):
                    dest = tmpdir / f"img{n}.jpg"
                    try:
                        downloader(it["image"], dest)
                        files.append(dest)
                        ok_items.append(it)
                    except Exception as e:  # noqa: BLE001
                        log(f"  download failed for {it['id']}: {e}")
            else:
                ok_items = items
            model = ""
            if ok_items:
                for attempt in range(retries + 1):
                    try:
                        results, model = provider.describe(ok_items, files, tmpdir)
                        break
                    except (prov.ProviderError, ValueError, OSError) as e:
                        log(f"  batch attempt {attempt + 1} failed: {e}")
                        if attempt < retries:
                            sleep(backoff_delay(attempt, base=5, cap=120))
                    except Exception as e:  # noqa: BLE001  (e.g. HTTP errors from the xai provider)
                        log(f"  batch attempt {attempt + 1} failed: {type(e).__name__}: {e}")
                        if attempt < retries:
                            sleep(backoff_delay(attempt, base=5, cap=120))
        got = 0
        for it in items:
            if it["id"] in results:
                it["description"] = make_description(results[it["id"]], provider, model)
                got += 1
        stats["described"] += got
        stats["failed"] += len(items) - got
        for (r, s), doc in docs.items():
            by_id = {i["id"]: i for i in items}
            doc["images"] = [by_id.get(i["id"], i) for i in doc["images"]]
            save_sol(root, doc)  # save after every batch => resumable
        log(f"batch {stats['batches']}: described {got}/{len(items)}")
    return stats


def summarise_sols(root: Path, provider, cfg: dict, *, max_sols: int = 10, sleep=time.sleep, log=print) -> int:
    """Compose a one-paragraph summary for sols with enough described images and no summary yet."""
    n = 0
    with tempfile.TemporaryDirectory(prefix="mars-diary-") as tmp:
        for doc in sorted(iter_sol_docs(root), key=lambda d: -d["sol"]):
            if n >= max_sols:
                break
            described = [i for i in doc["images"] if (i.get("description") or {}).get("source") == "ai"]
            if doc.get("summary") or len(described) < 3:
                continue
            lines = "\n".join(f"- ({i['camera']}) {i['description']['text']}" for i in described[:20])
            prompt = (f"Below are descriptions of images taken by the {doc['rover'].capitalize()} Mars rover on sol {doc['sol']}. "
                      "Write ONE plain-English paragraph (2-4 sentences) summarising what the rover looked at that day. "
                      "Use only what the descriptions say; do not add facts. Reply with the paragraph only.\n" + lines)
            try:
                text, model = provider.complete_text(prompt, Path(tmp))
            except Exception as e:  # noqa: BLE001
                log(f"summary failed for {doc['rover']} sol {doc['sol']}: {e}")
                continue
            text = " ".join(text.split())
            if len(text) < 20:
                continue
            doc["summary"] = {"text": text, "source": "ai", "provider": provider.name, "model": model,
                              "generated_at": utcnow_iso(),
                              "label": provenance_label(provider.name).replace("Described", "Summarised")}
            save_sol(root, doc)
            n += 1
            log(f"summarised {doc['rover']} sol {doc['sol']}")
    return n


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--provider", choices=["xai"], default="xai", help="only the optional xai provider exists")
    ap.add_argument("--rover", choices=["perseverance", "curiosity"])
    ap.add_argument("--sol-min", type=int)
    ap.add_argument("--sol-max", type=int)
    ap.add_argument("--max-images", type=int, help="cap per run (default describe.max_images_per_run)")
    ap.add_argument("--batch-size", type=int)
    ap.add_argument("--sleep", type=float, help="seconds between batches")
    ap.add_argument("--summaries", action="store_true", help="also write sol summaries from AI descriptions")
    ap.add_argument("--dry-run", action="store_true", help="list how many images are pending and exit")
    ap.add_argument("--root", default=str(ROOT))
    a = ap.parse_args(argv)
    root = Path(a.root)
    cfg = load_config(root / "config.yml")
    if a.dry_run:
        n = sum(1 for _ in pending_images(root, a.rover, a.sol_min, a.sol_max))
        print(f"{n} images pending description")
        return 0
    name = a.provider
    try:
        provider = prov.get_provider(name, cfg)
    except prov.ProviderError as e:
        print(f"describe: {e}; skipping descriptions (fetch/index still work).", file=sys.stderr)
        return 0
    stats = run(root, provider, cfg, rover=a.rover, sol_min=a.sol_min, sol_max=a.sol_max,
                max_images=a.max_images, batch_size=a.batch_size, sleep_between=a.sleep)
    print(stats)
    if a.summaries:
        summarise_sols(root, provider, cfg)
    return 0


if __name__ == "__main__":
    sys.exit(main())
