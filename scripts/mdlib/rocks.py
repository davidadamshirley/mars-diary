"""Name That Rock: the pool of rock photos people can nickname (data/rocks/rocks.json).

Only images that Grok really described (`description.source == "ai"`) and that show rock (tags or features) are
listed; nothing is estimated here. Ranking: Grok's oddity score when the image has one, then a small "striking
rock" bonus from the tags, then newest first. The page and /api/rocks both rotate through this ranked pool
weekly (ROCKS_PER_WEEK at a time) with the same rule (api/_lib/rocks.js, assets/rocks.js).
Nicknames live in the Vercel Blob store behind /api/rocks, not in git.
"""
from __future__ import annotations

import re
from pathlib import Path

from mdlib.common import iter_sol_docs, write_json

POOL_MAX = 36
ROCKS_PER_WEEK = 3
ROCK_WORD = re.compile(r"\b(rock|rocks|rocky|boulder|boulders|outcrop|slab|slabs)\b", re.I)
STRIKING = [("layered", 3), ("pitted", 2), ("mottled", 2), ("cracked", 2), ("outcrop", 2), ("angular", 1), ("rough", 1), ("holes", 1)]
NOT_A_ROCK_PHOTO = {"rover hardware", "calibration"}


def is_rock_photo(d: dict, tags: list[str], feats: list[str]) -> bool:
    if d.get("source") != "ai" or d.get("quality") != "ok":
        return False
    joined = [t.lower() for t in tags + feats]
    if any(t in NOT_A_ROCK_PHOTO for t in joined) and "rocks" not in feats:
        return False
    return any(ROCK_WORD.search(t) for t in joined)


def bonus(tags: list[str], feats: list[str]) -> int:
    text = " ".join(tags + feats).lower()
    return sum(w for word, w in STRIKING if word in text)


def pair_key(im: dict) -> str:
    """Left/right camera twins of one moment count once (best effort: strips the 3-letter camera prefix)."""
    iid = im.get("imageid") or im["id"]
    return f'{im["rover"]}-{im["sol"]}-{iid[3:] if im["rover"] == "perseverance" else iid}'


def collect(root: Path) -> list[dict]:
    rows = []
    for doc in iter_sol_docs(root):
        for im in doc["images"]:
            d = im.get("description") or {}
            tags, feats = list(d.get("tags") or []), list(d.get("features") or [])
            if not is_rock_photo(d, tags, feats):
                continue
            score = d.get("oddity_score") if isinstance(d.get("oddity_score"), int) else None
            rows.append({
                "id": im["id"], "rover": im["rover"], "sol": im["sol"],
                "earth_date": im.get("earth_date") or doc.get("earth_date"), "camera": im["camera"],
                "image_url": im["image"], "page_url": "image.html?id=" + im["id"],
                "credit": im.get("credit") or "NASA/JPL-Caltech",
                "grok_score": score, "tags": tags[:5], "description": d.get("text") or "",
                "_rank": (-(score if score is not None else -1), -bonus(tags, feats), -im["sol"], im["id"]),
                "_pair": pair_key(im)})
    rows.sort(key=lambda r: r["_rank"])
    seen, out = set(), []
    for r in rows:
        if r["_pair"] in seen:
            continue
        seen.add(r["_pair"])
        out.append({k: v for k, v in r.items() if not k.startswith("_")})
    return out[:POOL_MAX]


def build(root: Path) -> dict:
    root = Path(root)
    rocks = collect(root)
    doc = {"schema": 1, "per_week": ROCKS_PER_WEEK, "count": len(rocks), "rocks": rocks,
           "note": "Unofficial fun nicknames. NASA/JPL science teams name their own targets. Images: NASA/JPL-Caltech raw images."}
    write_json(root / "data" / "rocks" / "rocks.json", doc, pretty=True)
    return doc
