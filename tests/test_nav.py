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
