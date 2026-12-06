"""Smoke test of the shipped site data: JSON validity, index consistency, required pages, no binary images."""
import json
import re
import shutil
import xml.etree.ElementTree as ET
from pathlib import Path

import build_index
from conftest import ROOT

REQUIRED = ["id", "rover", "sol", "imageid", "camera", "image", "thumb", "credit"]


def test_all_json_valid_and_sol_files_well_formed():
    files = list((ROOT / "data").rglob("*.json")) + [ROOT / "site.json"]
    assert files
    for f in files:
        json.loads(f.read_text(encoding="utf-8"))
    n = 0
    for f in (ROOT / "data" / "sols").rglob("*.json"):
        doc = json.loads(f.read_text())
        assert f.parent.name == doc["rover"] and f.stem == str(doc["sol"])
        for im in doc["images"]:
            n += 1
            assert all(im.get(k) for k in REQUIRED), im["id"]
            assert im["image"].startswith("https://") and im["id"] == f"{im['rover']}-{im['sol']}-{im['imageid']}"
            d = im.get("description")
            if d:
                assert d["text"] and d["provider"] and d["generated_at"] and d["label"] and d["source"] in ("ai", "sample")
                if d["provider"] == "sample":
                    assert d["source"] == "sample" and "Sample" in d["label"]
                    assert "not Grok output" in d["label"]
                else:
                    assert d["provider"] in ("grok-bot", "xai") and d["label"].startswith("Described by Grok")
    assert n > 0


def test_rebuild_matches_committed_index(tmp_path):
    root = tmp_path / "site"
    shutil.copytree(ROOT / "data", root / "data")
    shutil.copy(ROOT / "site.json", root / "site.json")
    build_index.build(root)
    for name in ["manifest.json", "latest.json"]:
        a = json.loads((root / "data/index" / name).read_text())
        b = json.loads((ROOT / "data/index" / name).read_text())
        a.pop("generated_at"); b.pop("generated_at")
        assert a == b, f"{name} is stale: run python3 scripts/build_index.py"
    for p in (ROOT / "data/index").glob("search-*.json"):
        assert json.loads(p.read_text()) == json.loads((root / "data/index" / p.name).read_text())


def test_manifest_references_exist():
    m = json.loads((ROOT / "data/index/manifest.json").read_text())
    for rover, r in m["rovers"].items():
        assert r["total"] == sum(s["count"] for s in r["sols"])
        for s in r["shards"]:
            assert (ROOT / "data/index" / s["file"]).exists()
        for s in r["sols"]:
            assert (ROOT / f"data/sols/{rover}/{s['sol']}.json").exists()


def test_pages_feed_sitemap_and_assets():
    for page in ["index.html", "image.html", "about.html", ".nojekyll", "assets/style.css", "assets/app.js", "assets/image.js",
                 "assets/search.js", "assets/common.js", "assets/map.js", "assets/map.css", "assets/vendor/leaflet.js", "globe.html", "assets/globe.js", "assets/globe.css", "assets/vendor/three/three.module.min.js", "assets/vendor/three/OrbitControls.js", "assets/globe/mars-color-2048.jpg", "assets/globe/mars-color-4096.jpg", "assets/globe/mars-height-1024.png", "assets/globe/mars-height-2048.png", "assets/favicon.svg", "assets/og.png", "feed.xml", "sitemap.xml", "LICENSE"]:
        assert (ROOT / page).exists(), page
    for page in ["index.html", "image.html", "about.html", "map.html", "globe.html"]:
        html = (ROOT / page).read_text()
        assert 'lang="en"' in html and "viewport" in html and "og:title" in html and "canonical" in html
        # relative paths only for local assets (so /mars-diary/ and a custom domain root both work)
        for ref in re.findall(r'(?:src|href)="([^"]+)"', html):
            if ref.startswith(("http", "#", "mailto:")):
                continue
            assert not ref.startswith("/"), f"{page}: absolute path {ref}"
    ET.parse(ROOT / "feed.xml"); ET.parse(ROOT / "sitemap.xml")
    footer = (ROOT / "assets/common.js").read_text()
    assert "Built by David Adam Shirley" in footer and "@xdas83" in footer


# Narrow, documented exemption: the Landing Scout heatmap layers are derived MOLA/SWIM grids (0.5 degree cells,
# 720x240 px, 8-bit grey+alpha) written by scripts/plan/build_landing_data.py. They are computed data, not NASA
# photographs, and are fetched by plan/landing.html as raster layers. Only PNGs directly in this folder are exempt.
DERIVED_GRID_DIR = Path("data/plan/landing/grid")


def test_no_binary_images_or_secrets_in_repo():
    bad = [p for p in ROOT.rglob("*") if p.is_file() and ".git" not in p.parts and "logs" not in p.parts
           and p.suffix.lower() in (".jpg", ".jpeg", ".png", ".gif", ".webp") and p.name != "og.png" and "docs" not in p.parts and "globe" not in p.parts and "timelapse" not in p.parts
           and p.relative_to(ROOT).parent != DERIVED_GRID_DIR]
    assert bad == []
    for p in ROOT.rglob("*"):
        if p.is_file() and p.suffix in (".py", ".js", ".md", ".yml", ".json", ".html", ".sh") and ".git" not in p.parts:
            t = p.read_text(errors="ignore")
            assert not re.search(r"xai-[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}", t), p
