"""Name That Rock: the rock pool, the node tests for /api/rocks, page wiring, the moderation file, deploy manifest."""
import json
import re
import shutil
import subprocess

import pytest

import vercel_manifest
from conftest import ROOT, make_image
from mdlib import rocks
from mdlib.common import save_sol


def described(n, tags, feats, source="ai", quality="ok", score=None, **kw):
    d = {"tags": tags, "features": feats, "text": "A rock.", "source": source, "quality": quality, "generated_at": "2026-12-06T05:00:00Z"}
    if score is not None:
        d["oddity_score"] = score
        d["oddity_reason"] = "A pitted rock unlike its neighbours."
    return make_image(n=n, description=d, **kw)


def seed(root, images, sol=100):
    save_sol(root, {"rover": "perseverance", "sol": sol, "earth_date": "2026-01-01", "images": images})


def test_pool_only_has_grok_described_rock_photos_best_first(tmp_root):
    seed(tmp_root, [
        described(1, ["layered rock", "slope"], ["rocks", "layered rock"]),                    # striking, no score
        described(2, ["pebbles"], ["rocks"], score=8),                                           # scored: first
        described(3, ["rock face"], ["rocks"], score=3),
        described(4, ["rock"], ["rocks"], source="sample"),                                      # demo text, not Grok
        described(5, ["rock"], ["rocks"], quality="blurry"),                                     # poor photo
        described(6, ["metal mesh", "sieve"], ["rover hardware"]),                               # no rock
        described(7, ["calibration target", "rock"], ["rover hardware", "calibration"]),         # hardware
        make_image(n=8),                                                                          # not described
    ])
    ids = [r["id"] for r in rocks.collect(tmp_root)]
    assert ids == ["perseverance-100-IMG0002", "perseverance-100-IMG0003", "perseverance-100-IMG0001"]
    r = rocks.collect(tmp_root)[0]
    assert r["grok_score"] == 8 and r["credit"] == "NASA/JPL-Caltech" and r["page_url"] == "image.html?id=perseverance-100-IMG0002"
    assert rocks.collect(tmp_root)[2]["grok_score"] is None


def test_pool_drops_left_right_twins_and_caps_size(tmp_root):
    left = described(1, ["rock"], ["rocks"], camera="FRONT_HAZCAM_LEFT_A", imageid="FLF_100_0001_X")
    right = described(2, ["rock"], ["rocks"], camera="FRONT_HAZCAM_RIGHT_A", imageid="FRF_100_0001_X")
    seed(tmp_root, [left, right])
    assert len(rocks.collect(tmp_root)) == 1
    seed(tmp_root, [described(i, ["rock"], ["rocks"], imageid=f"ABC_{i:04d}") for i in range(1, rocks.POOL_MAX + 10)], sol=101)
    assert len(rocks.collect(tmp_root)) == rocks.POOL_MAX


def test_build_writes_pool_with_unofficial_note(tmp_root):
    seed(tmp_root, [described(1, ["rock"], ["rocks"])])
    doc = rocks.build(tmp_root)
    on_disk = json.loads((tmp_root / "data/rocks/rocks.json").read_text())
    assert on_disk == doc and doc["per_week"] == rocks.ROCKS_PER_WEEK == 3
    assert "NASA/JPL" in doc["note"] and "Unofficial" in doc["note"]


def test_shipped_pool_matches_the_archive():
    pool = json.loads((ROOT / "data/rocks/rocks.json").read_text())
    assert pool["rocks"] == rocks.collect(ROOT), "run python3 scripts/build_index.py"
    for r in pool["rocks"]:
        assert r["credit"] and r["page_url"].startswith("image.html?id=") and r["image_url"].startswith("https://")


def test_moderation_file_shape():
    m = json.loads((ROOT / "data/rocks/moderation.json").read_text())
    assert isinstance(m["hidden"], list) and isinstance(m["blocked_terms"], list)
    assert all(isinstance(x, str) and x == x.lower() for x in m["hidden"] + m["blocked_terms"])


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_rocks_node_tests():
    tests = sorted(str(p) for p in (ROOT / "tests/api").glob("rocks*.test.js"))
    assert len(tests) == 2
    r = subprocess.run(["node", "--test", *tests], cwd=ROOT, capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stdout[-3000:] + r.stderr[-2000:]


def test_page_wiring_credit_unofficial_note_and_nav():
    html = (ROOT / "rocks.html").read_text(encoding="utf-8")
    assert "Name That Rock" in html and "Unofficial" in html
    assert "NASA&rsquo;s science teams name the rocks and targets they study themselves" in html
    assert 'src="assets/rocks.js"' in html and 'href="assets/rocks.css"' in html
    assert '<a href="rocks.html" aria-current="page">Name that rock</a>' in html
    assert "not affiliated with NASA" in html
    js = (ROOT / "assets/rocks.js").read_text(encoding="utf-8")
    assert "textContent" in js and "innerHTML" not in js.replace("MD.footer", "")        # names are never inserted as HTML
    assert 'maxlength: NAME_MAX' in js and "rock.credit" in js and "rock.page_url" in js
    css = (ROOT / "assets/rocks.css").read_text(encoding="utf-8")
    assert "prefers-reduced-motion" in css and "min-height: 44px" in css
    assert "rocks.html" in (ROOT / "sitemap.xml").read_text(encoding="utf-8")


def test_new_files_ship_in_the_vercel_deployment():
    for need in ("rocks.html", "assets/rocks.js", "assets/rocks.css", "api/rocks.js", "api/_lib/rocks.js", "api/_lib/detective.js", "api/votes.js",
                 "api/dataset.js", "package.json", "data/rocks/rocks.json", "data/rocks/moderation.json", "plan/index.html", "science/index.html"):
        assert (ROOT / need).exists() and vercel_manifest.is_site_file(need), need


def test_docs_explain_limits_and_moderation():
    doc = (ROOT / "docs/name-that-rock.md").read_text(encoding="utf-8")
    for needle in ("2 to 30", "moderation.json", "hidden", "BLOB_READ_WRITE_TOKEN", "unofficial"):
        assert needle in doc, needle
