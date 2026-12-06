"""Citizen Mars Detective: oddity fields in the Grok batch flow, the dataset build, page wiring."""
import json
import re

import build_index
import merge_results as M
import prepare_batch as PB
from conftest import ROOT, make_image
from mdlib import oddities
from mdlib.common import load_sol, save_sol
from test_grokbot import DESC, FakeGit, cfg, good, prep, seed, write_results


def odd(score=8, reason="A rock face covered in small round pits unlike its neighbours."):
    return {"oddity_score": score, "oddity_reason": reason}


# ------------------------------------------------------------ validation

def test_validate_oddity_accepts_and_rejects():
    ok, why = M.validate_oddity(odd())
    assert why is None and ok["oddity_score"] == 8
    assert M.validate_oddity({}) == (None, None)                      # optional for normal items
    assert M.validate_oddity({}, required=True)[1]
    for bad in (odd(score="8"), odd(score=11), odd(score=-1), odd(score=True), odd(score=7.5),
                {"oddity_score": 5}, {"oddity_reason": "A long enough reason here."},
                odd(reason="short"), odd(reason="x" * 161), odd(reason=5), odd(reason="=HYPERLINK(1)"),
                odd(reason="One. Two. Three sentences here.")):
        assert M.validate_oddity(bad)[1], bad
    assert M.validate_oddity(odd(reason="  Spaced \n out   line of text. "))[0]["oddity_reason"] == "Spaced out line of text."


def test_merge_stores_oddity_fields_and_rejects_bad_ones(tmp_root):
    prep(tmp_root)
    write_results(tmp_root, "2026-12-06", [
        good("perseverance-100-IMG0001", **odd(9)),
        good("perseverance-100-IMG0002", oddity_score=99, oddity_reason="This one has an invalid score."),
        good("perseverance-100-IMG0003"),                                         # no oddity fields: still merges
    ])
    out = []
    assert M.run(tmp_root, cfg(), ["2026-12-06"], push=False, runner=FakeGit(), log=out.append) == 0
    imgs = load_sol(tmp_root, "perseverance", 100)["images"]
    assert imgs[0]["description"]["oddity_score"] == 9 and imgs[0]["description"]["oddity_reason"].startswith("A rock face")
    assert not imgs[1].get("description")
    assert imgs[2]["description"]["text"] == DESC and "oddity_score" not in imgs[2]["description"]
    assert any("IMG0002" in line and "oddity_score" in line for line in out)
    ds = json.loads((tmp_root / "data/oddities/oddities.json").read_text())
    assert [i["id"] for i in ds["items"]] == ["perseverance-100-IMG0001"] and ds["items"][0]["grok_flagged"] is True


# ------------------------------------------------- score-only backfill

def test_prepare_adds_score_only_items_for_grok_described_images(tmp_root):
    seed(tmp_root)
    doc = load_sol(tmp_root, "perseverance", 100)
    doc["images"][0]["description"] = {"text": DESC, "source": "ai", "provider": "grok-bot", "tags": ["a", "b", "c"], "generated_at": "2026-12-05T00:00:00Z"}
    doc["images"][1]["description"] = {"text": DESC, "source": "ai", "provider": "grok-bot", "oddity_score": 1, "oddity_reason": "Ordinary ground.", "generated_at": "x"}
    save_sol(tmp_root, doc)
    p = PB.prepare(tmp_root, cfg(), today="2026-12-06", log=lambda *_: None)
    items = {i["id"]: i for i in json.loads(p.read_text())["items"]}
    assert items["perseverance-100-IMG0001"]["score_only"] is True and items["perseverance-100-IMG0001"]["description"] == DESC
    assert "perseverance-100-IMG0002" not in items                       # already scored
    assert "score_only" not in items["perseverance-100-IMG0003"]         # normal undescribed item
    assert "curiosity-90-IMG0005" not in items                           # sample descriptions are never scored


def test_merge_score_only_attaches_real_scores_without_touching_text(tmp_root):
    seed(tmp_root)
    doc = load_sol(tmp_root, "perseverance", 100)
    doc["images"][0]["description"] = {"text": DESC, "source": "ai", "provider": "grok-bot", "label": "Described by Grok", "generated_at": "2026-12-05T00:00:00Z"}
    save_sol(tmp_root, doc)
    PB.prepare(tmp_root, cfg(), today="2026-12-06", log=lambda *_: None)
    write_results(tmp_root, "2026-12-06", [
        {"id": "perseverance-100-IMG0001", **odd(7)},
        {"id": "perseverance-100-IMG0002", **odd(2, "Plain sand and pebbles.")},     # not score_only: needs a full description
    ])
    out = []
    M.run(tmp_root, cfg(), ["2026-12-06"], push=False, runner=FakeGit(), log=out.append)
    d = load_sol(tmp_root, "perseverance", 100)["images"]
    assert d[0]["description"]["oddity_score"] == 7 and d[0]["description"]["text"] == DESC
    assert d[0]["description"]["generated_at"] == "2026-12-05T00:00:00Z"
    assert not d[1].get("description")
    assert any("oddity scores added 1" in line for line in out)


# ------------------------------------------------------------ dataset

def scored(root, specs):
    imgs = []
    for n, (score, day) in enumerate(specs, start=1):
        imgs.append(make_image(sol=200, n=n, description={"text": DESC, "source": "ai", "provider": "grok-bot", "label": "Described by Grok",
                                                          "generated_at": f"{day}T06:00:00Z", "oddity_score": score,
                                                          "oddity_reason": f"Reason {n}, a pitted rock."}))
    save_sol(root, {"rover": "perseverance", "sol": 200, "earth_date": "2026-01-01", "images": imgs})


def test_dataset_picks_latest_flagged_day_top5_and_ignores_unscored(tmp_root):
    save_sol(tmp_root, {"rover": "curiosity", "sol": 1, "earth_date": "2026-01-01", "images": [
        make_image("curiosity", 1, 90, description={"text": DESC, "source": "sample", "provider": "sample", "oddity_score": 10, "oddity_reason": "ignored sample"}),
        make_image("curiosity", 1, 91, description={"text": DESC, "source": "ai", "provider": "grok-bot"}), make_image("curiosity", 1, 92)]})
    scored(tmp_root, [(9, "2026-12-05"), (3, "2026-12-06"), (6, "2026-12-06"), (7, "2026-12-06"), (8, "2026-12-06"),
                      (6, "2026-12-06"), (10, "2026-12-06"), (5, "2026-12-06")])
    doc = oddities.build(tmp_root)
    assert doc["count"] == 8                                             # sample / unscored images excluded
    assert doc["picks"]["date"] == "2026-12-06" and len(doc["picks"]["ids"]) == 5
    scores = [next(i for i in doc["items"] if i["id"] == x)["grok_score"] for x in doc["picks"]["ids"]]
    assert scores == [10, 8, 7, 6, 6]
    csv_text = (tmp_root / "data/oddities/oddities.csv").read_text()
    assert csv_text.splitlines()[0].startswith("id,rover,sol") and "true" in csv_text and "ignored sample" not in csv_text
    assert "CC-BY-4.0" in (tmp_root / "data/oddities/README.md").read_text()


def test_no_scores_means_empty_state_and_no_picks(tmp_root):
    seed(tmp_root)
    doc = oddities.build(tmp_root)
    assert doc["count"] == 0 and doc["items"] == [] and doc["picks"] is None
    assert build_index.build(tmp_root)["total_images"] == 6
    assert json.loads((tmp_root / "data/oddities/oddities.json").read_text())["items"] == []


def test_dataset_is_deterministic(tmp_root):
    scored(tmp_root, [(8, "2026-12-06")])
    a = oddities.build(tmp_root); b = oddities.build(tmp_root)
    assert a == b


# --------------------------------------------------------- shipped files

def test_committed_dataset_has_only_real_scores():
    doc = json.loads((ROOT / "data/oddities/oddities.json").read_text())
    for it in doc["items"]:
        im = next(i for d in (ROOT / "data/sols" / it["rover"]).glob(f"{it['sol']}.json") for i in json.loads(d.read_text())["images"] if i["id"] == it["id"])
        assert im["description"]["source"] == "ai" and im["description"]["oddity_score"] == it["grok_score"]


def test_flag_threshold_matches_frontend():
    for f in ("assets/image.js", "assets/detective.js"):
        text = (ROOT / f).read_text()
        assert re.search(rf"\b{oddities.FLAG_MIN}\b", text), f
    assert "FLAG_MIN = 6" in (ROOT / "assets/detective.js").read_text()
    assert "oddity_score >= 6" in (ROOT / "assets/image.js").read_text()


def test_page_wiring():
    html = (ROOT / "detective.html").read_text()
    for frag in ("assets/detective.js", "assets/detective.css", 'id="picks"', "api/dataset?format=csv", "CC BY 4.0", "<!--seo:start-->"):
        assert frag in html
    for page in ("index.html", "about.html", "image.html"):
        assert "detective.html" in (ROOT / page).read_text()
    assert "detective.html" in (ROOT / "sitemap.xml").read_text()
    for need in ("oddity_score", "oddity_reason", "score_only"):
        assert need in (ROOT / "docs/grok-bot-routine.md").read_text()
