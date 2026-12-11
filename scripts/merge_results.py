#!/usr/bin/env python3
"""Validate results/YYYY-MM-DD.json from the Grok Bot routine against pending/YYYY-MM-DD.json and merge.

Strict: ids must be in the pending batch; description 1-3 sentences, 40-400 chars; 3-10 lowercase
tags; features from the allowed vocabulary; quality in ok|dark|blurry|partial. Invalid items are
rejected and reported, never merged. Then: rebuild the index, git add/commit/pull --rebase/push
(unless --no-push), and move processed files into pending/done/.
"""
from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_index  # noqa: E402
from mdlib import mapdata  # noqa: E402
from mdlib.oddities import REASON_MAX, REASON_MIN, valid_score  # noqa: E402
from mdlib.common import (FEATURE_VOCAB, QUALITIES, ROOT, load_config, load_sol, read_json,  # noqa: E402
                          resolve_dir, save_sol, split_id, utcnow_iso, write_json)

PROVIDER = "grok-bot"
LABEL = "Described by Grok"
MODEL = "grok (Grok Bot)"
SUMMARY_LABEL = "Summarised by Grok"
DIARY_LABEL = "Written by Grok from NASA raw images"
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def sentence_count(text: str) -> int:
    return len([s for s in re.split(r"(?<=[.!?])\s+", text.strip()) if s.strip()])


def validate_oddity(it, *, required: bool = False):
    """Citizen Mars Detective fields. Returns ({oddity_score, oddity_reason} | None, reason | None).

    Both fields together, or neither (unless `required`). Score: integer 0-10. Reason: one line, 8-160 chars.
    """
    has_s, has_r = it.get("oddity_score") is not None, it.get("oddity_reason") is not None
    if not has_s and not has_r:
        return (None, "missing oddity_score and oddity_reason") if required else (None, None)
    if has_s != has_r:
        return None, "oddity_score and oddity_reason must be given together"
    if not valid_score(it["oddity_score"]):
        return None, f"oddity_score {it['oddity_score']!r} is not an integer 0-10"
    reason = it["oddity_reason"]
    if not isinstance(reason, str):
        return None, "oddity_reason must be a string"
    reason = " ".join(reason.split())
    if not REASON_MIN <= len(reason) <= REASON_MAX:
        return None, f"oddity_reason length {len(reason)} not in {REASON_MIN}-{REASON_MAX}"
    if reason[0] in "=+-@":
        return None, "oddity_reason must start with a letter or digit"
    if sentence_count(reason) > 2:
        return None, "oddity_reason must be one line (at most 2 short sentences)"
    return {"oddity_score": it["oddity_score"], "oddity_reason": reason}, None


def validate_score_only(it):
    """A `score_only` pending item: an image Grok already described, scored for oddity now."""
    if it.get("skipped") is True:
        return None, f"skipped by routine: {str(it.get('reason') or 'no reason given')[:120]}"
    return validate_oddity(it, required=True)


def validate_item(it, pending_ids: set[str]):
    """Return (clean_description_dict | None, reason | None). 'skipped' items return (None, 'skipped: ...')."""
    if not isinstance(it, dict):
        return None, "not an object"
    iid = it.get("id")
    if not isinstance(iid, str) or iid not in pending_ids:
        return None, "id not in pending batch"
    if it.get("skipped") is True:
        return None, f"skipped by routine: {str(it.get('reason') or 'no reason given')[:120]}"
    desc = it.get("description")
    if not isinstance(desc, str):
        return None, "missing description"
    desc = " ".join(desc.split())
    if not 40 <= len(desc) <= 400:
        return None, f"description length {len(desc)} not in 40-400"
    if not 1 <= sentence_count(desc) <= 3:
        return None, f"description has {sentence_count(desc)} sentences (need 1-3)"
    tags = it.get("tags")
    if not isinstance(tags, list) or not all(isinstance(t, str) and t.strip() for t in tags):
        return None, "tags must be a list of non-empty strings"
    tags = [" ".join(t.split()) for t in tags]
    if any(t != t.lower() for t in tags):
        return None, "tags must be lowercase"
    if len(set(tags)) != len(tags):
        return None, "duplicate tags"
    if not 3 <= len(tags) <= 10:
        return None, f"{len(tags)} tags (need 3-10)"
    feats = it.get("features", [])
    if not isinstance(feats, list) or any(f not in FEATURE_VOCAB for f in feats):
        bad = [f for f in feats if f not in FEATURE_VOCAB] if isinstance(feats, list) else feats
        return None, f"features outside vocabulary: {bad}"
    if it.get("quality") not in QUALITIES:
        return None, f"quality {it.get('quality')!r} not in {'|'.join(QUALITIES)}"
    odd, why = validate_oddity(it)
    if why:
        return None, why
    clean = {"text": desc, "tags": tags, "features": list(dict.fromkeys(feats)), "quality": it["quality"]}
    clean.update(odd or {})
    return clean, None


def validate_summary(s, rovers_sols: set[tuple]):
    if not isinstance(s, dict):
        return None, "not an object"
    rover, sol, text = s.get("rover"), s.get("sol"), s.get("text")
    if not isinstance(sol, int) or (rover, sol) not in rovers_sols:
        return None, "rover/sol not in pending batch"
    if not isinstance(text, str):
        return None, "missing text"
    text = " ".join(text.split())
    if not 40 <= len(text) <= 700 or not 1 <= sentence_count(text) <= 4:
        return None, "summary must be 40-700 chars and 1-4 sentences"
    return text, None


def validate_diary_entry(s, rovers_sols: set[tuple]):
    """Optional per-sol diary paragraph (`diary_entries` in the results file). Returns ({text, headline?} | None, reason | None)."""
    if not isinstance(s, dict):
        return None, "not an object"
    rover, sol, text = s.get("rover"), s.get("sol"), s.get("text")
    if not isinstance(sol, int) or isinstance(sol, bool) or (rover, sol) not in rovers_sols:
        return None, "rover/sol not in pending batch"
    if not isinstance(text, str):
        return None, "missing text"
    text = " ".join(text.split())
    if not 80 <= len(text) <= 1200 or not 2 <= sentence_count(text) <= 8:
        return None, "diary entry must be 80-1200 chars and 2-8 sentences"
    out = {"text": text}
    head = s.get("headline")
    if head is not None:
        if not isinstance(head, str):
            return None, "headline must be a string"
        head = " ".join(head.split())
        if not 8 <= len(head) <= 90 or head[0] in "=+-@" or sentence_count(head) > 1:
            return None, "headline must be one line of 8-90 chars"
        out["headline"] = head
    return out, None


def merge_one(root: Path, pending: dict, results: dict, log=print) -> dict:
    """Merge one results doc. Returns {merged, rejected:[(id, reason)], summaries}."""
    items = {i["id"]: i for i in pending.get("items", [])}
    generated_at = results.get("generated_at")
    if not isinstance(generated_at, str) or not generated_at:
        raise ValueError("results file has no generated_at")
    if results.get("date") and results["date"] != pending.get("date"):
        raise ValueError(f"results date {results['date']} != pending date {pending.get('date')}")
    entries = results.get("results")
    if not isinstance(entries, list):
        raise ValueError("results file has no 'results' list")
    rejected, good, scores, seen = [], {}, {}, set()
    for it in entries:
        iid = it.get("id") if isinstance(it, dict) else None
        if iid in seen:
            rejected.append((iid, "duplicate id"))
            continue
        seen.add(iid)
        if isinstance(it, dict) and (items.get(iid) or {}).get("score_only"):
            clean, why = validate_score_only(it)
            if clean:
                scores[iid] = clean
            else:
                rejected.append((iid, why))
            continue
        clean, why = validate_item(it, set(items))
        if clean:
            good[iid] = clean
        else:
            rejected.append((iid, why))
    docs: dict[tuple, dict] = {}
    merged = scored = 0
    for iid, clean in good.items():
        rover, sol, _ = split_id(iid)
        doc = docs.setdefault((rover, sol), load_sol(root, rover, sol))
        im = next((i for i in doc["images"] if i["id"] == iid), None)
        if im is None:
            rejected.append((iid, "image not in data/sols"))
            continue
        if (im.get("description") or {}).get("source") not in (None, "sample"):
            rejected.append((iid, "already described"))
            continue
        im["description"] = {**clean, "source": "ai", "provider": PROVIDER, "label": LABEL,
                             "model": MODEL, "generated_at": generated_at}
        merged += 1
    for iid, odd in scores.items():
        rover, sol, _ = split_id(iid)
        doc = docs.setdefault((rover, sol), load_sol(root, rover, sol))
        im = next((i for i in doc["images"] if i["id"] == iid), None)
        d = (im or {}).get("description") or {}
        if im is None or d.get("source") != "ai":
            rejected.append((iid, "score_only item has no Grok description to attach to"))
        elif d.get("oddity_score") is not None:
            rejected.append((iid, "already scored"))
        else:
            d.update(odd)
            scored += 1
    nsum = 0
    batch_sols = {(i["rover"], i["sol"]) for i in items.values()}
    for s in results.get("summaries") or []:
        text, why = validate_summary(s, batch_sols)
        if not text:
            rejected.append((f"summary:{s.get('rover') if isinstance(s, dict) else '?'}", why))
            continue
        doc = docs.setdefault((s["rover"], s["sol"]), load_sol(root, s["rover"], s["sol"]))
        if doc.get("summary") and doc["summary"].get("source") != "sample":
            rejected.append((f"summary:{s['rover']}-{s['sol']}", "summary already exists"))
            continue
        doc["summary"] = {"text": text, "source": "ai", "provider": PROVIDER, "label": SUMMARY_LABEL,
                          "model": MODEL, "generated_at": generated_at}
        nsum += 1
    ndiary = 0
    for s in results.get("diary_entries") or []:
        clean, why = validate_diary_entry(s, batch_sols)
        if not clean:
            rejected.append((f"diary:{s.get('rover') if isinstance(s, dict) else '?'}", why))
            continue
        doc = docs.setdefault((s["rover"], s["sol"]), load_sol(root, s["rover"], s["sol"]))
        if (doc.get("diary") or {}).get("source") == "ai":
            rejected.append((f"diary:{s['rover']}-{s['sol']}", "diary entry already exists"))
            continue
        doc["diary"] = {**clean, "source": "ai", "provider": PROVIDER, "label": DIARY_LABEL, "model": MODEL, "generated_at": generated_at}
        ndiary += 1
    for doc in docs.values():
        save_sol(root, doc)
    for iid, why in rejected:
        log(f"  REJECTED {iid}: {why}")
    return {"merged": merged, "scored": scored, "rejected": rejected, "summaries": nsum, "diary_entries": ndiary}


def git(root: Path, *args, runner=subprocess.run):
    return runner(["git", *args], cwd=str(root), capture_output=True, text=True)


def commit_and_push(root: Path, message: str, *, push: bool, runner=subprocess.run, log=print) -> bool:
    # build_index.build() also rewrites diary/*.html, the home page strip and the SEO blocks of the top-level pages;
    # stage them too, or the rebuilt pages stay uncommitted and the next pull --rebase fails.
    pages = [p for p in build_index.PAGES if (root / p).exists()]
    git(root, "add", "-A", "--", "data", "feed.xml", "sitemap.xml", "diary", *pages, runner=runner)
    if git(root, "diff", "--cached", "--quiet", runner=runner).returncode == 0:
        log("nothing to commit")
        return False
    r = git(root, "commit", "-q", "-m", message, runner=runner)
    if r.returncode != 0:
        raise RuntimeError(f"git commit failed: {r.stderr.strip()}")
    log(f"committed: {message}")
    if push:
        for args in (("pull", "--rebase", "--quiet"), ("push", "--quiet")):
            r = git(root, *args, runner=runner)
            if r.returncode != 0:
                raise RuntimeError(f"git {args[0]} failed: {r.stderr.strip()}")
        log("pushed")
        log(
            "After push: deploy production to Vercel project "
            "prj_QZQXCebnaxxiA0PcBOmWBSfmikIZ with the Vercel connector "
            "(create_deployment). Git auto-deploy is not linked. Never print tokens."
        )
    return True


def archive(pdir: Path, date: str, pending_path: Path, results_path: Path, rejected: list) -> None:
    done = pdir / "done"
    done.mkdir(parents=True, exist_ok=True)
    stamp = "" if not (done / f"{date}.json").exists() else datetime.now(timezone.utc).strftime("-%H%M%S")
    pending_path.replace(done / f"{date}{stamp}.json")
    results_path.replace(done / f"{date}{stamp}.results.json")
    if rejected:
        write_json(done / f"{date}{stamp}.rejected.json", [{"id": i, "reason": r} for i, r in rejected], pretty=True)


def run(root: Path, cfg: dict, dates: list[str] | None, *, push: bool = True, runner=subprocess.run, log=print) -> int:
    root = Path(root)
    pdir = resolve_dir(root, cfg, "pending_dir", "pending")
    rdir = resolve_dir(root, cfg, "results_dir", "results")
    if dates is None:
        dates = sorted(p.stem for p in rdir.glob("*.json") if DATE_RE.match(p.stem))
    if not dates:
        log("no results files to merge")
        return 0
    total, status, last = 0, 0, None
    for date in dates:
        pp, rp = pdir / f"{date}.json", rdir / f"{date}.json"
        if not rp.exists():
            log(f"{date}: no results file at {rp} (routine has not run yet?)")
            status = 1
            continue
        pending = read_json(pp)
        if pending is None:
            log(f"{date}: results exist but there is no matching pending file; skipping")
            status = 1
            continue
        try:
            results = read_json(rp)
            if not isinstance(results, dict):
                raise ValueError("results file is not a JSON object")
            out = merge_one(root, pending, results, log=log)
        except (ValueError, OSError) as e:
            log(f"{date}: results file invalid, nothing merged: {e}")
            status = 1
            continue
        log(f"{date}: merged {out['merged']}, oddity scores added {out['scored']}, summaries {out['summaries']}, diary entries {out['diary_entries']}, rejected {len(out['rejected'])}")
        archive(pdir, date, pp, rp, out["rejected"])
        total += out["merged"] + out["scored"]
        last = date
    if last is None:
        return status
    if os.environ.get("NO_MAP_FETCH") != "1":
        # Place images on the Mars map: refresh NASA rover waypoints (best effort) and locate new images.
        mapdata.refresh_all(root, log=log)
        log(f"map: located {mapdata.fill_locations(root, log=log)} images")
    m = build_index.build(root)
    log(f"index rebuilt: {m['total_images']} images, {m['described_images']} described")
    if total:
        commit_and_push(root, f"Grok descriptions {last} ({total} images)", push=push, runner=runner, log=log)
    return status


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--date", help="YYYY-MM-DD (default: today UTC)")
    g.add_argument("--all", action="store_true", help="merge every results/*.json")
    ap.add_argument("--no-push", action="store_true", help="commit locally only")
    ap.add_argument("--root", default=str(ROOT))
    a = ap.parse_args(argv)
    root = Path(a.root)
    cfg = load_config(root / "config.yml")
    dates = None if a.all else [a.date or datetime.now(timezone.utc).strftime("%Y-%m-%d")]
    try:
        return run(root, cfg, dates, push=not a.no_push)
    except RuntimeError as e:
        print(f"merge_results: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
