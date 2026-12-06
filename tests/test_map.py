"""Mars map data: NASA waypoint parsing, image placement, traverse simplification, map.json."""
import json
import shutil

import pytest

import build_index
from conftest import ROOT
from mdlib import mapdata as M
from mdlib import nasa

WP = {"type": "FeatureCollection", "features": [
    {"properties": {"RMC": "3_0", "site": 3, "drive": 0, "sol": 13, "lat": 18.4, "lon": 77.4}},
    {"properties": {"RMC": "3_110", "site": 3, "drive": 110, "sol": 14, "lat": 18.5, "lon": 77.5}},
    {"properties": {"RMC": "4_0", "site": 4, "drive": 0, "sol": 20, "lat": 18.6, "lon": 77.6}},
    {"properties": {"RMC": "bad", "sol": 21, "lat": -9999, "lon": -9999}},
    {"properties": {"RMC": "5_0", "sol": 22, "lat": None, "lon": 77.7}},
]}


def test_parse_waypoints_skips_bad_rows():
    pts = M.parse_waypoints(WP)
    assert pts == {"3_0": [18.4, 77.4, 13], "3_110": [18.5, 77.5, 14], "4_0": [18.6, 77.6, 20]}


def test_locate_exact_site_drive_then_approx():
    pts = M.parse_waypoints(WP)
    exact = M.locate(pts, 3, 110, 14)
    assert exact["q"] == "exact" and (exact["lat"], exact["lon"]) == (18.5, 77.5)
    # drive 50 within site 3 has no waypoint: nearest earlier drive of the same site
    near = M.locate(pts, 3, 50, 14)
    assert near["q"] == "approx" and near["lat"] == 18.4
    # unknown site: latest waypoint at or before the sol
    by_sol = M.locate(pts, 99, 1, 21)
    assert by_sol["q"] == "approx" and by_sol["lat"] == 18.6
    # no site/drive at all (processed products): same sol fallback
    assert M.locate(pts, None, None, 15)["lat"] == 18.5
    assert M.locate(pts, None, None, 1) is None
    assert M.locate({}, 3, 0, 13) is None


def test_traverse_merges_joined_segments_and_simplifies():
    straight = [[0.0, 0.0], [0.0001, 0.00000001], [0.0002, 0.0], [0.0003, 0.0]]
    payload = {"features": [
        {"geometry": {"type": "LineString", "coordinates": straight}},
        {"geometry": {"type": "LineString", "coordinates": [[0.0003, 0.0], [0.0003, 0.001]]}},
        {"geometry": {"type": "LineString", "coordinates": [[5.0, 5.0], [5.1, 5.0]]}},
        {"geometry": {"type": "Point", "coordinates": [1, 1]}},
    ]}
    lines = M.parse_traverse(payload)
    assert len(lines) == 2                      # first two joined, third separate
    assert lines[0][0] == [0.0, 0.0] and lines[0][-1] == [0.0003, 0.001]
    assert len(lines[0]) == 3                   # collinear points dropped, corner kept


def test_refresh_keeps_stored_files_when_download_is_too_small(tmp_path):
    big = {"features": [{"properties": {"RMC": f"1_{i}", "sol": i, "lat": 1 + i / 1e4, "lon": 2.0}} for i in range(80)]}
    trav = {"features": [{"geometry": {"type": "LineString", "coordinates": [[2.0, 1.0], [2.001, 1.001]]}}]}
    feed = {M.FEEDS["curiosity"]["waypoints"]: big, M.FEEDS["curiosity"]["traverse"]: trav}
    assert M.refresh_rover(tmp_path, "curiosity", getter=feed.__getitem__, log=lambda *_: None)
    stored = json.loads(M.waypoints_path(tmp_path, "curiosity").read_text())
    assert len(stored["points"]) == 80 and stored["last_sol"] == 79
    tiny = {M.FEEDS["curiosity"]["waypoints"]: {"features": big["features"][:3]}, M.FEEDS["curiosity"]["traverse"]: trav}
    assert not M.refresh_rover(tmp_path, "curiosity", getter=tiny.__getitem__, log=lambda *_: None)
    assert len(json.loads(M.waypoints_path(tmp_path, "curiosity").read_text())["points"]) == 80


def test_refresh_all_never_raises_on_network_errors(tmp_path):
    def boom(url):
        raise OSError("offline")
    lines = []
    M.refresh_all(tmp_path, getter=boom, log=lines.append)
    assert len(lines) == 2 and all("using stored files" in x for x in lines)


def test_parsers_keep_site_and_drive(pers_page, cur_page):
    p = nasa.parse_perseverance({**pers_page["images"][0], "site": 93, "drive": "12"})
    assert p["site"] == 93 and p["drive"] == 12
    q = nasa.parse_perseverance({**pers_page["images"][0], "site": None, "drive": "UNK"})
    assert "site" not in q and "drive" not in q
    c = nasa.parse_curiosity({**cur_page["items"][0], "site": 127, "drive": 468})
    assert c["site"] == 127 and c["drive"] == 468


def _doc(rover, sol, images):
    return {"rover": rover, "sol": sol, "earth_date": "2026-12-01", "images": images}


def _img(rover, sol, imageid, described=True, **kw):
    im = {"id": f"{rover}-{sol}-{imageid}", "rover": rover, "sol": sol, "imageid": imageid, "camera": "NAVCAM_LEFT",
          "image": "https://x/i.jpg", "thumb": "https://x/t.jpg", "credit": "NASA", "earth_date": "2026-12-01", **kw}
    if described:
        im["description"] = {"text": "A flat plain.", "provider": "grok-bot", "source": "ai", "label": "Described by Grok",
                             "generated_at": "2026-12-06T00:00:00Z", "tags": ["a", "b", "c"], "features": []}
    return im


def test_fill_locations_looks_up_site_drive_and_builds_map(tmp_root):
    from mdlib.common import save_sol
    save_sol(tmp_root, _doc("perseverance", 14, [
        _img("perseverance", 14, "A", site=3, drive=110),          # site/drive known
        _img("perseverance", 14, "B"),                              # described, needs lookup
        _img("perseverance", 14, "C", described=False),            # undescribed: no lookup, no loc
    ]))
    M.write_json(M.waypoints_path(tmp_root, "perseverance"), {"rover": "perseverance", "last_sol": 20, "points": M.parse_waypoints(WP)})
    asked = []

    def getter(url):
        asked.append(url)
        return {"image": [{"imageid": "B", "site": 4, "drive": "0"}]}

    n = M.fill_locations(tmp_root, getter=getter, log=lambda *_: None)
    assert n == 2 and len(asked) == 1 and "id=B" in asked[0]
    from mdlib.common import load_sol
    ims = {i["imageid"]: i for i in load_sol(tmp_root, "perseverance", 14)["images"]}
    assert ims["A"]["loc"] == {"lat": 18.5, "lon": 77.5, "q": "exact"}
    assert ims["B"]["loc"]["lat"] == 18.6 and ims["B"]["site"] == 4
    assert "loc" not in ims["C"]
    assert M.fill_locations(tmp_root, getter=getter, log=lambda *_: None) == 0  # idempotent, no more lookups
    out = M.build_map(tmp_root, now="2026-12-06T00:00:00Z")
    assert out["plotted"] == 2 and out["rovers"]["perseverance"]["plotted_grok"] == 2
    assert out["rovers"]["perseverance"]["current"]["sol"] == 14
    assert {i["id"] for i in out["images"]} == {"perseverance-14-A", "perseverance-14-B"}
    again = M.build_map(tmp_root, now="2099-01-01T00:00:00Z")
    assert again["generated_at"] == "2026-12-06T00:00:00Z"        # unchanged data keeps its timestamp


def test_curiosity_lookup_pages_by_sol():
    pages = [{"items": [{"imageid": "X", "site": 5, "drive": 7}], "more": True},
             {"items": [{"imageid": "Y", "site": 5, "drive": 9}], "more": False}]
    seen = []

    def getter(url):
        seen.append(url)
        return pages[len(seen) - 1]

    got = M.lookup_site_drive("curiosity", 5093, {"X", "Y"}, getter=getter, log=lambda *_: None)
    assert got == {"X": (5, 7), "Y": (5, 9)} and "condition_2=5093%3Asol" in seen[0]


# ---- shipped data ------------------------------------------------------------------

def test_shipped_map_data_is_consistent():
    mp = json.loads((ROOT / "data/index/map.json").read_text())
    assert mp["plotted"] == len(mp["images"]) > 0
    ids = set()
    for rover in ("perseverance", "curiosity"):
        t = json.loads((ROOT / f"data/map/traverse-{rover}.json").read_text())
        assert t["lines"] and t["km"] > 1
        assert mp["rovers"][rover]["current"]["lat"] is not None
        assert json.loads((ROOT / f"data/map/waypoints-{rover}.json").read_text())["points"]
    for im in mp["images"]:
        assert -90 <= im["lat"] <= 90 and 0 <= im["lon"] <= 360 and im["q"] in ("exact", "approx")
        assert im["text"] and im["thumb"].startswith("https://") and im["id"] not in ids
        ids.add(im["id"])
        doc = json.loads((ROOT / f"data/sols/{im['rover']}/{im['sol']}.json").read_text())
        rec = next(i for i in doc["images"] if i["id"] == im["id"])
        assert rec["description"]["text"] == im["text"] and rec["loc"]["lat"] == im["lat"]
    # every described image is plotted
    described = 0
    for f in (ROOT / "data/sols").rglob("*.json"):
        described += sum(1 for i in json.loads(f.read_text())["images"] if i.get("description"))
    assert described == mp["plotted"]


def test_map_json_matches_rebuild(tmp_path):
    root = tmp_path / "site"
    shutil.copytree(ROOT / "data", root / "data")
    shutil.copy(ROOT / "site.json", root / "site.json")
    build_index.build(root)
    a = json.loads((root / "data/index/map.json").read_text())
    b = json.loads((ROOT / "data/index/map.json").read_text())
    a.pop("generated_at"); b.pop("generated_at")
    assert a == b, "map.json is stale: run python3 scripts/locate.py --offline"
