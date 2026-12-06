import json
from pathlib import Path

import backfill
import fetch
from conftest import make_image
from mdlib import nasa
from mdlib.common import DEFAULT_CONFIG, load_sol


class FakeClient:
    """Serves pages from in-memory lists; mimics the (unfilterable) Perseverance feed and filterable Curiosity feed."""

    def __init__(self, pers=(), cur=()):
        self.pers = sorted(pers, key=lambda r: -r["sol"])
        self.cur = sorted(cur, key=lambda r: -r["sol"])
        self.calls = []

    def _raw_p(self, r):
        return {"imageid": r["imageid"], "sol": r["sol"], "camera": {"instrument": r["camera"]}, "sample_type": "Full",
                "image_files": {"medium": r["image"], "large": r["image_large"], "small": r["thumb"], "full_res": r["full_res"]},
                "date_taken_utc": r["date_taken"], "title": "t", "caption": "c", "link": r["nasa_url"], "credit": "NASA/JPL-Caltech"}

    def _raw_c(self, r):
        return {"imageid": r["imageid"], "sol": r["sol"], "instrument": r["camera"], "url": r["image"], "https_url": r["image"],
                "date_taken": r["date_taken"], "title": "t", "description": "d", "link": "/raw_images/1", "is_thumbnail": False,
                "extended": {"sample_type": "full"}}

    def perseverance_page(self, page, num=100):
        self.calls.append(("p", page))
        chunk = self.pers[page * num:(page + 1) * num]
        return {"images": [self._raw_p(r) for r in chunk], "total_results": len(self.pers)}

    def curiosity_page(self, page, per_page=100, sol=None):
        self.calls.append(("c", page, sol))
        rows = [r for r in self.cur if sol is None or r["sol"] == sol]
        chunk = rows[page * per_page:(page + 1) * per_page]
        return {"items": [self._raw_c(r) for r in chunk], "more": (page + 1) * per_page < len(rows)}


def cfg(**fetch_over):
    c = json.loads(json.dumps(DEFAULT_CONFIG))
    c["fetch"].update(max_per_camera_per_sol=50, per_page=10, request_delay_s=0)
    c["fetch"].update(fetch_over)
    return c


def imgs(rover, sol, n, cams=("A",), start=0):
    return [make_image(rover, sol, start + i, camera=cams[i % len(cams)]) for i in range(n)]


def test_select_dedupes_and_caps_per_camera():
    recs = imgs("perseverance", 5, 12, cams=("A", "B"))
    out = fetch.select_new(recs + recs[:3], set(), max_total=100, max_per_camera_per_sol=2)
    assert len(out) == 4 and len({r["id"] for r in out}) == 4
    assert {r["camera"] for r in out} == {"A", "B"}


def test_select_skips_existing_and_total_cap_round_robin():
    recs = imgs("perseverance", 5, 6, ("A", "B", "C")) + imgs("perseverance", 6, 3, ("A",), start=100)
    out = fetch.select_new(recs, {recs[0]["id"]}, max_total=4, max_per_camera_per_sol=5)
    assert len(out) == 4 and recs[0]["id"] not in {r["id"] for r in out}
    assert max(r["sol"] for r in out) == 6          # newest sol is served first
    assert len({(r["sol"], r["camera"]) for r in out}) >= 3  # spread, not one camera


def test_spread_is_deterministic_and_even():
    assert fetch._spread(list(range(10)), 5) == [0, 2, 4, 6, 8]
    assert fetch._spread([1, 2], 5) == [1, 2]


def test_first_run_takes_only_newest_sol(tmp_root):
    client = FakeClient(pers=imgs("perseverance", 10, 5) + imgs("perseverance", 9, 5, start=50),
                        cur=imgs("curiosity", 20, 4, ("X",)) + imgs("curiosity", 19, 4, ("X",), start=50))
    s = fetch.run(tmp_root, client, cfg(), ["perseverance", "curiosity"], log=lambda *_: None)
    assert s["perseverance"]["added"] == 5 and s["curiosity"]["added"] == 4
    st = fetch.load_state(tmp_root)
    assert st["perseverance"]["last_sol"] == 10 and st["curiosity"]["last_sol"] == 20
    assert len(load_sol(tmp_root, "perseverance", 10)["images"]) == 5
    assert load_sol(tmp_root, "perseverance", 9)["images"] == []


def test_incremental_second_run_adds_only_new(tmp_root):
    pers = imgs("perseverance", 10, 5)
    client = FakeClient(pers=pers)
    fetch.run(tmp_root, client, cfg(), ["perseverance"], log=lambda *_: None)
    again = fetch.run(tmp_root, FakeClient(pers=pers), cfg(), ["perseverance"], log=lambda *_: None)
    assert again["perseverance"]["added"] == 0                      # idempotent
    newer = pers + imgs("perseverance", 11, 3, start=70) + imgs("perseverance", 10, 2, start=90)
    third = fetch.run(tmp_root, FakeClient(pers=newer), cfg(), ["perseverance"], log=lambda *_: None)
    assert third["perseverance"]["added"] == 5                       # new sol + late arrivals in overlap sol
    assert fetch.load_state(tmp_root)["perseverance"]["last_sol"] == 11
    assert len(load_sol(tmp_root, "perseverance", 10)["images"]) == 7


def test_run_respects_per_run_cap(tmp_root):
    client = FakeClient(pers=imgs("perseverance", 10, 30, ("A", "B", "C")))
    s = fetch.run(tmp_root, client, cfg(max_per_rover_per_run=7, max_per_camera_per_sol=50), ["perseverance"], log=lambda *_: None)
    assert s["perseverance"]["added"] == 7


def test_curiosity_missed_sols_filled(tmp_root):
    st = fetch.load_state(tmp_root); st["curiosity"]["last_sol"] = 18; fetch.save_state(tmp_root, st)
    cur = [r for s in (17, 18, 19, 20) for r in imgs("curiosity", s, 2, start=s * 10)]
    s = fetch.run(tmp_root, FakeClient(cur=cur), cfg(), ["curiosity"], log=lambda *_: None)
    assert s["curiosity"]["added"] == 8                    # floor = last_sol - overlap = 17 -> sols 17..20
    assert fetch.load_state(tmp_root)["curiosity"]["last_sol"] == 20


def test_perseverance_pagination_stops_at_floor():
    pers = [r for s in range(1, 60) for r in imgs("perseverance", s, 5, start=s * 10)]
    client = FakeClient(pers=pers)
    recs, newest = fetch.collect_perseverance(client, 55, None, per_page=10, max_pages=100)
    assert newest == 59 and {r["sol"] for r in recs} == set(range(55, 60))
    assert len(client.calls) <= 6                           # did not walk the whole feed


def test_find_start_page_binary_search():
    pers = [r for s in range(1, 200) for r in imgs("perseverance", s, 5, start=s * 10)]
    client = FakeClient(pers=pers)
    page = fetch.find_perseverance_start_page(client, 100, 10)
    sols = nasa.page_sols("perseverance", client.perseverance_page(page, 10))
    assert min(sols) <= 100
    prev = nasa.page_sols("perseverance", client.perseverance_page(page - 1, 10))
    assert min(prev) > 100


def test_backfill_resume_and_force(tmp_root):
    cur = [r for s in (1, 2, 3) for r in imgs("curiosity", s, 3, start=s * 10)]
    c1 = FakeClient(cur=cur)
    backfill.run(tmp_root, c1, cfg(), "curiosity", 1, 2, max_per_sol=5, log=lambda *_: None)
    assert len(load_sol(tmp_root, "curiosity", 1)["images"]) == 3
    c2 = FakeClient(cur=cur)
    backfill.run(tmp_root, c2, cfg(), "curiosity", 1, 3, max_per_sol=5, log=lambda *_: None)
    assert {c[2] for c in c2.calls} == {3}                  # only the unfinished sol was fetched
    r = backfill.run(tmp_root, FakeClient(cur=cur), cfg(), "curiosity", 1, 3, max_per_sol=5, log=lambda *_: None)
    assert r["added"] == 0


def test_backfill_perseverance_range(tmp_root):
    pers = [r for s in range(1, 40) for r in imgs("perseverance", s, 4, start=s * 10)]
    backfill.run(tmp_root, FakeClient(pers=pers), cfg(), "perseverance", 20, 22, max_per_sol=2, log=lambda *_: None)
    for s in (20, 21, 22):
        assert len(load_sol(tmp_root, "perseverance", s)["images"]) == 2
    assert load_sol(tmp_root, "perseverance", 23)["images"] == []
    assert json.loads((tmp_root / "data" / "backfill.json").read_text())["perseverance"] == [20, 21, 22]
