"""The shared nav (scripts/sync_nav.py): every page carries the same links, the hamburger toggle and the nav assets."""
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


def test_every_page_has_all_links_toggle_and_assets():
    wanted = [label for label, _ in sync_nav.NAV]
    pages = sync_nav.pages()
    assert {p.name for p in pages} >= {"index.html", "window.html", "landing.html", "about.html"}
    for p in pages:
        html = p.read_text(encoding="utf-8")
        navs = re.findall(r'<nav id="site-nav" aria-label="Main">(.*?)</nav>', html, re.S)
        assert len(navs) == 1, p
        assert re.findall(r">([^<]+)</a>", navs[0]) == wanted, p
        assert len(re.findall(r'<a [^>]*aria-current="page"', navs[0])) <= 1, p
        assert html.count('class="nav-toggle"') == 1 and 'aria-controls="site-nav"' in html, p
        pre = "../" if p.parent.name in ("plan", "science", "diary") else ""
        assert f'href="{pre}assets/nav.css"' in html and f'src="{pre}assets/nav.js"' in html, p
        # every nav href resolves to a real file
        for href in re.findall(r'href="([^"]+)"', navs[0]):
            assert (p.parent / href).resolve().exists(), (p, href)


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
    assert labels == [label for label, _ in sync_nav.NAV]
    assert hrefs == [target for _, target in sync_nav.NAV]
    assert m.group(1).count("<svg") == len(sync_nav.NAV)
    # sits directly under the first photo (the hero)
    hero_end = html.find("</section>", html.find('class="hero"'))
    badges_at = html.find("<!--site-badges:start-->")
    assert hero_end != -1 and badges_at != -1 and 0 < badges_at - hero_end < 80
    for p in sync_nav.pages():
        if p.resolve() != (ROOT / "index.html").resolve():
            assert "menu-badges" not in p.read_text(encoding="utf-8"), p


def test_badge_generator_follows_nav_and_future_pages():
    html = sync_nav.badges_html()
    for label, target in sync_nav.NAV:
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
