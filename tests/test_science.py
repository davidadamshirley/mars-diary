"""Science pages (science/*.html): structure, sources and credit, relative paths, deploy manifest, and the Node unit tests."""
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from conftest import ROOT

PAGES = ["index.html", "clock.html", "weather.html", "traverse.html", "cameras.html", "seasons.html", "citizen.html"]


@pytest.mark.parametrize("name", PAGES)
def test_science_page_basics(name):
    html = (ROOT / "science" / name).read_text(encoding="utf-8")
    assert 'lang="en"' in html and 'name="viewport"' in html and 'rel="canonical"' in html and "og:title" in html
    assert 'href="../assets/science/science.css"' in html and 'href="../assets/style.css"' in html
    assert "NASA/JPL-Caltech" in html
    assert 'aria-current="page"' in html
    for ref in re.findall(r'(?:src|href)="([^"]+)"', html):
        if ref.startswith(("http", "#", "mailto:")):
            continue
        assert not ref.startswith("/"), f"{name}: absolute path {ref}"
        target = (ROOT / "science" / ref.split("#")[0].split("?")[0]).resolve()
        assert target.exists(), f"{name}: broken link {ref}"
    if name != "index.html":
        assert re.search(r"<h2>Sources", html), f"{name}: no sources section"


def test_weather_page_is_honest_about_stale_feeds():
    html = (ROOT / "science/weather.html").read_text(encoding="utf-8")
    assert "stopped updating in April 2024" in html and "sol 1133" in html
    js = (ROOT / "assets/science/weather.js").read_text(encoding="utf-8")
    assert "Latest published data: sol" in js
    assert "atmo_opacity" not in js, "the REMS 'Sunny' label is not optical depth and must not be displayed"


def test_clock_never_uses_mars_sun_distance_as_earth_mars():
    js = (ROOT / "assets/science/clock.js").read_text(encoding="utf-8")
    assert "../api/mars-distance" in js
    em_lines = [l for l in js.splitlines() if "'em-" in l]
    assert em_lines and not any("rM" in l for l in em_lines)


def test_manifest_ships_science_pages_and_functions():
    sys.path.insert(0, str(ROOT / "scripts"))
    import vercel_manifest
    for need in ["science/" + p for p in PAGES] + ["api/mars-distance.js", "api/votes.js", "api/_lib/detective.js", "package.json",
                                                    "assets/science/mars24.js"]:
        assert (ROOT / need).exists() and vercel_manifest.is_site_file(need), need


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_science_node_tests():
    tests = sorted(str(p) for p in (ROOT / "tests/science").glob("*.test.js"))
    r = subprocess.run(["node", "--test", *tests], cwd=ROOT, capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stdout[-3000:] + r.stderr[-2000:]


def test_citizen_science_lists_only_active_projects():
    html = (ROOT / "science/citizen.html").read_text(encoding="utf-8")
    assert "Citizen science" in html
    joins = {
        "https://www.zooniverse.org/projects/marek-slipski/cloudspotting-on-mars",
        "https://www.zooniverse.org/projects/matteocrismani/cloudspotting-on-mars-shapes",
        "https://www.uahirise.org/hiwish/",
    }
    for url in joins:
        assert f'class="btn" href="{url}"' in html, url
        assert ">Join</a>" in html
    # Finished projects are noted, but must not be offered as something to join.
    for name in ("AI4Mars", "Planet Four"):
        assert name in html
    finished_join = (
        "hiro-ono/ai4mars",
        "mschwamb/planet-four",
        "planet-four-terrains",
        "planet-four-ridges",
    )
    for chunk in re.findall(r'<a class="btn" href="([^"]+)"', html):
        assert not any(f in chunk for f in finished_join), chunk
    assert "no longer accepting classifications" in html
    assert "science/citizen.html" in (ROOT / "science/index.html").read_text(encoding="utf-8") or 'href="citizen.html"' in (ROOT / "science/index.html").read_text(encoding="utf-8")
    hub = (ROOT / "science/index.html").read_text(encoding="utf-8")
    assert 'href="citizen.html"' in hub
