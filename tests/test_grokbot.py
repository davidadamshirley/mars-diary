import json
import subprocess

import build_index
import merge_results as M
import prepare_batch as PB
from conftest import make_image
from mdlib.common import DEFAULT_CONFIG, load_sol, save_sol

DESC = "A pale rock sits on flat, sandy ground. Small dark pits appear to cover its surface."


def cfg(n=20):
    c = json.loads(json.dumps(DEFAULT_CONFIG))
    c["grokbot"]["batch_size"] = n
    return c


def seed(root):
    save_sol(root, {"rover": "perseverance", "sol": 100, "earth_date": "2026-01-01", "images": [
        make_image(sol=100, n=1, camera="NAVCAM_LEFT"), make_image(sol=100, n=2, camera="NAVCAM_LEFT"),
        make_image(sol=100, n=3, camera="MCZ_LEFT")]})
    save_sol(root, {"rover": "curiosity", "sol": 90, "earth_date": "2025-12-01", "images": [
        make_image("curiosity", 90, 4, camera="MAHLI"), make_image("curiosity", 90, 6, camera="MAHLI"),
        make_image("curiosity", 90, 5, camera="MAST_LEFT", description={"text": "x" * 50, "source": "sample", "provider": "sample"})]})


def good(iid, **kw):
    d = {"id": iid, "description": DESC, "tags": ["rock", "sand", "pits"], "features": ["rocks", "sand"], "quality": "ok"}
    d.update(kw)
    return d


def write_results(root, fname, results, **kw):
    (root / "results").mkdir(exist_ok=True)
    doc = {"schema": 1, "date": fname, "generated_at": "2026-12-06T07:00:00Z", "results": results}
    doc.update(kw)
    (root / "results" / f"{fname}.json").write_text(json.dumps(doc))


# ------------------------------------------------------------- prepare

def test_prepare_selects_variety_newest_first_and_skips_described(tmp_root):
    seed(tmp_root)
    p = PB.prepare(tmp_root, cfg(3), today="2026-12-06", log=lambda *_: None)
    doc = json.loads(p.read_text())
    ids = [i["id"] for i in doc["items"]]
    assert len(ids) == 3 and doc["date"] == "2026-12-06"
    # round robin across cameras (MCZ, NAVCAM), not both navcams first
    assert ids[:2] == ["perseverance-100-IMG0003", "perseverance-100-IMG0001"]
    assert "curiosity-90-IMG0005" not in ids                      # already described
    it = doc["items"][0]
    assert set(it) == {"id", "rover", "sol", "earth_date", "camera", "camera_name", "image_url", "nasa_caption", "page_url"}
    assert it["image_url"].startswith("https://") and it["camera_name"] == "Mastcam-Z (left)"


def test_prepare_is_idempotent_and_runs_fetch_once(tmp_root):
    seed(tmp_root)
    calls = []
    p1 = PB.prepare(tmp_root, cfg(), today="2026-12-06", fetch=lambda: calls.append(1), log=lambda *_: None)
    before = p1.read_text()
    p2 = PB.prepare(tmp_root, cfg(), today="2026-12-06", fetch=lambda: calls.append(1), log=lambda *_: None)
    assert p1 == p2 and p2.read_text() == before and calls == [1]


def test_prepare_skips_ids_pending_from_other_days(tmp_root):
    seed(tmp_root)
    PB.prepare(tmp_root, cfg(2), today="2026-12-05", log=lambda *_: None)
    p = PB.prepare(tmp_root, cfg(20), today="2026-12-06", log=lambda *_: None)
    first = {i["id"] for i in json.loads((tmp_root / "pending" / "2026-12-05.json").read_text())["items"]}
    second = {i["id"] for i in json.loads(p.read_text())["items"]}
    assert not first & second and len(first | second) == 5


def test_prepare_nothing_to_do(tmp_root):
    assert PB.prepare(tmp_root, cfg(), today="2026-12-06", log=lambda *_: None) is None


# --------------------------------------------------------------- merge

class FakeGit:
    def __init__(self, staged=True, fail=None):
        self.calls, self.staged, self.fail = [], staged, fail

    def __call__(self, cmd, **kw):
        self.calls.append(cmd[1:])
        rc = 0
        if cmd[1:3] == ["diff", "--cached"]:
            rc = 1 if self.staged else 0
        if self.fail and cmd[1] == self.fail:
            rc = 1
        return subprocess.CompletedProcess(cmd, rc, "", "boom")


def prep(root, n=20):
    seed(root)
    return PB.prepare(root, cfg(n), today="2026-12-06", log=lambda *_: None)


def test_merge_valid_and_rejects(tmp_root):
    prep(tmp_root)
    results = [
        good("perseverance-100-IMG0001"),
        good("perseverance-100-IMG0002", description="Too short."),
        good("perseverance-100-IMG0003", tags=["Rock", "sand", "pits"]),
        good("curiosity-90-IMG0004", features=["unicorn"]),
        good("curiosity-90-IMG9999"),                                              # not in pending
        good("perseverance-100-IMG0001"),                                          # duplicate
        {"id": "curiosity-90-IMG0006", "skipped": True, "reason": "image would not load"},
    ]
    write_results(tmp_root, "2026-12-06", results)
    out = []
    git = FakeGit()
    rc = M.run(tmp_root, cfg(), ["2026-12-06"], push=True, runner=git, log=out.append)
    assert rc == 0
    d = load_sol(tmp_root, "perseverance", 100)["images"]
    desc = d[0]["description"]
    assert desc["provider"] == "grok-bot" and desc["label"] == "Described by Grok" and desc["model"] == "grok (Grok Bot)"
    assert desc["generated_at"] == "2026-12-06T07:00:00Z" and desc["source"] == "ai" and desc["text"] == DESC
    assert not d[1].get("description") and not d[2].get("description")
    assert not load_sol(tmp_root, "curiosity", 90)["images"][0].get("description")
    text = "\n".join(out)
    for frag in ("IMG0002", "length", "lowercase", "vocabulary", "IMG9999", "duplicate", "skipped by routine"):
        assert frag in text
    done = tmp_root / "pending" / "done"
    assert (done / "2026-12-06.json").exists() and (done / "2026-12-06.results.json").exists()
    assert (done / "2026-12-06.rejected.json").exists()
    assert not (tmp_root / "results" / "2026-12-06.json").exists()
    # index rebuilt
    man = json.loads((tmp_root / "data/index/manifest.json").read_text())
    assert man["described_images"] == 2        # 1 new + 1 sample
    # git: add, commit with message, pull --rebase, push
    names = [c[0] for c in git.calls]
    assert names == ["add", "diff", "commit", "pull", "push"]
    assert git.calls[2][-1] == "Grok descriptions 2026-12-06 (1 images)" and git.calls[3] == ["pull", "--rebase", "--quiet"]


def test_merge_no_push_and_nothing_staged(tmp_root):
    prep(tmp_root)
    write_results(tmp_root, "2026-12-06", [good("perseverance-100-IMG0001")])
    git = FakeGit()
    M.run(tmp_root, cfg(), ["2026-12-06"], push=False, runner=git, log=lambda *_: None)
    assert [c[0] for c in git.calls] == ["add", "diff", "commit"]
    prep_again = FakeGit(staged=False)
    assert M.commit_and_push(tmp_root, "m", push=True, runner=prep_again, log=lambda *_: None) is False


def test_merge_invalid_file_and_missing_results(tmp_root):
    prep(tmp_root)
    git = FakeGit()
    assert M.run(tmp_root, cfg(), ["2026-12-06"], runner=git, log=lambda *_: None) == 1      # no results yet
    (tmp_root / "results").mkdir()
    (tmp_root / "results" / "2026-12-06.json").write_text("{not json")
    assert M.run(tmp_root, cfg(), ["2026-12-06"], runner=git, log=lambda *_: None) == 1
    assert (tmp_root / "pending" / "2026-12-06.json").exists() and git.calls == []             # nothing consumed
    write_results(tmp_root, "2026-12-06", [good("perseverance-100-IMG0001")], date="2026-01-01")
    assert M.run(tmp_root, cfg(), ["2026-12-06"], runner=git, log=lambda *_: None) == 1
    write_results(tmp_root, "2026-12-06", [good("perseverance-100-IMG0001")], generated_at="")
    assert M.run(tmp_root, cfg(), ["2026-12-06"], runner=git, log=lambda *_: None) == 1


def test_merge_summaries_and_all(tmp_root):
    prep(tmp_root)
    summ = [{"rover": "perseverance", "sol": 100, "text": "Perseverance looked at rocks and sand on flat ground today."},
            {"rover": "perseverance", "sol": 5, "text": "Perseverance looked at rocks and sand on flat ground today."}]
    write_results(tmp_root, "2026-12-06", [good("perseverance-100-IMG0001")], summaries=summ)
    out = []
    M.run(tmp_root, cfg(), None, push=False, runner=FakeGit(), log=out.append)       # --all
    doc = load_sol(tmp_root, "perseverance", 100)
    assert doc["summary"]["label"] == "Summarised by Grok" and doc["summary"]["provider"] == "grok-bot"
    assert any("summary:perseverance" in o and "not in pending" in o for o in out)


def test_validators_edges():
    ids = {"a"}
    ok = lambda **kw: M.validate_item(good("a", **kw), ids)[0] is not None  # noqa: E731
    assert ok() and not ok(quality="great") and not ok(tags=["a", "b"]) and not ok(tags=["a"] * 3)
    assert not ok(tags=[f"t{i}" for i in range(11)]) and not ok(description="x" * 401)
    assert not ok(description="One. Two. Three. Four sentences are too many for this limit okay.")
    assert ok(features=[])


def test_merge_diary_entries_optional_field(tmp_root):
    prep(tmp_root)
    entry = {"rover": "perseverance", "sol": 100, "headline": "Pale rocks and pits near the rover",
             "text": "Perseverance looked at pale rocks and sandy ground. A close-up showed small dark pits on one rock."}
    bad = [{"rover": "perseverance", "sol": 5, "text": entry["text"]}, {"rover": "perseverance", "sol": 100, "text": "Too short."},
           {"rover": "perseverance", "sol": 100, "text": entry["text"], "headline": "x"}]
    write_results(tmp_root, "2026-12-06", [good("perseverance-100-IMG0001")], diary_entries=[entry, *bad])
    out = []
    M.run(tmp_root, cfg(), None, push=False, runner=FakeGit(), log=out.append)
    d = load_sol(tmp_root, "perseverance", 100)["diary"]
    assert d["text"] == entry["text"] and d["headline"] == entry["headline"]
    assert d["source"] == "ai" and d["provider"] == "grok-bot" and d["label"] == "Written by Grok from NASA raw images"
    assert sum("diary:perseverance" in o for o in out) == 3 and any("not in pending" in o for o in out)
    # never overwritten, and the field stays optional
    again = M.merge_one(tmp_root, json.loads((tmp_root / "pending" / "done" / "2026-12-06.pending.json").read_text()) if (tmp_root / "pending" / "done" / "2026-12-06.pending.json").exists() else {"items": [{"id": "perseverance-100-IMG0001", "rover": "perseverance", "sol": 100}]},
                        {"generated_at": "2026-12-07T00:00:00Z", "results": [], "diary_entries": [{**entry, "text": "Different words entirely. A second sentence follows here to pass the length check, as it needs eighty characters."}]}, log=lambda *_: None)
    assert any("already exists" in why for _, why in again["rejected"]) and load_sol(tmp_root, "perseverance", 100)["diary"]["text"] == entry["text"]
