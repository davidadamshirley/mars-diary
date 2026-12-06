"""Daily diary: one static page per UTC date, Grok-only write-ups, honest facts, previous/next, archive, extras, merge field."""
import json
import re
import sys
from pathlib import Path

import pytest

import build_diary as D
import build_index
from conftest import ROOT, make_image
from mdlib import diary_extras as X
from mdlib.common import save_sol

SITE = {"base_url": "https://example.org/", "title": "Mars Diary"}


def ai(text, quality="ok", odd=None, tags=("rock", "sand", "close-up")):
    d = {"text": text, "tags": list(tags), "features": ["rocks"], "quality": quality, "source": "ai", "provider": "grok-bot",
         "label": "Described by Grok", "generated_at": "2026-12-06T05:00:00Z"}
    if odd is not None:
        d.update(oddity_score=odd, oddity_reason="Pits unlike the nearby rocks.")
    return d


def sample(text="DEMO placeholder sentence that must never be shown as a write-up."):
    return {"text": text, "source": "sample", "provider": "sample", "label": "Sample", "quality": "ok", "tags": ["x", "y", "z"]}


def seed(root):
    save_sol(root, {"rover": "curiosity", "sol": 5093, "earth_date": "2026-12-04",
                    "summary": {"text": "Curiosity looked at layered rock and wheel tracks today.", "source": "ai", "label": "Summarised by Grok", "generated_at": "2026-12-06T06:04:21Z"},
                    "images": [make_image("curiosity", 5093, 1, camera="MAST_LEFT", earth_date="2026-12-04", description=ai("Layered pale rock slabs on a sandy slope.", odd=3)),
                               make_image("curiosity", 5093, 2, camera="MAHLI", earth_date="2026-12-04", description=ai("A blurry close-up of dark soil.", quality="blurry", odd=9)),
                               make_image("curiosity", 5093, 3, camera="NAV_LEFT_A", earth_date="2026-12-04", description=ai("Wheel tracks across dusty ground.", odd=7)),
                               make_image("curiosity", 5093, 4, camera="CHEMCAM_RMI", earth_date="2026-12-04", description=sample())]})
    save_sol(root, {"rover": "perseverance", "sol": 2058, "earth_date": "2026-12-04",
                    "summary": {"text": "SAMPLE summary that is only a demo placeholder.", "source": "sample", "label": "Sample summary"},
                    "images": [make_image("perseverance", 2058, 1, camera="PIXL_MCC", earth_date="2026-12-04", description=sample("SAMPLE image text for a demo."))]})
    save_sol(root, {"rover": "curiosity", "sol": 5092, "earth_date": "2026-12-03",
                    "images": [make_image("curiosity", 5092, 5, camera="MAST_LEFT", earth_date="2026-12-03")]})
    save_sol(root, {"rover": "curiosity", "sol": 5094, "earth_date": "2026-12-05",
                    "images": [make_image("curiosity", 5094, 6, camera="MAST_LEFT", earth_date="2026-12-05", description=ai("Sand ripples under a pale sky."))]})
    save_sol(root, {"rover": "curiosity", "sol": 5000, "earth_date": "2026-11-20", "images": []})        # no images: no entry


EXTRAS = {"traverse": {"curiosity": {"last_sol": 5093, "total_km": 38.43, "per_sol": {"5093": {"dist_m": 31.71, "drives": 1}, "5091": {"dist_m": 23.93, "drives": 1}}},
                       "perseverance": {"last_sol": 2022, "total_km": 45.25, "per_sol": {}}},
          "weather": {"curiosity": {"latest_sol": 4995, "latest_date": "2026-08-25", "sols": {"4995": {"date": "2026-08-25", "max": -5.0, "min": -71.0, "pressure": 777.0},
                                                                                             "5094": {"date": "2026-12-05", "max": -9.0, "min": -80.0, "pressure": 790.0}}}},
          "blogs": [{"rover": "curiosity", "title": "Sols 5091-5093: The Little Camera That Could", "url": "https://science.nasa.gov/blog/x/",
                     "date": "2026-12-04", "sol_min": 5091, "sol_max": 5093}]}


@pytest.fixture
def built(tmp_root):
    seed(tmp_root)
    entries = D.build(tmp_root, site=SITE, extras=EXTRAS)
    return tmp_root, entries


def read(root, name):
    return (root / "diary" / name).read_text(encoding="utf-8")


def test_one_entry_per_utc_date_with_images_and_sols(built):
    root, entries = built
    assert [e["date"] for e in entries] == ["2026-12-03", "2026-12-04", "2026-12-05"]
    assert sorted(p.name for p in (root / "diary").glob("*.html")) == ["2026-12-03.html", "2026-12-04.html", "2026-12-05.html", "index.html"]
    page = read(root, "2026-12-04.html")
    assert "Curiosity sol 5093" in page and "Perseverance sol 2058" in page and "Friday 4 December 2026 (UTC)" in page
    assert page.count('class="sol"') == 2


def test_previous_next_and_archive(built):
    root, _ = built
    mid = read(root, "2026-12-04.html")
    assert 'href="2026-12-03.html" rel="prev"' in mid and 'href="2026-12-05.html" rel="next"' in mid
    first, last = read(root, "2026-12-03.html"), read(root, "2026-12-05.html")
    assert 'rel="prev"' not in first and 'rel="next"' in first
    assert 'rel="next"' not in last and 'rel="prev"' in last
    idx = read(root, "index.html")
    assert "Sand ripples" in idx and "5 December 2026" in idx                     # latest entry on top
    assert 'id="archive"' in idx and 'href="2026-12-03.html"' in idx and 'class="cal-grid"' in idx
    assert idx.index("Sand ripples") < idx.index('id="archive"')
    assert idx.count('class="has"') == 3


def test_only_grok_text_is_shown_and_labelled(built):
    root, _ = built
    page = read(root, "2026-12-04.html")
    assert "Curiosity looked at layered rock and wheel tracks today." in page
    assert D.WRITTEN_BY in page and "Written by Grok from NASA raw images" in page
    for demo in ("DEMO placeholder", "SAMPLE summary", "SAMPLE image text"):
        assert demo not in page
    assert "demo placeholder text, which is not shown here" in page                # said plainly, once per sol with samples
    thin = read(root, "2026-12-03.html")
    assert "has not described this sol" in thin and D.WRITTEN_BY not in thin.split("<footer")[0].split("class=\"sources\"")[0]


def test_top_images_good_quality_then_highest_oddity(built):
    root, _ = built
    page = read(root, "2026-12-04.html")
    cur = page[page.index('id="curiosity-5093"'):]
    order = [m for m in re.findall(r'image\.html\?id=([^"]+)"', cur)]
    assert order[:3] == ["curiosity-5093-IMG0003", "curiosity-5093-IMG0001", "curiosity-5093-IMG0002"]   # odd 7, odd 3, then the blurry one
    assert "Grok oddity score 7/10" in cur and "blurry" in cur
    assert "IMG0004" not in cur                                                    # sample-only image not offered when Grok-described ones exist


def test_distance_weather_and_blog_come_from_data_only(built):
    root, _ = built
    p = read(root, "2026-12-04.html")
    assert "31.7 m" in p and "38.43 km" in p                                      # measured sol distance, NASA total
    assert "waypoint file currently ends at sol 2022" in p and "MEDA" in p and "sol 1133" in p
    assert "has not published a Curiosity weather reading for sol 5093" in p and "sol 4995 (25 August 2026" in p and "98 sols earlier" in p
    assert "Sols 5091-5093: The Little Camera That Could" in p and "matched to Curiosity sol 5093" in p
    p5 = read(root, "2026-12-05.html")                                             # REMS has this exact sol: shown with its own date
    assert "sol 5094 (5 December 2026): high -9 °C, low -80 °C, pressure 790 Pa" in p5
    assert "No NASA team blog post naming these sols" in p5 and "Little Camera" not in p5
    assert "lists no drive" in read(root, "2026-12-03.html")


def test_grok_diary_entry_and_headline_are_used_when_present(tmp_root):
    seed(tmp_root)
    from mdlib.common import load_sol
    doc = load_sol(tmp_root, "curiosity", 5094)
    doc["diary"] = {"text": "Curiosity spent the sol imaging sand ripples. A pale sky filled the upper frame in every picture.", "headline": "Sand ripples under a pale sky",
                    "source": "ai", "label": D.WRITTEN_BY, "generated_at": "2026-12-06T07:00:00Z"}
    save_sol(tmp_root, doc)
    D.build(tmp_root, site=SITE, extras=EXTRAS)
    page = read(tmp_root, "2026-12-05.html")
    assert "Curiosity spent the sol imaging sand ripples." in page and "Sand ripples under a pale sky</h1>" in page and "Headline by Grok" in page


def test_build_is_idempotent_and_removes_stale_dates(built):
    root, _ = built
    before = {p.name: p.read_text() for p in (root / "diary").glob("*.html")}
    D.build(root, site=SITE, extras=EXTRAS)
    assert {p.name: p.read_text() for p in (root / "diary").glob("*.html")} == before
    (root / "diary" / "2020-01-01.html").write_text("old")
    (root / "diary" / "notes.html").write_text("keep")
    D.build(root, site=SITE, extras=EXTRAS)
    assert not (root / "diary" / "2020-01-01.html").exists() and (root / "diary" / "notes.html").exists()


def test_home_strip_and_sitemap(tmp_root):
    seed(tmp_root)
    (tmp_root / "index.html").write_text("<body><!--diary:start--><!--diary:end--></body>")
    D.build(tmp_root, site=SITE, extras=EXTRAS)
    home = (tmp_root / "index.html").read_text()
    assert 'href="diary/2026-12-05.html"' in home and "Latest diary entry" in home
    sm = build_index.build_sitemap([], SITE, "2026-12-06T00:00:00Z", diary_days=["2026-12-03", "2026-12-05"])
    assert "https://example.org/diary/2026-12-05.html" in sm and "https://example.org/diary/</loc>" in sm


# ------------------------------------------------------------------ extras (offline fixtures)

def feature(sol, dist_m=None, dist_km=None):
    p = {"sol": sol}
    if dist_m is not None:
        p["dist_m"] = dist_m
    if dist_km is not None:
        p["dist_km"] = dist_km
    return {"properties": p}


def test_parse_traverse_sums_per_sol_and_skips_sentinels():
    t = X.parse_traverse({"features": [feature(10, 20.5, 1.0), feature(10, 4.5, 1.03), feature(11, -9999, -9999), feature(12, 0.0, 1.03), feature(13, 7.0, 1.04)]})
    assert t["per_sol"]["10"] == {"dist_m": 25.0, "drives": 2} and t["per_sol"]["11"]["dist_m"] == 0 and t["per_sol"]["12"]["drives"] == 0
    assert t["last_sol"] == 13 and t["total_km"] == 1.04
    assert X.parse_traverse({"features": []}) is None


def test_parse_rems_keeps_published_values_only():
    r = X.parse_rems({"soles": [{"sol": "4995", "terrestrial_date": "2026-08-25", "max_temp": "-5", "min_temp": "-71", "pressure": "777"},
                                {"sol": "4994", "terrestrial_date": "2026-08-24", "max_temp": "--", "min_temp": "--", "pressure": "--"}]})
    assert r["latest_sol"] == 4995 and r["sols"]["4995"]["max"] == -5.0
    assert r["sols"]["4994"] == {"date": "2026-08-24", "max": None, "min": None, "pressure": None}


def test_blog_posts_match_only_by_a_named_sol_range():
    posts = [{"title": {"rendered": "Sols 5091-5096: The Little Camera That Could"}, "link": "https://science.nasa.gov/blog/a/", "date": "2026-12-04T10:00:00"},
             {"title": {"rendered": "Curiosity Blog, Sols 5084&#8211;5090: Thanksgiving"}, "link": "https://science.nasa.gov/blog/b/", "date": "2026-12-03T02:00:00"},
             {"title": {"rendered": "Rubies on Mars?"}, "link": "https://science.nasa.gov/blog/c/", "date": "2026-11-09T00:00:00"},
             {"title": {"rendered": "Sols 5091-5096: elsewhere"}, "link": "https://example.com/x/", "date": "2026-12-04T10:00:00"},
             {"title": {"rendered": "Sols 3000-3006: matches neither rover by date"}, "link": "https://science.nasa.gov/blog/d/", "date": "2026-12-04T10:00:00"}]
    blogs = X.parse_blogs(posts)
    assert [b["url"] for b in blogs] == ["https://science.nasa.gov/blog/a/", "https://science.nasa.gov/blog/b/"]
    assert blogs[1]["title"].startswith("Curiosity Blog, Sols 5084") and "\u2013" in blogs[1]["title"]
    assert X.blogs_for({"blogs": blogs}, "curiosity", 5093)[0]["sol_max"] == 5096 and X.blogs_for({"blogs": blogs}, "perseverance", 5093) == []
    assert X.blogs_for({"blogs": blogs}, "curiosity", 5097) == []                # outside the named range: no match


def test_refresh_merges_writes_only_on_change_and_survives_failures(tmp_path):
    payloads = {
        X.WAYPOINTS["curiosity"]: {"features": [feature(5093, 31.71, 38.43)]},
        X.WAYPOINTS["perseverance"]: {"features": [feature(2022, 22.0, 45.25)]},
        X.REMS_URL: {"soles": [{"sol": "4995", "terrestrial_date": "2026-08-25", "max_temp": "-5", "min_temp": "-71", "pressure": "777"}]},
    }

    def getter(url):
        if url.startswith("https://science.nasa.gov/wp-json"):
            return [{"title": {"rendered": "Sols 5091-5096: x"}, "link": "https://science.nasa.gov/blog/a/", "date": "2026-12-04T10:00:00"}]
        return payloads[url]

    assert X.refresh(tmp_path, getter=getter, log=lambda *_: None, now="2026-12-06T00:00:00Z") is True
    first = (tmp_path / X.EXTRAS_REL).read_text()
    assert X.refresh(tmp_path, getter=getter, log=lambda *_: None, now="2026-12-07T00:00:00Z") is False      # unchanged: no timestamp churn
    assert (tmp_path / X.EXTRAS_REL).read_text() == first

    def broken(url):
        raise OSError("offline")

    logs = []
    assert X.refresh(tmp_path, getter=broken, log=logs.append) is False
    assert len(logs) == 4 and X.load(tmp_path)["traverse"]["curiosity"]["last_sol"] == 5093                  # stored data kept


# ------------------------------------------------------------------ the real site files

PAGES = sorted((ROOT / "diary").glob("*.html"))


def test_real_diary_exists_for_every_date_with_data():
    entries = D.collect(ROOT)
    assert entries and (ROOT / "diary/index.html").exists()
    for day in entries:
        assert (ROOT / "diary" / f"{day}.html").exists(), day
    assert {p.name for p in PAGES if p.name != "index.html"} == {f"{d}.html" for d in entries}


@pytest.mark.parametrize("page", PAGES, ids=lambda p: p.name)
def test_real_pages_basics_credit_and_links(page):
    html = page.read_text(encoding="utf-8")
    assert 'lang="en"' in html and 'name="viewport"' in html and 'rel="canonical"' in html and "og:title" in html
    assert "NASA/JPL-Caltech" in html and "not affiliated with NASA" in html
    assert 'class="nav-toggle"' in html and 'aria-current="page">Diary</a>' in html
    assert "Sources and credit" in html
    for ref in re.findall(r'(?:src|href)="([^"]+)"', html):
        if ref.startswith(("http", "#", "mailto:")):
            continue
        assert not ref.startswith("/"), ref
        target = (page.parent / ref.split("#")[0].split("?")[0]).resolve()
        assert target.exists(), f"{page.name}: broken link {ref}"
    if "Grok has described" not in html or D.WRITTEN_BY in html:
        pass
    body = html.split("<main", 1)[1].split("</main>", 1)[0]
    if 'class="writeup"' in body:
        assert D.WRITTEN_BY in body


def test_real_pages_never_show_demo_text():
    texts = []
    for doc in __import__("mdlib.common", fromlist=["iter_sol_docs"]).iter_sol_docs(ROOT):
        for obj in [doc.get("summary"), doc.get("diary")] + [i.get("description") for i in doc["images"]]:
            if obj and obj.get("text") and obj.get("source") != "ai":
                texts.append(obj["text"])
    assert texts, "expected demo text in the archive for this check to mean something"
    blob = "".join(p.read_text(encoding="utf-8") for p in PAGES) + (ROOT / "index.html").read_text(encoding="utf-8")
    for t in texts:
        assert t not in blob and D.esc(t) not in blob


def test_home_links_to_latest_entry_and_nav_points_to_diary():
    home = (ROOT / "index.html").read_text(encoding="utf-8")
    latest = sorted(D.collect(ROOT))[-1]
    assert f'href="diary/{latest}.html"' in home and "<!--diary:start-->" in home
    sys.path.insert(0, str(ROOT / "scripts"))
    import sync_nav
    assert ("Diary", "diary/index.html") in sync_nav.NAV
    sm = (ROOT / "sitemap.xml").read_text(encoding="utf-8")
    assert "/diary/index.html" in sm or "/diary/</loc>" in sm and f"/diary/{latest}.html" in sm


def test_manifest_ships_diary_and_extras():
    import vercel_manifest
    for need in ["diary/index.html", "assets/diary/diary.css", "data/diary/extras.json", "api/votes.js", "api/_lib/detective.js", "package.json"]:
        assert (ROOT / need).exists() and vercel_manifest.is_site_file(need), need
    assert all(vercel_manifest.is_site_file(f"diary/{p.name}") for p in PAGES)


def test_css_keeps_tap_targets_and_reduced_motion():
    css = (ROOT / "assets/diary/diary.css").read_text(encoding="utf-8")
    for sel in (".dy .chip.big", ".dy .pn ", ".dy .cal-grid a", ".dy .entries a", ".today-links .btn", ".dy .crumb a"):
        rule = next(l for l in css.splitlines() if l.startswith(sel))
        assert "min-height: 44px" in rule or "min-height: 56px" in rule, sel
    assert "prefers-reduced-motion: reduce" in css and "overflow-x" not in css
