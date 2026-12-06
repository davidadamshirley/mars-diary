#!/usr/bin/env python3
"""Write the one shared site navigation and footer into every page (root *.html, plan/*.html, science/*.html and diary/*.html).

The nav list lives here, once. Run after adding a page or changing the list:

    python3 scripts/sync_nav.py            # rewrite pages in place
    python3 scripts/sync_nav.py --check    # exit 1 if any page is out of date (used by tests/test_nav.py)

To add a page: append it to NAV below, create the .html file, run this script. Styles are in assets/nav.css and
the hamburger toggle and dropdowns in assets/nav.js; both are linked from every page by this script.

The same NAV list also drives the homepage section badges (the pill row directly under the hero photo on
index.html). New nav destinations appear there automatically. Optional category/icon overrides live in
BADGE_CATEGORY and BADGE_ICONS; otherwise they are inferred from the label and path. Badge styles are in
assets/style.css (.menu-badges).
"""
from __future__ import annotations

import argparse
import posixpath
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# The nav. Each entry is (label, target) for a plain link, or (label, [children]) for a dropdown group; a child is
# (label, target) or (label, target, badge_label). Targets are page paths relative to the site root.
# A child with a badge_label gets a homepage badge (its own label if the badge_label is the empty string "").
# Group hubs (Science hub, Plan hub) are listed as the first child so every page stays reachable without JavaScript.
NAV = [
    ("Diary", "diary/index.html"),
    ("Explore", [
        ("Map", "map.html", ""),
        ("Globe", "globe.html", ""),
        ("Timelapse", "timelapse.html", ""),
        ("Rovers", "rovers.html", ""),
        ("Live window", "window.html", "Window"),
        ("Listen", "soundscape.html", ""),
    ]),
    ("Missions", "missions.html"),
    ("Community", [
        ("Detective", "detective.html", ""),
        ("Name that rock", "rocks.html", "Rocks"),
        ("Citizen science", "science/citizen.html", ""),
    ]),
    ("Science", [
        ("Science hub", "science/index.html", "Science"),
        ("Mars clock", "science/clock.html"),
        ("Rover weather", "science/weather.html"),
        ("Distance and climb", "science/traverse.html"),
        ("Camera guide", "science/cameras.html"),
        ("Dust and seasons", "science/seasons.html"),
    ]),
    ("Plan", [
        ("Plan hub", "plan/index.html", "Plan"),
        ("Landing scout", "plan/landing.html"),
        ("Base planner", "plan/base.html"),
        ("Trip planner", "plan/trip.html"),
    ]),
    ("About", "about.html"),
]
# Pages that highlight a different nav item than their own file name (image pages belong to no item).
CURRENT_OVERRIDE = {"index.html": None, "image.html": None}
# Footer-only links (not in the main nav).
FOOTER_LINKS = [("Diary", "diary/index.html"), ("Science", "science/index.html"), ("About", "about.html"), ("RSS", "feed.xml")]


def nav_items():
    """Flat list of (group label or None, label, target, badge_label or None) in nav order."""
    out = []
    for entry in NAV:
        if isinstance(entry[1], str):
            out.append((None, entry[0], entry[1], entry[0]))
        else:
            for ch in entry[1]:
                badge = None if len(ch) < 3 else (ch[2] or ch[0])
                out.append((entry[0], ch[0], ch[1], badge))
    return out


def nav_targets() -> list[str]:
    return [t for _, _, t, _ in nav_items()]


def badge_items():
    """(badge label, target) for each destination that has a homepage badge, in nav order."""
    return [(b, t) for _, _, t, b in nav_items() if b]


# Homepage badge category by target path. Missing entries are inferred by badge_category().
BADGE_CATEGORY = {
    "diary/index.html": "diary",
    "map.html": "explore", "globe.html": "explore", "timelapse.html": "explore", "rovers.html": "explore", "window.html": "explore",
    "missions.html": "missions",
    "detective.html": "community", "rocks.html": "community", "science/citizen.html": "community",
    "soundscape.html": "listen",
    "plan/index.html": "plan",
    "science/index.html": "science",
    "about.html": "about", "feed.xml": "about",
}

# 24x24 stroke fragments (viewBox 0 0 24 24). Keyed by a short icon id from badge_icon_key().
BADGE_ICONS = {
    "diary": '<path d="M7 3.5h10A1.5 1.5 0 0 1 18.5 5v14a1.5 1.5 0 0 1-1.5 1.5H8A2.5 2.5 0 0 1 5.5 18V5A1.5 1.5 0 0 1 7 3.5z"/><path d="M9 7.5h6M9 11.5h6M9 15.5h4"/>',
    "map": '<path d="M4.5 7 9 4.5l6 2.5 4.5-2.5v13L15 20l-6-2.5-4.5 2.5z"/><path d="M9 4.5v13M15 7v13"/>',
    "globe": '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.6 2.8 3.8 5.5 3.8 8S14.6 17.2 12 20c-2.6-2.8-3.8-5.5-3.8-8S9.4 6.8 12 4z"/>',
    "timelapse": '<circle cx="12" cy="12" r="8"/><path d="M12 8v4.3l3.2 1.9"/>',
    "missions": '<path d="M12 3c3 2.2 5 6 5 10.5 0 0-2.2-.6-5-2.3C9.2 13 7 13.5 7 13.5 7 9 9 5.2 12 3z"/><path d="M10.2 14.2 7 21l3.2-1.4L12 21l1.8-1.4L17 21l-3.2-6.8"/>',
    "detective": '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
    "window": '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M3.5 10.5h17M12 10.5V19"/>',
    "listen": '<path d="M4.5 10h2.2L10 6.5v11L6.7 14H4.5z"/><path d="M14.2 9a3.6 3.6 0 0 1 0 6M16.8 6.4a6.6 6.6 0 0 1 0 11.2"/>',
    "rovers": '<path d="M7 11.5h10l2 4.5H5z"/><circle cx="8.5" cy="17.5" r="1.8"/><circle cx="15.5" cy="17.5" r="1.8"/><path d="M12 11.5V8M9.5 8h5M7.5 11.5 9 7.5h2"/>',
    "plan": '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M6.4 6.4l2.1 2.1M15.5 15.5l2.1 2.1M17.6 6.4l-2.1 2.1M8.5 15.5l-2.1 2.1"/>',
    "science": '<path d="M9 3.5h6M12 3.5v5L7 18.2A3.4 3.4 0 0 0 10 21.5h4a3.4 3.4 0 0 0 3-3.3L12 8.5"/><path d="M8.6 14.5h6.8"/>',
    "about": '<circle cx="12" cy="12" r="8"/><path d="M12 11v6M12 7.2v.8"/>',
    "rss": '<circle cx="6.2" cy="17.8" r="1.4"/><path d="M5 11.8a7 7 0 0 1 7.2 7.2M5 6.5A12.3 12.3 0 0 1 17.5 19"/>',
    "rock": '<path d="M3.5 18.5 8 8.5l4.2 3.2L15 6.5l5.5 12z"/><path d="M8 8.5l2.5 10"/>',
    "citizen": '<circle cx="9" cy="8" r="2.4"/><path d="M4.6 18.5v-1.3A3.9 3.9 0 0 1 8.5 13.3h1A3.9 3.9 0 0 1 13.4 17.2v1.3"/><circle cx="16.2" cy="8.6" r="2"/><path d="M13.8 18.5v-1A3.3 3.3 0 0 1 16.7 14h.4a3.3 3.3 0 0 1 3.1 3.2v1.3"/>',
    "page": '<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/>',
}

HEADER_RE = re.compile(r'(<header class="(?:site-header[^"]*|bar)"[^>]*>)(.*?)(</header>)', re.S)
NAV_PART_RE = re.compile(r'\s*<button class="nav-toggle".*?</button>|\s*<nav\b.*?</nav>|\s*<a class="navlink"[^>]*>.*?</a>', re.S)
CSS_LINK_RE = re.compile(r'(?P<ind>[ \t]*)<link rel="stylesheet" href="(?P<pre>(?:\.\./)?)assets/(?:style|window)\.css">\n')
BADGES_RE = re.compile(r'\n[ \t]*<!--site-badges:start-->.*?<!--site-badges:end-->', re.S)
HERO_RE = re.compile(r'(<section class="hero"[^>]*>.*?</section>)', re.S)


def pages() -> list[Path]:
    return sorted(ROOT.glob("*.html")) + sorted((ROOT / "plan").glob("*.html")) + sorted((ROOT / "science").glob("*.html")) + sorted((ROOT / "diary").glob("*.html"))


def badge_category(label: str, target: str) -> str:
    """Category used for badge colour. Explicit map first, then path/label heuristics for new pages."""
    if target in BADGE_CATEGORY:
        return BADGE_CATEGORY[target]
    t, l = target.lower(), label.lower()
    base = posixpath.basename(t)
    if "citizen" in t or "citizen" in l:
        return "community"
    if "name-that-rock" in t or "name that rock" in l or ( "rock" in l and "name" in l):
        return "community"
    if t.startswith("science/") or "science" in l:
        return "science"
    if t.startswith("plan/") or l == "plan":
        return "plan"
    if "detective" in t or "detective" in l:
        return "community"
    if "soundscape" in t or l in ("listen", "soundscape"):
        return "listen"
    if "mission" in t or "mission" in l:
        return "missions"
    if t.startswith("diary/") or l in ("diary", "home"):
        return "diary"
    if l in ("about", "rss") or base in ("about.html", "feed.xml"):
        return "about"
    if t.startswith("map") or "globe" in t or "timelapse" in t or "rover" in t or "window" in t:
        return "explore"
    return "explore"


def badge_icon_key(label: str, target: str) -> str:
    l = label.lower().strip()
    base = posixpath.basename(target).lower().removesuffix(".html").removesuffix(".xml")
    aliases = {
        "diary": "diary", "index": "diary", "home": "diary",
        "map": "map",
        "globe": "globe",
        "timelapse": "timelapse",
        "missions": "missions", "mission": "missions",
        "detective": "detective",
        "window": "window",
        "listen": "listen", "soundscape": "listen",
        "rovers": "rovers", "rover": "rovers",
        "plan": "plan",
        "science": "science",
        "about": "about",
        "rss": "rss", "feed": "rss",
        "name that rock": "rock", "rocks": "rock", "name-that-rock": "rock", "rock": "rock",
        "citizen": "citizen", "citizen science": "citizen",
    }
    return aliases.get(l) or aliases.get(base) or "page"


def badges_html() -> str:
    """Homepage pill row, one badge per NAV entry, always as a complete start/end block."""
    items = []
    for label, target in badge_items():
        cat = badge_category(label, target)
        icon = BADGE_ICONS[badge_icon_key(label, target)]
        items.append(
            f'<a class="menu-badge cat-{cat}" href="{target}">'
            f'<svg class="menu-badge-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" '
            f'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'
            f"{icon}</svg><span>{label}</span></a>"
        )
    inner = "".join(items)
    return (
        "  <!--site-badges:start-->\n"
        '  <div class="menu-badges-wrap">\n'
        '    <nav class="menu-badges" aria-label="Sections">'
        f"{inner}</nav>\n"
        "  </div>\n"
        "  <!--site-badges:end-->"
    )


def sync_badges(rel: str, text: str) -> str:
    """Keep the homepage badge row in sync with NAV; strip a leftover block from any other page."""
    if rel != "index.html":
        return BADGES_RE.sub("", text)
    block = badges_html()
    if BADGES_RE.search(text):
        return BADGES_RE.sub("\n" + block, text)
    m = HERO_RE.search(text)
    if not m:
        raise SystemExit(f"{rel}: no hero section to place menu badges under")
    return text[: m.end()] + "\n\n" + block + text[m.end() :]


CHEVRON = '<svg class="nav-chev" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2 4.2 6 8l4-3.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
FOOTER_RE = re.compile(r'[ \t]*<footer\b[^>]*\bsite-footer\b[^>]*>.*?</footer>[ \t]*\n?', re.S)
COMPACT_FOOTER_PAGES = {"window.html"}


def current_target(rel: str):
    if rel.startswith("diary/"):          # every dated entry highlights Diary
        return "diary/index.html"
    return CURRENT_OVERRIDE.get(rel, rel)


def nav_html(rel: str, indent: str) -> str:
    here = posixpath.dirname(rel) or "."
    current = current_target(rel)
    parts = []
    for entry in NAV:
        label = entry[0]
        if isinstance(entry[1], str):
            cur = ' aria-current="page"' if entry[1] == current else ""
            parts.append(f'<a href="{posixpath.relpath(entry[1], here)}"{cur}>{label}</a>')
            continue
        gid = re.sub(r"[^a-z0-9]+", "-", label.lower()).strip("-")
        has_cur = any(ch[1] == current for ch in entry[1])
        links = "".join(
            f'<a href="{posixpath.relpath(ch[1], here)}"' + (' aria-current="page"' if ch[1] == current else "") + f">{ch[0]}</a>"
            for ch in entry[1])
        parts.append(
            f'<div class="nav-group" data-group="{gid}">'
            f'<button class="nav-group-btn" type="button" id="navbtn-{gid}" aria-expanded="false" aria-controls="navpanel-{gid}"'
            + (' aria-current="true"' if has_cur else "") + f">{label}{CHEVRON}</button>"
            f'<div class="nav-panel" id="navpanel-{gid}" role="group" aria-labelledby="navbtn-{gid}" data-label="{label}">{links}</div></div>')
    toggle = (f'{indent}<button class="nav-toggle" type="button" aria-expanded="false" aria-controls="site-nav" aria-label="Open menu">'
              '<span class="bar-line"></span><span class="bar-line"></span><span class="bar-line"></span></button>')
    return f'\n{toggle}\n{indent}<nav id="site-nav" aria-label="Main">{"".join(parts)}</nav>\n  '


def footer_html(rel: str) -> str:
    here = posixpath.dirname(rel) or "."
    credit = ("Raw images and data: NASA/JPL-Caltech and the instrument teams credited on each page. Raw images are unprocessed. "
              "This site is not affiliated with NASA and is not endorsed by NASA.")
    links = " ".join(f'<a href="{posixpath.relpath(t, here)}">{l}</a>' for l, t in FOOTER_LINKS)
    if rel in COMPACT_FOOTER_PAGES:
        # full-screen app page: the footer is the credit line inside the stage (see .credit in assets/window.css)
        return ('    <footer id="site-footer" class="site-footer compact credit">Images: NASA/JPL-Caltech. Weather: NASA/JPL, CAB (REMS). '
                f'This site is not affiliated with NASA. <a href="{posixpath.relpath("about.html", here)}">About</a></footer>\n')
    return ('  <footer id="site-footer" class="site-footer">\n'
            f'    <p class="foot-credit">{credit}</p>\n'
            '    <p>Built by David Adam Shirley (<a href="https://x.com/xdas83" rel="noopener">@xdas83</a>) · descriptions by Grok · '
            '<a href="https://github.com/davidadamshirley/mars-diary" rel="noopener">Open source (MIT)</a> · '
            '<a href="https://www.jpl.nasa.gov/jpl-image-use-policy" rel="noopener">JPL image use policy</a></p>\n'
            f'    <p class="foot-links">{links}</p>\n'
            '  </footer>\n')


def sync_footer(rel: str, text: str) -> str:
    new = footer_html(rel)
    if FOOTER_RE.search(text):
        return FOOTER_RE.sub(lambda m: new, text, count=1)
    i = text.find("</main>")
    if i != -1:
        i += len("</main>")
        return text[:i] + "\n" + new.rstrip("\n") + text[i:]
    i = text.rfind("</body>")
    if i == -1:
        raise SystemExit(f"{rel}: no </body>")
    j = text.rfind("\n", 0, i) + 1
    return text[:j] + new + text[j:]


NO_UI_PAGES = {"window.html"}     # full-screen stage with its own script; no shared helpers needed


def sync_ui_script(rel: str, text: str) -> str:
    """assets/ui.js (reveal, skeletons, error states) goes right after the footer so it runs before the page scripts."""
    pre = "../" if "/" in rel else ""
    tag = f'  <script src="{pre}assets/ui.js"></script>\n'
    text = re.sub(r'[ \t]*<script src="(?:\.\./)?assets/ui\.js"></script>\n', "", text)
    if rel in NO_UI_PAGES:
        return text
    i = text.find("</footer>")
    if i == -1:
        raise SystemExit(f"{rel}: no footer to anchor ui.js")
    j = text.find("\n", i) + 1
    return text[:j] + tag + text[j:]


def sync_text(rel: str, text: str) -> str:
    m = HEADER_RE.search(text)
    if not m:
        raise SystemExit(f"{rel}: no <header class=\"site-header|bar\"> found")
    inner = NAV_PART_RE.sub("", m.group(2)).rstrip()
    bar = 'class="bar"' in m.group(1)
    indent = "      " if bar else "    "
    new_header = m.group(1) + inner + nav_html(rel, indent) + ("  " if bar else "") + m.group(3)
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
    return sync_ui_script(rel, sync_footer(rel, sync_badges(rel, text)))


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
