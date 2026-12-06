"""Frame selection, captions and sol fetching for scripts/make_timelapse.py (no network, no ffmpeg)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import make_timelapse as tl  # noqa: E402


def rec(i, cam="NAV_LEFT_B", kind="downsampled", trav=True, xyz=None, rover="curiosity", dim="", drive=None):
    return {"rover": rover, "sol": 1, "imageid": f"img{i}", "camera": cam, "time": f"2026-12-04T03:{i % 60:02d}:00", "kind": kind,
            "dim": dim, "xyz": xyz if xyz is not None else (float(i), 0.0, 0.0), "site": 5, "drive": drive if drive is not None else i,
            "url": "https://example.org/x.jpg", "nasa_url": "https://example.org/n", "trav": trav}


def test_size_bucket_groups_crop_variants():
    assert tl.size_bucket("1280x960") == tl.size_bucket("1296x976") == tl.size_bucket("1288x968")
    assert tl.size_bucket("1280x352") != tl.size_bucket("1280x960")
    assert tl.size_bucket("") == ""


def test_curiosity_prefers_traverse_frames_over_bigger_panorama_group():
    trav = [rec(i) for i in range(10)]
    pano = [rec(100 + i, kind="subframe", trav=False) for i in range(20)]
    cam, frames = tl.select_frames(trav + pano, tl.NAV["curiosity"])
    assert cam == "NAV_LEFT_B" and len(frames) == 10 and all(f["trav"] for f in frames)


def test_frames_are_time_ordered_and_one_camera():
    recs = [rec(i, cam="NAV_LEFT_B") for i in (5, 3, 4, 1, 2)] + [rec(i + 10, cam="NAV_RIGHT_B") for i in range(3)]
    cam, frames = tl.select_frames(recs, tl.NAV["curiosity"], min_frames=3)
    assert cam == "NAV_LEFT_B"
    assert [f["time"] for f in frames] == sorted(f["time"] for f in frames)


def test_perseverance_merges_size_family_across_stops():
    recs = [rec(i, cam="NAVCAM_LEFT", kind="full", trav=False, rover="perseverance", dim=d, xyz=(float(i // 5), 0.0, 0.0))
            for i, d in enumerate(["1280x960"] * 5 + ["1296x976"] * 5 + ["1288x968"] * 5 + ["1280x256"] * 10)]
    cam, frames = tl.select_frames(recs, tl.NAV["perseverance"])
    assert len(frames) == 15 and len(tl.positions(frames)) == 3
    assert tl.rank_sol("perseverance", recs)["is_drive"]


def test_rank_marks_curiosity_drive_by_traverse_count():
    assert tl.rank_sol("curiosity", [rec(i) for i in range(12)])["is_drive"]
    assert not tl.rank_sol("curiosity", [rec(i, kind="full", trav=False) for i in range(30)])["is_drive"]


def test_caption_is_plain_fact():
    c = {"rover": "curiosity", "camera_label": "Navigation camera (left)", "frames": 37, "start_utc": "2026-12-04T03:12:38Z",
         "end_utc": "2026-12-04T03:53:37Z", "sol": 5093, "date": "2026-12-04", "fps": 6.2, "trav": 37, "drive_start": 246,
         "drive_end": 468, "distance_m": 31.5}
    s = tl.make_caption(c)
    assert "37 frames" in s and "03:12 and 03:53 UTC" in s and "246 to 468" in s and "31.5 m" in s


def test_fetch_sol_perseverance_dedupes_and_stops_on_repeat_page():
    item = {"sol": 7, "imageid": "A", "sample_type": "Full", "camera": {"instrument": "NAVCAM_LEFT"}, "date_taken_utc": "2026-01-01T00:00:00.000",
            "image_files": {"medium": "https://x/a.jpg"}, "extended": {"dimension": "(1280,960)", "xyz": "(1,2,3)"}, "site": 1, "drive": 2}
    calls = []

    def getter(url):
        calls.append(url)
        return {"images": [dict(item, imageid=f"I{n}") for n in range(200)]}  # same 200 ids on every page

    out = tl.fetch_sol("perseverance", 7, ["NAVCAM_LEFT"], getter=getter)
    assert len(out) == 200 and len(calls) == 2
