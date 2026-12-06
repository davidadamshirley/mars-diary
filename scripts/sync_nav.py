#!/usr/bin/env python3
"""Write the one shared site navigation into every page (root *.html, plan/*.html, science/*.html and diary/*.html).

The nav list lives here, once. Run after adding a page or changing the list:

    python3 scripts/sync_nav.py            # rewrite pages in place
    python3 scripts/sync_nav.py --check    # exit 1 if any page is out of date (used by tests/test_nav.py)

To add a page: append it to NAV below, create the .html file, run this script. Styles are in assets/nav.css and
the hamburger toggle in assets/nav.js; both are linked from every page by this script.
"""
from __future__ import annotations

import argparse
import posixpath
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# (label, target page relative to the site root)
NAV = [
    ("Diary", "diary/index.html"),
    ("Map", "map.html"),
    ("Globe", "globe.html"),
    ("Timelapse", "timelapse.html"),
    ("Missions", "missions.html"),
    ("Detective", "detective.html"),
    ("Window", "window.html"),
    ("Listen", "soundscape.html"),
    ("Rovers", "rovers.html"),
    ("Plan", "plan/index.html"),
    ("Science", "science/index.html"),
    ("About", "about.html"),
    ("RSS", "feed.xml"),
]
# Pages that highlight a different nav item than their own file name (image pages belong to no item).
CURRENT_OVERRIDE = {"index.html": None, "image.html": None, "plan/base.html": "plan/index.html", "plan/landing.html": "plan/index.html", "plan/trip.html": "plan/index.html",
                    **{f"science/{n}.html": "science/index.html" for n in ("clock", "weather", "traverse", "cameras", "seasons", "citizen")}}

HEADER_RE = re.compile(r'(<header class="(?:site-header[^"]*|bar)"[^>]*>)(.*?)(</header>)', re.S)
NAV_PART_RE = re.compile(r'\s*<button class="nav-toggle".*?</button>|\s*<nav\b.*?</nav>|\s*<a class="navlink"[^>]*>.*?</a>', re.S)
CSS_LINK_RE = re.compile(r'(?P<ind>[ \t]*)<link rel="stylesheet" href="(?P<pre>(?:\.\./)?)assets/(?:style|window)\.css">\n')


def pages() -> list[Path]:
    return sorted(ROOT.glob("*.html")) + sorted((ROOT / "plan").glob("*.html")) + sorted((ROOT / "science").glob("*.html")) + sorted((ROOT / "diary").glob("*.html"))


def nav_html(rel: str, indent: str) -> str:
    here = posixpath.dirname(rel) or "."
    current = CURRENT_OVERRIDE.get(rel, rel)
    if rel.startswith("diary/"):          # every dated entry highlights Diary
        current = "diary/index.html"
    links = []
    for label, target in NAV:
        href = posixpath.relpath(target, here)
        cur = ' aria-current="page"' if target == current else ""
        links.append(f'<a href="{href}"{cur}>{label}</a>')
    toggle = (f'{indent}<button class="nav-toggle" type="button" aria-expanded="false" aria-controls="site-nav" aria-label="Open menu">'
              '<span class="bar-line"></span><span class="bar-line"></span><span class="bar-line"></span></button>')
    return f'\n{toggle}\n{indent}<nav id="site-nav" aria-label="Main">{"".join(links)}</nav>\n  '


def sync_text(rel: str, text: str) -> str:
    m = HEADER_RE.search(text)
    if not m:
        raise SystemExit(f"{rel}: no <header class=\"site-header|bar\"> found")
    inner = NAV_PART_RE.sub("", m.group(2)).rstrip()
    indent = "    " if 'class="bar"' in m.group(1) else "    "
    if 'class="bar"' in m.group(1):
        indent = "      "
    new_header = m.group(1) + inner + nav_html(rel, indent) + ("  " if 'class="bar"' in m.group(1) else "") + m.group(3)
    text = text[:m.start()] + new_header + text[m.end():]
    # head: nav.css + nav.js right after the page's main stylesheet (idempotent)
    pre = "../" if "/" in rel else ""
    if "assets/nav.css" not in text:
        def add(mm):
            ind = mm.group("ind")
            return mm.group(0) + f'{ind}<link rel="stylesheet" href="{pre}assets/nav.css">\n{ind}<script src="{pre}assets/nav.js" defer></script>\n'
        text, n = CSS_LINK_RE.subn(add, text, count=1)
        if not n:
            raise SystemExit(f"{rel}: could not find the main stylesheet link")
    return text


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true", help="do not write; exit 1 if any page would change")
    a = ap.parse_args(argv)
    stale = []
    for p in pages():
        rel = p.relative_to(ROOT).as_posix()
        old = p.read_text(encoding="utf-8")
        new = sync_text(rel, old)
        if new != old:
            stale.append(rel)
            if not a.check:
                p.write_text(new, encoding="utf-8")
    if a.check:
        for rel in stale:
            print(f"out of date: {rel}", file=sys.stderr)
        return 1 if stale else 0
    print(f"updated {len(stale)} page(s)" if stale else "all pages already up to date")
    return 0


if __name__ == "__main__":
    sys.exit(main())
