#!/usr/bin/env python3
"""Build the static site data from data/sols/**: manifest, latest.json, search shards,
feed.xml, sitemap.xml and the canonical/og meta tags. Idempotent; safe to re-run."""
from __future__ import annotations

import argparse
import re
import sys
from datetime import datetime, timezone
from email.utils import format_datetime
from pathlib import Path
from urllib.parse import quote
from xml.sax.saxutils import escape

sys.path.insert(0, str(Path(__file__).resolve().parent))

from mdlib import oddities  # noqa: E402
from mdlib.cameras import ROVERS, camera_long_name, camera_name, provenance_label  # noqa: E402
from mdlib import mapdata  # noqa: E402
from mdlib.common import ROOT, iter_sol_docs, read_json, utcnow_iso, write_json  # noqa: E402
from mdlib.searchlib import token_string  # noqa: E402

LATEST_SOLS_PER_ROVER = 30
STRIP_SIZE = 6
SHARD_SOLS = 100
FEED_ENTRIES = 30
SITEMAP_MAX_IMAGES = 45000


def load_site(root: Path) -> dict:
    s = read_json(Path(root) / "site.json", {}) or {}
    s.setdefault("base_url", "https://davidadamshirley.github.io/mars-diary/")
    s["base_url"] = s["base_url"].rstrip("/") + "/"
    s.setdefault("title", "Mars Diary")
    s.setdefault("description", "A searchable, plain-English archive of NASA Perseverance and Curiosity raw rover images.")
    return s


def described(im: dict) -> bool:
    return bool(im.get("description"))


def strip_for(doc: dict) -> list[dict]:
    """Up to STRIP_SIZE thumbnails, preferring described images and camera variety."""
    imgs = sorted(doc["images"], key=lambda i: (not described(i), i.get("description", {}).get("quality", "ok") != "ok"))
    chosen, cams = [], set()
    for i in imgs:
        if i["camera"] not in cams:
            chosen.append(i)
            cams.add(i["camera"])
    for i in imgs:
        if i not in chosen:
            chosen.append(i)
    return [{"id": i["id"], "thumb": i["thumb"], "alt": (i.get("description") or {}).get("text") or f"{camera_long_name(i['camera'])} raw image"}
            for i in chosen[:STRIP_SIZE]]


def sol_entry(doc: dict) -> dict:
    cams: dict[str, int] = {}
    for i in doc["images"]:
        cams[i["camera"]] = cams.get(i["camera"], 0) + 1
    return {"sol": doc["sol"], "earth_date": doc.get("earth_date"), "count": len(doc["images"]),
            "described": sum(1 for i in doc["images"] if described(i)), "cameras": dict(sorted(cams.items()))}


def card_for(doc: dict) -> dict:
    e = sol_entry(doc)
    e["rover"] = doc["rover"]
    e["summary"] = doc.get("summary")
    e["strip"] = strip_for(doc)
    return e


def search_doc(im: dict) -> dict:
    d = im["description"]
    doc = {"i": im["id"], "s": im["sol"], "c": im["camera"], "u": im["thumb"], "d": d["text"],
            "g": d.get("tags", []),
            "t": token_string(" ".join(d.get("tags", [])), " ".join(d.get("features", []))),
            "x": token_string(d["text"]),
            "k": token_string(camera_long_name(im["camera"]), camera_name(im["camera"]), im.get("title", ""))}
    if d.get("source") == "sample":
        doc["p"] = 1  # flag: sample (hand-written) description
    return doc


def build(root: Path, *, now: str | None = None) -> dict:
    root = Path(root)
    now = now or utcnow_iso()
    idx = root / "data" / "index"
    manifest = {"generated_at": now, "rovers": {}, "total_images": 0, "described_images": 0, "sample_images": 0}
    all_cards: dict[str, list] = {}
    feed_items = []
    sitemap_images = []
    # clear old shards so removed data does not linger
    for old in idx.glob("search-*.json"):
        old.unlink()
    for rover, meta in ROVERS.items():
        sols, cameras, shards = [], {}, {}
        tot = desc = 0
        for doc in iter_sol_docs(root, rover):
            if not doc["images"]:
                continue
            e = sol_entry(doc)
            sols.append(e)
            tot += e["count"]
            desc += e["described"]
            for c, n in e["cameras"].items():
                cameras[c] = cameras.get(c, 0) + n
            all_cards.setdefault(rover, []).append(card_for(doc))
            for im in doc["images"]:
                if described(im):
                    shards.setdefault(doc["sol"] // SHARD_SOLS * SHARD_SOLS, []).append(search_doc(im))
                    sitemap_images.append((im["id"], doc.get("earth_date")))
                    if im["description"].get("source") == "sample":
                        manifest["sample_images"] += 1
            if e["described"] or doc.get("summary"):
                feed_items.append((doc, e))
        shard_meta = []
        for start, docs in sorted(shards.items()):
            fname = f"search-{rover}-{start:05d}.json"
            write_json(idx / fname, {"rover": rover, "docs": docs})
            shard_meta.append({"file": fname, "sol_min": start, "sol_max": start + SHARD_SOLS - 1, "count": len(docs)})
        sols.sort(key=lambda s: -s["sol"])
        manifest["rovers"][rover] = {
            "name": meta["name"], "mission": meta["mission"], "total": tot, "described": desc,
            "sol_min": min((s["sol"] for s in sols), default=None), "sol_max": max((s["sol"] for s in sols), default=None),
            "sols": sols, "shards": shard_meta,
            "cameras": [{"code": c, "name": camera_name(c), "long_name": camera_long_name(c), "count": n}
                        for c, n in sorted(cameras.items(), key=lambda kv: -kv[1])]}
        manifest["total_images"] += tot
        manifest["described_images"] += desc
    prev = read_json(idx / "manifest.json")
    if prev and {**prev, "generated_at": None} == {**manifest, "generated_at": None}:
        now = manifest["generated_at"] = prev["generated_at"]  # unchanged data => no timestamp churn in git
    write_json(idx / "manifest.json", manifest)
    latest = {"generated_at": now, "rovers": {}}
    for rover, cards in all_cards.items():
        cards.sort(key=lambda c: -c["sol"])
        latest["rovers"][rover] = cards[:LATEST_SOLS_PER_ROVER]
    write_json(idx / "latest.json", latest)
    mapdata.build_map(root, now=now)
    oddities.build(root)
    site = load_site(root)
    (root / "feed.xml").write_text(build_feed(feed_items, site, now), encoding="utf-8")
    (root / "sitemap.xml").write_text(build_sitemap(sitemap_images, site, now), encoding="utf-8")
    stamp_html(root, site)
    return manifest


# ------------------------------------------------------------------ RSS / sitemap

def _rfc822(date: str | None, now: str) -> str:
    try:
        dt = datetime.strptime(date or "", "%Y-%m-%d").replace(hour=12, tzinfo=timezone.utc)
    except ValueError:
        dt = datetime.strptime(now, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    return format_datetime(dt)


def build_feed(items: list, site: dict, now: str) -> str:
    base = site["base_url"]
    items = sorted(items, key=lambda t: (t[0].get("earth_date") or "", t[0]["sol"]), reverse=True)[:FEED_ENTRIES]
    out = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">', "<channel>",
           f"<title>{escape(site['title'])}</title>", f"<link>{escape(base)}</link>",
           f"<description>{escape(site['description'])}</description>", "<language>en</language>",
           f"<lastBuildDate>{_rfc822(None, now)}</lastBuildDate>",
           f'<atom:link href="{escape(base)}feed.xml" rel="self" type="application/rss+xml"/>']
    for doc, e in items:
        rover = ROVERS[doc["rover"]]["name"]
        link = f"{base}index.html?rover={doc['rover']}&sol={doc['sol']}"
        summ = (doc.get("summary") or {}).get("text") or ""
        label = (doc.get("summary") or {}).get("label") or ""
        imgs = [i for i in doc["images"] if described(i)][:3]
        html = ""
        if summ:
            html += f"<p>{escape(summ)}</p>"
            if label:
                html += f"<p><em>{escape(label)}</em></p>"
        for i in imgs:
            html += (f'<p><img src="{escape(i["thumb"])}" alt="{escape(i["description"]["text"])}"/><br/>'
                     f'{escape(i["description"]["text"])} <em>({escape(i["description"].get("label") or provenance_label(i["description"].get("provider", "")))})</em></p>')
        html += f"<p>Image: NASA/JPL-Caltech. Raw, unprocessed images; not affiliated with or endorsed by NASA.</p>"
        title = f"{rover} · Sol {doc['sol']}" + (f" ({doc['earth_date']})" if doc.get("earth_date") else "")
        out += ["<item>", f"<title>{escape(title)}</title>", f"<link>{escape(link)}</link>",
                f'<guid isPermaLink="false">mars-diary-{doc["rover"]}-{doc["sol"]}</guid>',
                f"<pubDate>{_rfc822(doc.get('earth_date'), now)}</pubDate>",
                f"<description>{escape(html)}</description>", "</item>"]
    out += ["</channel>", "</rss>", ""]
    return "\n".join(out)


def build_sitemap(images: list, site: dict, now: str) -> str:
    base = site["base_url"]
    day = now[:10]
    urls = [(base, day), (base + "about.html", day), (base + "map.html", day), (base + "globe.html", day), (base + "missions.html", day), (base + "timelapse.html", day),
            (base + "detective.html", day), (base + "window.html", day), (base + "soundscape.html", day), (base + "plan/trip.html", day), (base + "plan/base.html", day), (base + "rovers.html", day)]
    for iid, d in images[:SITEMAP_MAX_IMAGES]:
        urls.append((f"{base}image.html?id={quote(iid, safe='')}", d or day))
    out = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for loc, last in urls:
        out.append(f"<url><loc>{escape(loc)}</loc><lastmod>{last}</lastmod></url>")
    out += ["</urlset>", ""]
    return "\n".join(out)


# --------------------------------------------------------------------- html meta

OG_RE = re.compile(r"<!--seo:start-->.*?<!--seo:end-->", re.S)
PAGES = {"index.html": ("Mars Diary: plain-English search of Mars rover images", ""),
         "about.html": ("About Mars Diary", "about.html"),
         "map.html": ("Map of where on Mars each photo was taken | Mars Diary", "map.html"),
         "globe.html": ("Mars globe: where on Mars each photo was taken | Mars Diary", "globe.html"),
         "missions.html": ("Future Mars missions | Mars Diary", "missions.html"),
         "timelapse.html": ("Timelapse: rover's-eye drives | Mars Diary", "timelapse.html"),
         "detective.html": ("Citizen Mars Detective: Grok's oddest Mars photos | Mars Diary", "detective.html"),
         "window.html": ("Live Mars Window: what is outside the rover right now | Mars Diary", "window.html"),
         "soundscape.html": ("Mars Soundscape | Mars Diary", "soundscape.html"),
         "rovers.html": ("Meet the rovers: 3D Perseverance and Curiosity | Mars Diary", "rovers.html"),
         "image.html": ("Mars rover image | Mars Diary", "image.html")}


def seo_block(page: str, site: dict) -> str:
    base = site["base_url"]
    title, path = PAGES[page]
    url = base + path
    desc = escape(site["description"], {'"': "&quot;"})
    return ("<!--seo:start-->\n"
            f'  <link rel="canonical" href="{url}">\n'
            f'  <meta property="og:type" content="website">\n'
            f'  <meta property="og:site_name" content="{escape(site["title"])}">\n'
            f'  <meta property="og:title" content="{escape(title)}">\n'
            f'  <meta property="og:description" content="{desc}">\n'
            f'  <meta property="og:url" content="{url}">\n'
            f'  <meta property="og:image" content="{base}assets/og.png">\n'
            f'  <meta name="twitter:card" content="summary_large_image">\n'
            f'  <link rel="alternate" type="application/rss+xml" title="{escape(site["title"])}" href="feed.xml">\n'
            "  <!--seo:end-->")


def stamp_html(root: Path, site: dict) -> None:
    for page in PAGES:
        p = Path(root) / page
        if not p.exists():
            continue
        text = p.read_text(encoding="utf-8")
        new = OG_RE.sub(lambda _m: seo_block(page, site), text)
        if new != text:
            p.write_text(new, encoding="utf-8")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", default=str(ROOT))
    a = ap.parse_args(argv)
    m = build(Path(a.root))
    print(f"indexed {m['total_images']} images ({m['described_images']} described) "
          f"across {sum(len(r['sols']) for r in m['rovers'].values())} sols")


if __name__ == "__main__":
    main()
