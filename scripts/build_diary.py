#!/usr/bin/env python3
"""Static daily diary: one page per Earth (UTC) date that has rover data, plus an index with the archive.

    diary/index.html          latest entry on top, then the archive (calendar + list)
    diary/YYYY-MM-DD.html     one permalink per date, with previous / next entry buttons

Every sentence of rover text on these pages is Grok's own words from `data/sols/**` (per-image descriptions, the
per-sol summary, or the optional per-sol `diary` entry), shown verbatim and labelled. Text marked `sample` (demo
placeholders) is never shown as a write-up. Headlines, counts, distances and weather are computed from data only.
Run by build_index.build(); `python3 scripts/build_diary.py` rebuilds on its own. Idempotent.
"""
from __future__ import annotations

import argparse
import html
import re
import sys
from collections import Counter
from datetime import date, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import sync_nav  # noqa: E402
from mdlib import diary_extras  # noqa: E402
from mdlib.cameras import ROVERS, camera_long_name  # noqa: E402
from mdlib.common import ROOT, iter_sol_docs  # noqa: E402

DIARY_DIR = "diary"
DATE_FILE = re.compile(r"^\d{4}-\d{2}-\d{2}\.html$")
TOP_IMAGES = 6
UNDESCRIBED_IMAGES = 4
TOP_TAGS = 8
WRITTEN_BY = "Written by Grok from NASA raw images"
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
NASA_UPDATES = {"curiosity": ("Curiosity team updates", "https://science.nasa.gov/mission/msl-curiosity/science-updates/"),
                "perseverance": ("Perseverance team updates", "https://science.nasa.gov/mission/mars-2020-perseverance/science-updates/")}
HOME_RE = re.compile(r"<!--diary:start-->.*?<!--diary:end-->", re.S)

esc = html.escape


# ------------------------------------------------------------------ data

def is_ai(d: dict | None) -> bool:
    return bool(d) and d.get("source") == "ai" and bool(d.get("text"))


def long_date(d: str) -> str:
    y, m, dd = (int(x) for x in d.split("-"))
    return f"{dd} {MONTHS[m - 1]} {y}"


def weekday(d: str) -> str:
    return DAYS[date.fromisoformat(d).weekday()]


def collect(root: Path) -> dict[str, list[dict]]:
    """date -> sol docs (images present, dated), ordered by rover then sol."""
    by: dict[str, list[dict]] = {}
    for doc in iter_sol_docs(root):
        if doc.get("earth_date") and doc.get("images") and doc["rover"] in ROVERS:
            by.setdefault(doc["earth_date"], []).append(doc)
    for docs in by.values():
        docs.sort(key=lambda d: (list(ROVERS).index(d["rover"]), d["sol"]))
    return dict(sorted(by.items()))


def pick_images(doc: dict) -> tuple[list[dict], bool]:
    """Best images for a sol. Grok-described ones only when there are any: good quality first, then the highest oddity
    score, then camera variety. Returns (images, all_described)."""
    ai = [i for i in doc["images"] if is_ai(i.get("description"))]
    pool, described = (ai, True) if ai else (doc["images"], False)

    def rank(i):
        d = i.get("description") or {}
        odd = d.get("oddity_score") if isinstance(d.get("oddity_score"), int) else -1
        return (d.get("quality", "ok") != "ok", -odd, i["id"])

    ordered = sorted(pool, key=rank)
    limit = TOP_IMAGES if described else UNDESCRIBED_IMAGES
    chosen, cams = [], set()
    for i in ordered:
        if i["camera"] not in cams and len(chosen) < limit:
            chosen.append(i)
            cams.add(i["camera"])
    for i in ordered:
        if i not in chosen and len(chosen) < limit:
            chosen.append(i)
    return chosen, described


def sol_block(doc: dict) -> dict:
    ai_imgs = [i for i in doc["images"] if is_ai(i.get("description"))]
    lead = doc.get("diary") if is_ai(doc.get("diary")) else (doc.get("summary") if is_ai(doc.get("summary")) else None)
    tags = Counter(t for i in ai_imgs for t in i["description"].get("tags", []))
    shown, described = pick_images(doc)
    return {"doc": doc, "rover": doc["rover"], "sol": doc["sol"], "lead": lead,
            "lead_kind": "diary" if lead is doc.get("diary") and lead else "summary",
            "ai_count": len(ai_imgs), "total": len(doc["images"]),
            "sample_count": sum(1 for i in doc["images"] if (i.get("description") or {}).get("source") == "sample"),
            "cameras": sorted({i["camera"] for i in doc["images"]}),
            "tags": [t for t, _ in sorted(tags.items(), key=lambda kv: (-kv[1], kv[0]))[:TOP_TAGS]],
            "images": shown, "images_described": described}


def entry_for(day: str, docs: list[dict]) -> dict:
    blocks = [sol_block(d) for d in docs]
    names = [f"{ROVERS[b['rover']]['name']} sol {b['sol']}" for b in blocks]
    grok_headline = next((b["lead"].get("headline") for b in blocks if b["lead"] and b["lead_kind"] == "diary" and b["lead"].get("headline")), None)
    tags = Counter(t for b in blocks for t in b["tags"])
    return {"date": day, "blocks": blocks, "headline": grok_headline or " and ".join(names),
            "headline_by_grok": bool(grok_headline), "total": sum(b["total"] for b in blocks), "ai": sum(b["ai_count"] for b in blocks),
            "sample": sum(b["sample_count"] for b in blocks), "cameras": len({c for b in blocks for c in b["cameras"]}),
            "tags": [t for t, _ in sorted(tags.items(), key=lambda kv: (-kv[1], kv[0]))[:TOP_TAGS]]}


# ------------------------------------------------------------------ html pieces

def plural(n: int, word: str) -> str:
    return f"{n} {word}" + ("" if n == 1 else "s")


def num(v, nd=1):
    return f"{v:,.{nd}f}"


def distance_html(b: dict, extras: dict) -> str:
    t = (extras.get("traverse") or {}).get(b["rover"])
    if not t:
        return ""
    name = ROVERS[b["rover"]]["name"]
    row = (t.get("per_sol") or {}).get(str(b["sol"]))
    src = '<a href="https://science.nasa.gov/mission/msl-curiosity/where-is-curiosity/" rel="noopener">NASA waypoint data</a>' if b["rover"] == "curiosity" \
        else '<a href="https://science.nasa.gov/mission/mars-2020-perseverance/where-is-perseverance/" rel="noopener">NASA waypoint data</a>'
    total = f" NASA's running total is {num(t['total_km'], 2)} km as of sol {t['last_sol']}." if t.get("total_km") else ""
    if b["sol"] > t["last_sol"]:
        return (f'<p><span class="tag stale">Not published yet</span> {name} distance for sol {b["sol"]}: NASA\'s public waypoint file '
                f'currently ends at sol {t["last_sol"]}.{total} We do not estimate it.</p>')
    if row and row["dist_m"] > 0:
        return (f'<p><span class="tag measured">Measured</span> {name} drove <strong>{num(row["dist_m"])} m</strong> '
                f'({num(row["dist_m"] * 3.28084, 0)} ft) on sol {b["sol"]}, from the {src}.{total}</p>')
    return (f'<p><span class="tag measured">Measured</span> NASA\'s waypoint file lists no drive for {name} on sol {b["sol"]} ({src}).{total}</p>')


def weather_html(b: dict, extras: dict) -> str:
    if b["rover"] == "perseverance":
        return ('<p><span class="tag stale">No data</span> NASA\'s public Perseverance weather feed (MEDA) stopped updating in April 2024; '
                'its last entry is sol 1133. There is no published reading for this sol. '
                '<a href="../science/weather.html">Rover weather</a></p>')
    w = (extras.get("weather") or {}).get("curiosity")
    if not w:
        return ""
    row = (w.get("sols") or {}).get(str(b["sol"]))
    if row and (row.get("max") is not None or row.get("min") is not None or row.get("pressure") is not None):
        bits = []
        if row.get("max") is not None:
            bits.append(f"high {num(row['max'], 0)} °C")
        if row.get("min") is not None:
            bits.append(f"low {num(row['min'], 0)} °C")
        if row.get("pressure") is not None:
            bits.append(f"pressure {num(row['pressure'], 0)} Pa")
        return (f'<p><span class="tag measured">Measured</span> Curiosity REMS, sol {b["sol"]} ({long_date(row["date"])}): {", ".join(bits)}. '
                'Air temperature and pressure at Gale crater, as published by NASA. <a href="../science/weather.html">Rover weather</a></p>')
    gap = b["sol"] - w["latest_sol"]
    return (f'<p><span class="tag stale">Delayed</span> NASA has not published a Curiosity weather reading for sol {b["sol"]} yet. '
            f'The latest it has published is sol {w["latest_sol"]} ({long_date(w["latest_date"])}, {plural(gap, "sol")} earlier). '
            '<a href="../science/weather.html">Rover weather</a></p>')


def gallery_html(b: dict) -> str:
    out = ['<ul class="gal">']
    for n, i in enumerate(b["images"]):
        d = i.get("description") or {}
        ai = is_ai(d)
        cam = camera_long_name(i["camera"])
        src = i.get("image") if n == 0 and ai else i["thumb"]
        alt = d["text"] if ai else f"{cam} raw image"
        tags = ""
        if ai and d.get("quality", "ok") != "ok":
            tags += f'<span class="tag stale">{esc(d["quality"])}</span>'
        if ai and isinstance(d.get("oddity_score"), int):
            tags += f'<span class="tag static">Grok oddity score {d["oddity_score"]}/10</span>'
        cap = (f'<p>{esc(d["text"])}</p>' if ai else '<p class="muted">No Grok description yet.</p>')
        reason = f'<p class="small muted">{esc(d["oddity_reason"])}</p>' if ai and d.get("oddity_reason") and isinstance(d.get("oddity_score"), int) else ""
        out.append(
            f'<li class="{"wide" if n == 0 and ai else ""}"><figure>'
            f'<a class="ph" href="../image.html?id={esc(i["id"], quote=True)}"><img src="{esc(src, quote=True)}" alt="{esc(alt, quote=True)}" '
            f'loading="{"eager" if n == 0 else "lazy"}" decoding="async" referrerpolicy="no-referrer"></a>'
            f'<figcaption><p class="cam">{esc(cam)}</p>{cap}{reason}{tags}</figcaption></figure></li>')
    out.append("</ul>")
    return "".join(out)


def block_html(b: dict, extras: dict, h: str = "h2") -> str:
    rover = ROVERS[b["rover"]]
    sid = f'{b["rover"]}-{b["sol"]}'
    parts = [f'<article class="sol" id="{sid}" aria-labelledby="{sid}-h">',
             f'<{h} id="{sid}-h">{esc(rover["name"])} · sol {b["sol"]}</{h}>',
             f'<p class="meta-line">{esc(rover["mission"])} · {plural(b["total"], "image")} in the archive · {plural(len(b["cameras"]), "camera")} · '
             f'<a href="../index.html?rover={b["rover"]}&amp;sol={b["sol"]}">browse all photos from this sol</a></p>']
    lead = b["lead"]
    if lead:
        when = (lead.get("generated_at") or "")[:10]
        parts.append(f'<div class="writeup"><p>{esc(lead["text"])}</p><p class="by"><span class="tag grok">{WRITTEN_BY}</span>'
                     + (f' <span class="small muted">{esc(when)}</span>' if when else "") + "</p></div>")
    elif b["ai_count"]:
        parts.append(f'<p class="notice">Grok has described {b["ai_count"]} of this sol\'s images but has not written a summary of the sol yet. '
                     'Its descriptions are below.</p>')
    else:
        extra = (f' {b["sample_count"]} image{"s" if b["sample_count"] != 1 else ""} only ha{"ve" if b["sample_count"] != 1 else "s"} '
                 'demo placeholder text, which is not shown here.') if b["sample_count"] else ""
        parts.append(f'<p class="notice">Grok has not described this sol\'s images yet, so there is no write-up.{extra} '
                     'The pictures below are NASA raw images.</p>')
    if b["tags"]:
        parts.append('<p class="tags"><span class="small muted">Tags from Grok:</span> ' + "".join(f'<span class="chip">{esc(t)}</span>' for t in b["tags"]) + "</p>")
    parts.append(gallery_html(b))
    facts = distance_html(b, extras) + weather_html(b, extras)
    if facts:
        parts.append(f'<div class="facts"><h3>Distance and weather</h3>{facts}</div>')
    parts.append("</article>")
    return "\n".join(parts)


def nasa_html(entry: dict, extras: dict) -> str:
    items, seen = [], set()
    for b in entry["blocks"]:
        for post in diary_extras.blogs_for(extras, b["rover"], b["sol"]):
            if post["url"] not in seen:
                seen.add(post["url"])
                items.append(f'<li><a href="{esc(post["url"], quote=True)}" rel="noopener">{esc(post["title"])}</a> '
                             f'<span class="small muted">NASA team blog, {long_date(post["date"])}, covers sols {post["sol_min"]}–{post["sol_max"]}, '
                             f'matched to {esc(ROVERS[b["rover"]]["name"])} sol {b["sol"]}</span></li>')
    matched = "<ul class=\"links\">" + "".join(items) + "</ul>" if items else \
        '<p class="small muted">No NASA team blog post naming these sols was found in NASA\'s blog index. Posts are matched only when their title gives a range of sols that includes the sol.</p>'
    rovers = []
    for b in entry["blocks"]:
        if b["rover"] not in rovers:
            rovers.append(b["rover"])
    gen = "".join(f'<li><a href="{NASA_UPDATES[r][1]}" rel="noopener">NASA: {NASA_UPDATES[r][0]}</a></li>' for r in rovers)
    return (f'<section class="nasa" aria-labelledby="nasa-h"><h2 id="nasa-h">From NASA</h2>{matched}'
            f'<p class="small muted">All team updates, not specific to this date:</p><ul class="links">{gen}</ul></section>')


def sources_html(entry: dict, extras: dict) -> str:
    credits = []
    for b in entry["blocks"]:
        for i in b["images"]:
            c = i.get("credit")
            if c and c not in credits:
                credits.append(c)
    li = ['<li>Raw images and camera data: NASA/JPL-Caltech' + (" (" + esc("; ".join(credits)) + ")" if credits else "") +
          '. Raw images are unprocessed. Mars Diary keeps a sample of up to four images per camera per sol, not every image NASA published.</li>',
          f'<li>{WRITTEN_BY}: per-image descriptions, sol summaries and tags are Grok output, shown word for word. They are one model\'s reading of one JPEG, not NASA text and not a scientific finding.</li>']
    if any(distance_html(b, extras) for b in entry["blocks"]):
        li.append('<li>Distance driven: NASA/JPL-Caltech MMGIS rover waypoint files (<code>dist_m</code> per drive waypoint, summed per sol).</li>')
    if any(b["rover"] == "curiosity" for b in entry["blocks"]) and (extras.get("weather") or {}).get("curiosity"):
        li.append('<li>Weather: NASA/JPL-Caltech and CAB (CSIC-INTA) Curiosity REMS outreach feed, with the date of the reading.</li>')
    li.append('<li>Dates are UTC, matching NASA raw-image timestamps. Mission sols are NASA\'s own numbering for each rover, so the two rovers are on different sols on the same date.</li>')
    return '<section class="sources"><h2>Sources and credit</h2><ol>' + "".join(li) + "</ol></section>"


def stats_html(entry: dict) -> str:
    sol_chips = "".join(f'<a class="chip big" href="#{b["rover"]}-{b["sol"]}">{esc(ROVERS[b["rover"]]["name"])} sol {b["sol"]}</a>' for b in entry["blocks"])
    stats = (f'<dl class="stats"><div><dt>Images</dt><dd>{entry["total"]}</dd></div><div><dt>Cameras</dt><dd>{entry["cameras"]}</dd></div>'
             f'<div><dt>Described by Grok</dt><dd>{entry["ai"]}</dd></div></dl>')
    tags = ('<p class="tags"><span class="small muted">Grok\'s tags for the day:</span> ' + "".join(f'<span class="chip">{esc(t)}</span>' for t in entry["tags"]) + "</p>") if entry["tags"] else ""
    return f'<p class="rover-chips">{sol_chips}</p>{stats}{tags}'


def pn_html(day: str, days: list[str]) -> str:
    i = days.index(day)
    prev = days[i - 1] if i > 0 else None
    nxt = days[i + 1] if i + 1 < len(days) else None

    def link(d, cls, label):
        if not d:
            return f'<span class="pn {cls} off" aria-hidden="true"></span>'
        arrow = f"\u2190 {label}" if cls == "prev" else f"{label} \u2192"
        return f'<a class="pn {cls}" href="{d}.html" rel="{cls}"><span class="small">{arrow}</span><strong>{long_date(d)}</strong></a>'

    return (f'<nav class="pn-row" aria-label="Previous and next entry">{link(prev, "prev", "Previous entry")}'
            f'<a class="pn mid" href="index.html#archive"><span class="small">All entries</span><strong>Archive</strong></a>{link(nxt, "next", "Next entry")}</nav>')


def entry_body(entry: dict, extras: dict, days: list[str], *, top: str = "h1") -> str:
    sub = "h2" if top == "h1" else "h3"
    h = [f'<p class="kicker">{weekday(entry["date"])} {long_date(entry["date"])} (UTC)</p>', f'<{top} class="headline">{esc(entry["headline"])}</{top}>']
    if entry["headline_by_grok"]:
        h.append('<p class="by"><span class="tag grok">Headline by Grok</span></p>')
    h.append(stats_html(entry))
    blocks = "\n".join(block_html(b, extras, sub) for b in entry["blocks"])
    return "\n".join(h) + "\n" + blocks + "\n" + nasa_html(entry, extras)


HEAD = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{title}</title>
  <meta name="description" content="{desc}">
  <meta name="theme-color" content="#000000">
  <link rel="icon" href="../assets/favicon.svg" type="image/svg+xml">
  <link rel="canonical" href="{url}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="{site}">
  <meta property="og:title" content="{title}">
  <meta property="og:description" content="{desc}">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{base}assets/og.png">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="alternate" type="application/rss+xml" title="{site}" href="../feed.xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow:wght@300;400;500&family=Barlow+Condensed:wght@300;400;500&display=swap">
  <link rel="stylesheet" href="../assets/style.css">
  <link rel="stylesheet" href="../assets/diary/diary.css">
  <script>document.documentElement.className="js"</script>
</head>
<body class="dy">
  <a class="skip" href="#main">Skip to content</a>
  <header class="site-header solid">
    <a class="brand" href="../index.html" aria-label="Mars Diary home">
      <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true"><circle cx="16" cy="16" r="14" fill="none" stroke="#fff" stroke-width="1.2"/><path d="M5 20c6-3 10 2 22-3" fill="none" stroke="#fff" stroke-width="1.2"/></svg>
      <span>Mars Diary</span>
    </a>
  </header>

  <main id="main" tabindex="-1">
{body}
  </main>

  <footer class="site-footer">
    <p>Mars Diary · Built by David Adam Shirley (<a href="https://x.com/xdas83" rel="noopener">@xdas83</a>) · <a href="https://github.com/davidadamshirley/mars-diary" rel="noopener">Open source (MIT)</a> · not affiliated with NASA</p>
    <p class="fine">Images: NASA/JPL-Caltech, raw and unprocessed. Descriptions and summaries written by Grok from NASA raw images; they are not NASA text. <a href="index.html">Diary</a> · <a href="../about.html">About</a> · <a href="../feed.xml">RSS</a></p>
  </footer>
</body>
</html>
"""


def page(rel: str, *, title: str, desc: str, body: str, site: dict) -> str:
    base = site["base_url"]
    html_ = HEAD.format(title=esc(title), desc=esc(desc, quote=True), url=esc(base + rel, quote=True), site=esc(site["title"]), base=esc(base, quote=True), body=body)
    return sync_nav.sync_text(rel, html_)


def describe(entry: dict) -> str:
    who = ", ".join(f"{ROVERS[b['rover']]['name']} sol {b['sol']}" for b in entry["blocks"])
    return (f"Mars Diary entry for {long_date(entry['date'])} (UTC): {who}. {entry['total']} NASA raw images, {entry['ai']} described by Grok. "
            "Images NASA/JPL-Caltech.")


def entry_page(entry: dict, extras: dict, days: list[str], site: dict) -> str:
    rel = f"{DIARY_DIR}/{entry['date']}.html"
    body = (f'    <p class="crumb"><a href="index.html">Diary</a> / {esc(entry["date"])}</p>\n    {pn_html(entry["date"], days)}\n    <div class="entry">\n{entry_body(entry, extras, days)}\n    </div>\n'
            f'    {pn_html(entry["date"], days)}\n    {sources_html(entry, extras)}')
    return page(rel, title=f"{entry['headline']} · {long_date(entry['date'])} | Mars Diary", desc=describe(entry), body=body, site=site)


def calendar_html(year: int, month: int, have: dict[str, dict]) -> str:
    first = date(year, month, 1)
    nd = (date(year + (month == 12), month % 12 + 1, 1) - first).days
    out = [f'<div class="cal" role="group" aria-label="{MONTHS[month - 1]} {year}"><h3>{MONTHS[month - 1]} {year}</h3>',
           '<ol class="cal-grid">'] + [f'<li class="dow" aria-hidden="true">{d[:2]}</li>' for d in DAYS]
    out += ['<li class="pad" aria-hidden="true"></li>'] * first.weekday()
    for dd in range(1, nd + 1):
        key = f"{year:04d}-{month:02d}-{dd:02d}"
        if key in have:
            lab = f"{long_date(key)}: {have[key]['headline']}"
            out.append(f'<li><a class="has" href="{key}.html" aria-label="{esc(lab, quote=True)}">{dd}</a></li>')
        else:
            out.append(f'<li><span class="none">{dd}</span></li>')
    out.append("</ol></div>")
    return "".join(out)


def archive_html(entries: list[dict]) -> str:
    have = {e["date"]: e for e in entries}
    months = sorted({e["date"][:7] for e in entries}, reverse=True)
    cals = "".join(calendar_html(int(m[:4]), int(m[5:]), have) for m in months)
    rows = "".join(
        f'<li><a href="{e["date"]}.html"><span class="d">{long_date(e["date"])}</span><span class="h">{esc(e["headline"])}</span>'
        f'<span class="n">{e["total"]} images · {e["ai"]} described by Grok</span></a></li>' for e in reversed(entries))
    return (f'<section id="archive" class="archive" aria-labelledby="archive-h"><h2 id="archive-h">Archive</h2>'
            f'<p class="small muted">One entry for each UTC date with rover images in the archive. Dates without a link have no images yet.</p>'
            f'<div class="cals">{cals}</div><h3>All entries</h3><ol class="entries">{rows}</ol></section>')


def index_page(entries: list[dict], extras: dict, site: dict) -> str:
    days = [e["date"] for e in entries]
    latest = entries[-1]
    body = ('    <p class="crumb">Diary</p>\n    <h1 class="page-title">Daily diary</h1>\n'
            '    <p class="lede">One entry for each Earth (UTC) date: what each rover sent back, in Grok\'s words, with the best pictures, '
            'the distance driven and weather when NASA has published them, and links to NASA\'s own rover blogs. '
            '<a href="#archive">Jump to the archive</a>.</p>\n'
            f'    <p class="latest-flag"><span class="tag static">Latest entry</span> <a href="{latest["date"]}.html">Permalink for {long_date(latest["date"])}</a></p>\n'
            f'    {pn_html(latest["date"], days)}\n'
            f'    <div class="entry">\n{entry_body(latest, extras, days, top="h2")}\n    </div>\n'
            f'    {archive_html(entries)}\n    {sources_html(latest, extras)}')
    return page(f"{DIARY_DIR}/index.html", title="Mars Diary: daily entries from the Mars rovers", desc=(
        "A daily Mars Diary entry for each Earth date: Perseverance and Curiosity raw images, Grok's descriptions, distance driven, weather and NASA team blog links."),
        body=body, site=site)


def home_block(entries: list[dict]) -> str:
    if not entries:
        return "<!--diary:start--><!--diary:end-->"
    e = entries[-1]
    who = " · ".join(f"{ROVERS[b['rover']]['name']} sol {b['sol']}" for b in e["blocks"])
    return ('<!--diary:start-->\n  <section class="today" aria-labelledby="today-h">\n'
            '    <p class="eyebrow">Latest diary entry</p>\n'
            f'    <h2 id="today-h"><a href="diary/{e["date"]}.html">{long_date(e["date"])}</a></h2>\n'
            f'    <p class="today-who">{esc(who)} · {e["total"]} images · {e["ai"]} described by Grok</p>\n'
            '    <p class="today-links"><a class="btn" href="diary/index.html">Read the latest entry</a> <a class="btn ghost" href="diary/index.html#archive">Archive</a></p>\n'
            '  </section>\n  <!--diary:end-->')


def write_if_changed(path: Path, text: str) -> bool:
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return True


def build(root: Path, *, site: dict | None = None, extras: dict | None = None) -> list[dict]:
    root = Path(root)
    if site is None:
        import build_index
        site = build_index.load_site(root)
    extras = diary_extras.load(root) if extras is None else extras
    by = collect(root)
    entries = [entry_for(d, docs) for d, docs in by.items()]
    out = root / DIARY_DIR
    keep = set()
    days = [e["date"] for e in entries]
    for e in entries:
        keep.add(f"{e['date']}.html")
        write_if_changed(out / f"{e['date']}.html", entry_page(e, extras, days, site))
    if entries:
        write_if_changed(out / "index.html", index_page(entries, extras, site))
    if out.exists():  # drop pages for dates that no longer have data; never touch other files
        for p in out.glob("*.html"):
            if DATE_FILE.match(p.name) and p.name not in keep:
                p.unlink()
    home = root / "index.html"
    if home.exists():
        t = home.read_text(encoding="utf-8")
        new = HOME_RE.sub(lambda _m: home_block(entries), t)
        if new != t:
            home.write_text(new, encoding="utf-8")
    return entries


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", default=str(ROOT))
    ap.add_argument("--refresh", action="store_true", help="also download distance, weather and blog data first")
    a = ap.parse_args(argv)
    if a.refresh:
        diary_extras.refresh(Path(a.root))
    entries = build(Path(a.root))
    print(f"diary: {len(entries)} entries" + (f", newest {entries[-1]['date']}" if entries else ""))


if __name__ == "__main__":
    main()
