import json
from pathlib import Path

import pytest

import describe
from conftest import make_image
from mdlib import providers as P
from mdlib.common import DEFAULT_CONFIG, load_sol, save_sol


def cfg():
    c = json.loads(json.dumps(DEFAULT_CONFIG))
    c["describe"].update(sleep_between_batches_s=0, retries=1, batch_size=3)
    return c


GOOD = {"results": [{"file": "img1.jpg", "description": "A pale rock with dark pits on flat ground.", "tags": ["Rock", "rock", "pits "], "features": ["rocks"], "quality": "ok"},
                    {"file": "img2.jpg", "description": "Sand ripples that appear to cross the foreground.", "tags": ["sand"], "features": [], "quality": "weird"}]}


def test_parse_plain_fenced_and_chatty():
    exp = ["img1.jpg", "img2.jpg"]
    for text in (json.dumps(GOOD), "```json\n" + json.dumps(GOOD) + "\n```", "Sure! Here you go:\n" + json.dumps(GOOD) + "\nHope it helps"):
        r = P.parse_results(text, exp)
        assert set(r) == set(exp)
        assert r["img1.jpg"]["tags"] == ["rock", "pits"]          # lower-cased, de-duplicated, trimmed
        assert r["img2.jpg"]["quality"] == "ok"                    # invalid quality normalised


def test_parse_variants_and_rejects():
    assert set(P.parse_results(json.dumps(GOOD["results"]), ["img1.jpg", "img2.jpg"])) == {"img1.jpg", "img2.jpg"}
    keyed = {"img1.jpg": GOOD["results"][0]}
    assert set(P.parse_results(json.dumps(keyed), ["img1.jpg"])) == {"img1.jpg"}
    bad = {"results": [{"file": "img1.jpg", "description": "x"}, {"file": "nope.jpg", "description": "A long enough description here."}]}
    assert P.parse_results(json.dumps(bad), ["img1.jpg"]) == {}    # too short / unknown file ignored
    with pytest.raises(ValueError):
        P.parse_results("no json at all", ["img1.jpg"])


def setup_images(root, n=5, sol=100):
    save_sol(root, {"rover": "perseverance", "sol": sol, "earth_date": "2026-01-01",
                    "images": [make_image(sol=sol, n=i) for i in range(n)]})


def fake_download(url, dest):
    Path(dest).write_bytes(b"jpg")


def test_xai_provider_requires_key_and_builds_request(monkeypatch):
    monkeypatch.delenv("XAI_API_KEY", raising=False)
    with pytest.raises(P.ProviderError):
        P.XaiProvider()
    sent = []

    def post(url, data=None, headers=None, **kw):
        sent.append((url, data, headers))
        return {"output": [{"content": [{"type": "output_text", "text": json.dumps(
            {"results": [{"file": "image", "description": "A flat plain with scattered pale rocks.", "tags": ["plain"]}]})}]}]}

    slept = []
    x = P.XaiProvider(api_key="k", per_minute=60, post=post, sleep=slept.append, clock=lambda: 0.0)
    items = [make_image(n=1), make_image(n=2)]
    res, model = x.describe(items, [], Path("."))
    url, body, hdrs = sent[0]
    assert url == "https://api.x.ai/v1/responses" and hdrs["Authorization"] == "Bearer k"
    c = body["input"][0]["content"]
    assert body["model"] == "grok-4.7" and c[0] == {"type": "input_image", "image_url": items[0]["image"], "detail": "high"}
    assert len(res) == 2 and model == "grok-4.7" and len(slept) == 1   # second call was rate limited


def test_run_describes_marks_provenance_and_is_resumable(tmp_root):
    setup_images(tmp_root, 5)
    calls = []

    class Fake(P.BaseProvider):
        name = "xai"

        def describe(self, items, files, workdir):
            calls.append([i["id"] for i in items])
            assert all(f.exists() for f in files)
            return {i["id"]: {"text": f"Description of {i['imageid']} on flat ground.", "tags": ["a"], "features": [], "quality": "ok"} for i in items}, "fake-model"

    stats = describe.run(tmp_root, Fake(), cfg(), max_images=4, sleep=lambda s: None, downloader=fake_download, log=lambda *_: None)
    assert stats["described"] == 4 and [len(c) for c in calls] == [3, 1]
    doc = load_sol(tmp_root, "perseverance", 100)
    d = [i for i in doc["images"] if i.get("description")]
    assert len(d) == 4 and d[0]["description"]["provider"] == "xai" and d[0]["description"]["model"] == "fake-model"
    assert d[0]["description"]["source"] == "ai" and d[0]["description"]["label"] == "Described by Grok (xAI API)" and d[0]["description"]["generated_at"]
    stats2 = describe.run(tmp_root, Fake(), cfg(), sleep=lambda s: None, downloader=fake_download, log=lambda *_: None)
    assert stats2["described"] == 1                                # resumes: only the remaining one


def test_run_failure_leaves_undescribed_and_retries_with_backoff(tmp_root):
    setup_images(tmp_root, 2)
    sleeps = []

    class Boom(P.BaseProvider):
        name = "xai"

        def describe(self, items, files, workdir):
            raise P.ProviderError("rate limited")

    s = describe.run(tmp_root, Boom(), cfg(), sleep=sleeps.append, downloader=fake_download, log=lambda *_: None)
    assert s["described"] == 0 and s["failed"] == 2
    assert sleeps and sleeps[0] >= 5                              # backed off before the retry
    assert not any(i.get("description") for i in load_sol(tmp_root, "perseverance", 100)["images"])


def test_sample_descriptions_not_overwritten(tmp_root):
    save_sol(tmp_root, {"rover": "perseverance", "sol": 1, "earth_date": None, "images": [
        make_image(sol=1, n=1, description={"text": "kept", "source": "sample", "provider": "sample"})]})
    assert list(describe.pending_images(tmp_root)) == []


def test_main_without_xai_key_skips_cleanly(tmp_root, monkeypatch, capsys):
    monkeypatch.delenv("XAI_API_KEY", raising=False)
    assert describe.main(["--provider", "xai", "--root", str(tmp_root)]) == 0
    assert "skipping" in capsys.readouterr().err


def test_removed_providers_are_gone():
    for name in ("claude-cli", "codex-cli", "agy-cli"):
        with pytest.raises(P.ProviderError):
            P.get_provider(name, cfg())
    assert not hasattr(P, "ClaudeCLI") and not hasattr(P, "CodexCLI") and not hasattr(P, "AgyCLI")
