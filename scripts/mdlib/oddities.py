"""Citizen Mars Detective: Grok's oddity scores -> public dataset (data/oddities/).

Only images that carry a REAL score written by the Grok Bot routine (`description.oddity_score`,
`description.oddity_reason`) are listed. Nothing is estimated or back-filled here. Crowd votes are not
stored in git: they live in a Vercel Blob store behind /api/votes and are merged into the download by /api/dataset.
"""
from __future__ import annotations

import csv
import io
from pathlib import Path

from mdlib.common import iter_sol_docs, write_json

FLAG_MIN = 6            # oddity_score >= FLAG_MIN counts as "Grok flagged this" (assets/image.js and detective.js mirror it)
PICKS_PER_DAY = 5       # "today's picks": the top scorers of the most recent scored day
REASON_MIN, REASON_MAX = 8, 160
LICENSE = "CC-BY-4.0"
LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/"
# Fixed vocabulary for crowd tags (no free text: nothing to moderate, nothing personal collected).
VOTE_TAGS = ["rock shape", "layers", "tracks or marks", "cloud or dust", "texture", "light or shadow",
             "rover hardware", "looks like something", "nothing special"]
CSV_COLUMNS = ["id", "rover", "sol", "earth_date", "camera", "grok_score", "grok_flagged", "grok_reason",
               "scored_at", "image_url", "page_url", "nasa_url", "description"]
ATTRIBUTION = ("Mars Diary Oddities by David Adam Shirley (https://marsdiary.app/detective.html), CC BY 4.0. "
               "Scores and reasons were written by Grok. Images: NASA/JPL-Caltech raw images.")


def valid_score(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= 10


def collect(root: Path) -> list[dict]:
    rows = []
    for doc in iter_sol_docs(root):
        for im in doc["images"]:
            d = im.get("description") or {}
            if d.get("source") != "ai" or not valid_score(d.get("oddity_score")) or not d.get("oddity_reason"):
                continue
            score = d["oddity_score"]
            rows.append({
                "id": im["id"], "rover": im["rover"], "sol": im["sol"],
                "earth_date": im.get("earth_date") or doc.get("earth_date"), "camera": im["camera"],
                "grok_score": score, "grok_flagged": score >= FLAG_MIN, "grok_reason": d["oddity_reason"],
                "scored_at": d.get("generated_at") or "",
                "image_url": im.get("image_large") or im["image"], "thumb_url": im.get("thumb") or im["image"],
                "page_url": "image.html?id=" + im["id"], "nasa_url": im.get("nasa_url") or "",
                "description": d.get("text") or ""})
    rows.sort(key=lambda r: (-r["grok_score"], -r["sol"], r["id"]))
    return rows


def picks(rows: list[dict]) -> dict | None:
    """Most recent scored day that has at least one flagged image; its top PICKS_PER_DAY by score."""
    flagged = [r for r in rows if r["grok_flagged"] and r["scored_at"]]
    if not flagged:
        return None
    day = max(r["scored_at"][:10] for r in flagged)
    todays = [r for r in flagged if r["scored_at"][:10] == day][:PICKS_PER_DAY]
    return {"date": day, "ids": [r["id"] for r in todays]}


def to_csv(rows: list[dict]) -> str:
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=CSV_COLUMNS, extrasaction="ignore", lineterminator="\n")
    w.writeheader()
    for r in rows:
        w.writerow({**r, "grok_flagged": "true" if r["grok_flagged"] else "false"})
    return buf.getvalue()


README = f"""# Mars oddities dataset

Grok's daily picks of the most unusual NASA rover raw images, from [Mars Diary](https://marsdiary.app/detective.html).

- `oddities.json`, `oddities.csv`: every image that has a Grok oddity score (0 = ordinary, 10 = very unusual) and a one-line reason.
  `grok_flagged` is true for scores of {FLAG_MIN} or more. These files contain Grok's judgement only.
- `https://marsdiary.app/api/dataset?format=csv` (or `json`) is the same table plus the visitors' votes:
  `votes_interesting`, `votes_just_a_rock`, and one `tag_*` count per tag. It is generated live.
- Votes are anonymous counts per image. No account, cookie, IP address or free text is stored.

Licence: {LICENSE} ({LICENSE_URL}). Attribution: "{ATTRIBUTION}"

Scores are one model's opinion of a single JPEG, not a scientific finding. Raw images are unprocessed and
credited to NASA/JPL-Caltech; this project is not affiliated with NASA.
"""


def build(root: Path) -> dict:
    root = Path(root)
    rows = collect(root)
    out = root / "data" / "oddities"
    meta = {"generated_at": max((r["scored_at"] for r in rows), default=None)}  # content-derived: no churn in git
    doc = {"schema": 1, "license": LICENSE, "license_url": LICENSE_URL, "attribution": ATTRIBUTION,
           "flag_min": FLAG_MIN, "tags": VOTE_TAGS, "picks": picks(rows), "count": len(rows), **meta,
           "items": rows}
    write_json(out / "oddities.json", doc, pretty=True)
    (out / "oddities.csv").write_text(to_csv(rows), encoding="utf-8")
    (out / "README.md").write_text(README, encoding="utf-8")
    return doc
