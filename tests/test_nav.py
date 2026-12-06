"""The shared nav (scripts/sync_nav.py): every page carries the same links, the hamburger toggle and the nav assets."""
import posixpath
import re
import subprocess
import sys
from pathlib import Path

from conftest import ROOT

sys.path.insert(0, str(ROOT / "scripts"))
import sync_nav  # noqa: E402


def test_every_page_nav_is_up_to_date():
    r = subprocess.run([sys.executable, str(ROOT / "scripts/sync_nav.py"), "--check"], capture_output=True, text=True)
    assert r.returncode == 0, "run python3 scripts/sync_nav.py\n" + r.stderr


def _nav_block(html):
    navs = re.findall(r'<nav id="site-nav" aria-label="Main">(.*?)</nav>', html, re.S)
    assert len(navs) == 1
    return navs[0]


def test_nav_structure_matches_the_groups_in_the_brief():
    tops = [e[0] for e in sync_nav.NAV]
    assert tops == ["Diary", "Explore", "Missions", "Community", "Science", "Plan", "About"]
    groups = {e[0]: [c[0] for c in e[1]] for e in sync_nav.NAV if not isinstance(e[1], str)}
    assert groups["Explore"] == ["Map", "Globe", "Timelapse", "Rovers", "Live window", "Listen"]
    assert groups["Community"] == ["Detective", "Name that rock", "Citizen science"]
    assert len(groups["Science"]) == 6 and len(groups["Plan"]) == 4
    assert "RSS" not in tops          # RSS lives in the footer
    assert ("RSS", "feed.xml") in sync_nav.FOOTER_LINKS


def test_every_page_has_one_nav_toggle_assets_and_resolving_links():
    wanted = sync_nav.nav_targets()
    pages = sync_nav.pages()
    assert {p.name for p in pages} >= {"index.html", "window.html", "landing.html", "about.html"}
    for p in pages:
        html = p.read_text(encoding="utf-8")
        nav = _nav_block(html)
        hrefs = re.findall(r'href="([^"]+)"', nav)
        assert [posixpath.normpath(posixpath.join(posixpath.dirname(p.relative_to(ROOT).as_posix()), h)) for h in hrefs] == wanted, p
        assert len(re.findall(r'<a [^>]*aria-current="page"', nav)) <= 1, p
        assert html.count('class="nav-toggle"') == 1 and 'aria-controls="site-nav"' in html, p
        pre = "../" if p.parent.name in ("plan", "science", "diary") else ""
        assert f'href="{pre}assets/nav.css"' in html and f'src="{pre}assets/nav.js"' in html, p
        for h in hrefs:
            assert (p.parent / h).resolve().exists(), (p, h)
        # dropdown groups: button with aria-expanded/aria-controls pointing at a panel that exists and is labelled by it
        for gid in re.findall(r'<button class="nav-group-btn"[^>]*id="navbtn-([a-z-]+)"', nav):
            assert f'aria-controls="navpanel-{gid}"' in nav and f'id="navpanel-{gid}" role="group" aria-labelledby="navbtn-{gid}"' in nav, (p, gid)
        assert nav.count('aria-expanded="false"') == len(sync_nav.NAV) - sum(isinstance(e[1], str) for e in sync_nav.NAV), p


def test_aria_current_marks_the_page_and_its_group():
    nav = _nav_block((ROOT / "science/weather.html").read_text(encoding="utf-8"))
    assert '<a href="weather.html" aria-current="page">Rover weather</a>' in nav
    assert re.search(r'id="navbtn-science"[^>]*aria-current="true"', nav) and 'id="navbtn-plan" aria-expanded="false" aria-controls="navpanel-plan">' in nav
    nav = _nav_block((ROOT / "diary/2026-12-05.html").read_text(encoding="utf-8")) if (ROOT / "diary/2026-12-05.html").exists() else _nav_block((ROOT / "diary/index.html").read_text(encoding="utf-8"))
    assert 'aria-current="page">Diary</a>' in nav
    assert "aria-current" not in _nav_block((ROOT / "index.html").read_text(encoding="utf-8"))


def test_dropdown_script_handles_keyboard_and_outside_click():
    js = (ROOT / "assets/nav.js").read_text(encoding="utf-8")
    for needle in ("Escape", "ArrowDown", "ArrowUp", "aria-expanded", "addEventListener('click'", "focusout"):
        assert needle in js, needle
    css = (ROOT / "assets/nav.css").read_text(encoding="utf-8")
    assert "html:not(.js)" in css and "min-height: 44px" in css and "min-height: 48px" in css and ":focus-visible" in css


def test_every_page_has_the_shared_footer_with_nasa_credit():
    for p in sync_nav.pages():
        html = p.read_text(encoding="utf-8")
        assert html.count('class="site-footer') == 1, p
        foot = re.search(r'<footer[^>]*site-footer.*?</footer>', html, re.S).group(0)
        assert "NASA/JPL-Caltech" in foot and "not affiliated with NASA" in foot, p
        if p.name != "window.html":
            assert "@xdas83" in foot and "feed.xml" in foot and "about.html" in foot, p


def test_keyword_search_is_gone():
    for p in sync_nav.pages():
        html = p.read_text(encoding="utf-8")
        assert "search.js" not in html and 'id="q"' not in html and 'role="search"' not in html, p
    assert not (ROOT / "assets/search.js").exists()


def test_homepage_badges_match_nav_links():
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    m = re.search(r'<nav class="menu-badges"[^>]*>(.*?)</nav>', html, re.S)
    assert m, "homepage is missing the section badge row under the hero"
    labels = re.findall(r"<span>([^<]+)</span>", m.group(1))
    hrefs = re.findall(r'<a class="menu-badge[^"]*" href="([^"]+)"', m.group(1))
    assert labels == [label for label, _ in sync_nav.badge_items()]
    assert hrefs == [target for _, target in sync_nav.badge_items()]
    assert labels == ["Diary", "Map", "Globe", "Timelapse", "Rovers", "Window", "Listen", "Missions", "Detective", "Rocks", "Citizen science", "Science", "Plan", "About"]
    assert set(hrefs) <= set(sync_nav.nav_targets())
    assert m.group(1).count("<svg") == len(labels)
    # sits directly under the first photo (the hero)
    hero_end = html.find("</section>", html.find('class="hero"'))
    badges_at = html.find("<!--site-badges:start-->")
    assert hero_end != -1 and badges_at != -1 and 0 < badges_at - hero_end < 80
    for p in sync_nav.pages():
        if p.resolve() != (ROOT / "index.html").resolve():
            assert "menu-badges" not in p.read_text(encoding="utf-8"), p


def test_badge_generator_follows_nav_and_future_pages():
    html = sync_nav.badges_html()
    for label, target in sync_nav.badge_items():
        assert f'href="{target}"' in html and f"<span>{label}</span>" in html
    assert sync_nav.badge_category("Name That Rock", "name-that-rock.html") == "community"
    assert sync_nav.badge_category("Citizen", "science/citizen.html") == "community"
    assert sync_nav.badge_icon_key("Name That Rock", "name-that-rock.html") == "rock"
    assert sync_nav.badge_icon_key("Citizen", "science/citizen.html") == "citizen"
    # unknown destinations still get a category and a fallback icon so they appear automatically
    assert sync_nav.badge_category("New Page", "fresh.html") == "explore"
    assert sync_nav.badge_icon_key("New Page", "fresh.html") in sync_nav.BADGE_ICONS


def test_badge_css_tap_targets_focus_and_motion():
    css = (ROOT / "assets/style.css").read_text(encoding="utf-8")
    assert ".menu-badge" in css and "min-height: 44px" in css
    assert ".menu-badge:focus-visible" in css
    assert "scroll-snap-type" in css
    # reduced-motion rule applies to the badges (not only the older reveal/tile rules)
    reduced = css.split("@media (prefers-reduced-motion: reduce)")
    assert any(".menu-badge" in block for block in reduced[1:])


def test_design_tokens_exist_and_badges_use_them():
    css = (ROOT / "assets/style.css").read_text(encoding="utf-8")
    root = css[css.index(":root"):css.index("* { box-sizing")]
    for tok in ("--bg", "--surface", "--surface-2", "--line", "--text", "--muted", "--focus", "--fs-base", "--sp-4", "--r-md", "--shadow-1", "--ease", "--dur-2"):
        assert f"{tok}:" in root, tok
    cats = {"diary", "explore", "missions", "community", "listen", "plan", "science", "about"}
    for c in cats:
        assert f"--cat-{c}:" in root, c
        assert f".menu-badge.cat-{c} {{ --badge: var(--cat-{c}); }}" in css, c
    assert cats == set(sync_nav.BADGE_CATEGORY.values()) - set() or cats >= set(sync_nav.BADGE_CATEGORY.values())
