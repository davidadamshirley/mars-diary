import json
import re
import xml.etree.ElementTree as ET

import build_index
from conftest import make_image
from mdlib.common import save_sol
from mdlib.searchlib import stem, token_string, tokenize
from conftest import load_fixture


def d(text, tags, provider="grok-bot", source="ai"):
    return {"text": text, "tags": tags, "features": [], "quality": "ok", "source": source, "provider": provider,
            "model": "m", "generated_at": "2026-01-01T00:00:00Z", "label": "lbl"}


def seed(root):
    save_sol(root, {"rover": "perseverance", "sol": 100, "earth_date": "2026-01-02", "images": [
        make_image(sol=100, n=1, camera="NAVCAM_LEFT", description=d("Layered rocks & sand <b>ripples</b>.", ["layered rock", "sand"])),
        make_image(sol=100, n=2, camera="MCZ_LEFT", description=d("Wheel tracks in dust.", ["wheel tracks"], "sample", "sample")),
        make_image(sol=100, n=3, camera="MCZ_LEFT")], "summary": {"text": "Busy day & more.", "source": "ai", "label": "Summarised by Grok"}})
    save_sol(root, {"rover": "curiosity", "sol": 205, "earth_date": "2026-01-03", "images": [
        make_image("curiosity", 205, 4, camera="MAHLI", description=d("Close view of a pebble.", ["pebble"]))]})
    save_sol(root, {"rover": "curiosity", "sol": 90, "earth_date": "2025-12-01", "images": [make_image("curiosity", 90, 5, camera="MAST_LEFT")]})


def test_tokenisation():
    for w, e in load_fixture("stem_vectors.json")["stem"]:
        assert stem(w) == e, w
    for text, e in load_fixture("stem_vectors.json")["tokenize"]:
        assert " ".join(tokenize(text)) == e
    assert token_string("Rocks rock ROCKS", "sand") == "rock sand"
    assert tokenize("") == [] and tokenize(None) == []


def test_build_creates_expected_files(tmp_root):
    seed(tmp_root)
    m = build_index.build(tmp_root, now="2026-01-05T00:00:00Z")
    idx = tmp_root / "data" / "index"
    assert m["total_images"] == 5 and m["described_images"] == 3 and m["sample_images"] == 1
    man = json.loads((idx / "manifest.json").read_text())
    p = man["rovers"]["perseverance"]
    assert p["sols"][0]["sol"] == 100 and p["sols"][0]["described"] == 2 and p["sols"][0]["cameras"] == {"MCZ_LEFT": 2, "NAVCAM_LEFT": 1}
    assert [s["sol"] for s in man["rovers"]["curiosity"]["sols"]] == [205, 90]       # newest first
    assert {c["code"] for c in p["cameras"]} == {"NAVCAM_LEFT", "MCZ_LEFT"}
    latest = json.loads((idx / "latest.json").read_text())
    card = latest["rovers"]["perseverance"][0]
    assert card["summary"]["text"].startswith("Busy") and 1 <= len(card["strip"]) <= 6
    assert card["strip"][0]["alt"] != ""                                       # alt text always present
    shard = json.loads((idx / p["shards"][0]["file"]).read_text())
    assert len(shard["docs"]) == 2
    doc = next(x for x in shard["docs"] if x["c"] == "NAVCAM_LEFT")
    assert "layer" in doc["t"].split() and "rippl" in doc["x"].split() and "navigation" in doc["k"].split()
    assert next(x for x in shard["docs"] if x["c"] == "MCZ_LEFT")["p"] == 1       # sample flag


def test_shards_split_by_sol_range(tmp_root):
    for sol in (5, 150, 151):
        save_sol(tmp_root, {"rover": "curiosity", "sol": sol, "earth_date": "2026-01-01", "images": [
            make_image("curiosity", sol, 1, camera="MAHLI", description=d("A pebble on sand today.", ["pebble"]))]})
    m = build_index.build(tmp_root)
    shards = m["rovers"]["curiosity"]["shards"]
    assert [(s["sol_min"], s["count"]) for s in shards] == [(0, 1), (100, 2)]


def test_idempotent_and_timestamp_stable(tmp_root):
    seed(tmp_root)
    build_index.build(tmp_root, now="2026-01-05T00:00:00Z")
    snap = {p.name: p.read_text() for p in list((tmp_root / "data" / "index").glob("*")) + [tmp_root / "feed.xml", tmp_root / "sitemap.xml"]}
    build_index.build(tmp_root, now="2026-02-09T00:00:00Z")
    snap2 = {p.name: p.read_text() for p in list((tmp_root / "data" / "index").glob("*")) + [tmp_root / "feed.xml", tmp_root / "sitemap.xml"]}
    assert snap == snap2


def test_rss_is_valid_and_escaped(tmp_root):
    seed(tmp_root)
    build_index.build(tmp_root, now="2026-01-05T00:00:00Z")
    root = ET.parse(tmp_root / "feed.xml").getroot()
    assert root.tag == "rss" and root.get("version") == "2.0"
    ch = root.find("channel")
    assert ch.find("link").text == "https://example.org/diary/"
    items = ch.findall("item")
    assert len(items) == 2
    first = items[0]
    assert first.find("title").text.startswith("Curiosity") or first.find("title").text.startswith("Perseverance")
    for it in items:
        assert it.find("guid").text and it.find("pubDate").text and it.find("link").text.startswith("https://example.org/diary/index.html?rover=")
    desc = "".join(i.find("description").text for i in items)
    assert "<b>" not in desc and "&lt;b&gt;ripples" in desc        # model text is escaped inside the HTML payload
    assert "&amp;" in desc and "<p>" in desc                       # but the payload itself is HTML


def test_sitemap_valid_and_absolute(tmp_root):
    seed(tmp_root)
    build_index.build(tmp_root, now="2026-01-05T00:00:00Z")
    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    locs = [e.text for e in ET.parse(tmp_root / "sitemap.xml").getroot().findall("s:url/s:loc", ns)]
    assert locs[0] == "https://example.org/diary/" and "https://example.org/diary/about.html" in locs
    assert sum("image.html?id=" in x for x in locs) == 3
    assert all(re.match(r"https://example\.org/diary/", x) for x in locs)


def test_stamp_html_updates_base_url(tmp_root):
    (tmp_root / "index.html").write_text("<head><!--seo:start-->\nold\n<!--seo:end--></head>")
    build_index.build(tmp_root)
    t = (tmp_root / "index.html").read_text()
    assert 'rel="canonical" href="https://example.org/diary/"' in t and "https://example.org/diary/assets/og.png" in t and "old" not in t
