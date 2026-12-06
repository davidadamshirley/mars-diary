#!/usr/bin/env python3
"""Build a rover's-eye timelapse for one rover + sol from NASA's public raw-image feeds.

Frames come from the same free feeds the rest of Mars Diary uses (no API key, no paid service):
  * Perseverance: https://mars.nasa.gov/rss/api/        (feed=raw_images, category=mars2020)
  * Curiosity:    https://mars.nasa.gov/api/v1/raw_image_items/
For the chosen sol the script picks ONE camera (a navigation camera by default), orders its frames
by time, keeps only frames of one kind and one pixel size, downloads them, and renders with ffmpeg:
  assets/timelapse/<rover>-<sol>.mp4    H.264, yuv420p, faststart, no audio
  assets/timelapse/<rover>-<sol>.jpg    poster frame
  assets/timelapse/<rover>-<sol>.webp   small animated fallback
and records the clip (with plain facts computed from the feed) in assets/timelapse/manifest.json,
which timelapse.html reads.

Examples
  scripts/make_timelapse.py curiosity 5041             # build one clip
  scripts/make_timelapse.py perseverance 1980 --camera NAVCAM_RIGHT
  scripts/make_timelapse.py --rank curiosity --from-sol 5000 --to-sol 5094   # list drive sols
  scripts/make_timelapse.py --auto --lookback 10       # newest drive sol per rover not yet in manifest

Notes
  * Curiosity publishes a numbered sequence of small "downsampled" traverse (TRAV) navcam frames
    while driving, so its clips show the drive itself.
  * Perseverance's public raw feed has no frame-by-frame drive imagery: its navcam frames are taken at
    stops (panoramas and look-aheads). Its clips show the frames from each stop in time order and the
    manifest records how many distinct stops (positions) they cover.
  * Raw images are unprocessed and credited NASA/JPL-Caltech. Needs ffmpeg (libx264, libwebp) and Pillow.
"""
from __future__ import annotations

import argparse
import json
import math
import re
import shutil
import subprocess
import sys
import tempfile
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mdlib.http import download, request_json  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "assets" / "timelapse"
PERSEVERANCE_API = "https://mars.nasa.gov/rss/api/"
CURIOSITY_API = "https://mars.nasa.gov/api/v1/raw_image_items/"
EPOCH = {"perseverance": "2021-02-18", "curiosity": "2012-08-06"}  # landing dates (for sanity checks only)

NAV = {"perseverance": ["NAVCAM_LEFT", "NAVCAM_RIGHT"], "curiosity": ["NAV_LEFT_B", "NAV_RIGHT_B", "NAV_LEFT_A", "NAV_RIGHT_A"]}
HAZ = {"perseverance": ["FRONT_HAZCAM_LEFT_A", "FRONT_HAZCAM_RIGHT_A", "REAR_HAZCAM_LEFT", "REAR_HAZCAM_RIGHT"],
       "curiosity": ["FHAZ_LEFT_B", "FHAZ_RIGHT_B", "RHAZ_LEFT_B", "RHAZ_RIGHT_B"]}
CAMERA_LABEL = {
    "NAVCAM_LEFT": "Navigation camera (left)", "NAVCAM_RIGHT": "Navigation camera (right)",
    "NAV_LEFT_A": "Navigation camera (left)", "NAV_LEFT_B": "Navigation camera (left)",
    "NAV_RIGHT_A": "Navigation camera (right)", "NAV_RIGHT_B": "Navigation camera (right)",
    "FRONT_HAZCAM_LEFT_A": "Front hazard camera (left)", "FRONT_HAZCAM_RIGHT_A": "Front hazard camera (right)",
    "REAR_HAZCAM_LEFT": "Rear hazard camera (left)", "REAR_HAZCAM_RIGHT": "Rear hazard camera (right)",
    "FHAZ_LEFT_B": "Front hazard camera (left)", "FHAZ_RIGHT_B": "Front hazard camera (right)",
    "RHAZ_LEFT_B": "Rear hazard camera (left)", "RHAZ_RIGHT_B": "Rear hazard camera (right)",
}
ROVER_NAME = {"perseverance": "Perseverance", "curiosity": "Curiosity"}
MIN_FRAMES = 8


# ---------------------------------------------------------------- feed access
def _get(url: str, delay: float = 0.3):
    time.sleep(delay)
    return request_json(url, timeout=90)


def _xyz(s):
    m = re.findall(r"-?\d+(?:\.\d+)?(?:e-?\d+)?", s or "")
    if len(m) != 3:
        return None
    v = tuple(float(x) for x in m)
    return None if v == (0.0, 0.0, 0.0) else v


def _int(v):
    try:
        return int(v) if v is not None and str(v).strip() != "" else None
    except (TypeError, ValueError):
        return None


def norm_perseverance(it: dict) -> dict | None:
    files = it.get("image_files") or {}
    if str(it.get("sample_type", "")).lower() == "thumbnail" or not it.get("imageid"):
        return None
    url = files.get("medium") or files.get("large")
    if not url:
        return None
    dim = re.findall(r"\d+", (it.get("extended") or {}).get("dimension") or "")
    return {"rover": "perseverance", "sol": int(it["sol"]), "imageid": it["imageid"], "camera": (it.get("camera") or {}).get("instrument"),
            "time": (it.get("date_taken_utc") or "")[:23], "kind": str(it.get("sample_type", "")).lower(),
            "dim": "x".join(dim[:2]) if len(dim) >= 2 else "", "xyz": _xyz((it.get("extended") or {}).get("xyz")),
            "site": _int(it.get("site")), "drive": _int(it.get("drive")), "url": url, "nasa_url": it.get("link")}


def norm_curiosity(it: dict) -> dict | None:
    ext = it.get("extended") or {}
    url = it.get("https_url") or it.get("url")
    if it.get("is_thumbnail") or not it.get("imageid") or not url or not url.lower().endswith((".jpg", ".jpeg", ".png")):
        return None
    link = it.get("link") or ""
    return {"rover": "curiosity", "sol": int(it["sol"]), "imageid": it["imageid"], "camera": it.get("instrument"),
            "time": (it.get("date_taken") or "")[:19].replace("Z", ""), "kind": str(ext.get("sample_type", "")).lower(),
            "dim": "", "xyz": _xyz(it.get("xyz")), "site": _int(it.get("site")), "drive": _int(it.get("drive")), "url": url,
            "nasa_url": ("https://mars.nasa.gov" + link) if link.startswith("/") else (link or None),
            "trav": "TRAV" in it["imageid"]}


def fetch_sol(rover: str, sol: int, cameras: list[str] | None = None, getter=_get) -> list[dict]:
    """All usable raw-image records for one sol (optionally only the given cameras), de-duplicated by image id."""
    out: dict[str, dict] = {}
    if rover == "perseverance":
        for cam in (cameras or [None]):
            for page in range(40):
                q = {"feed": "raw_images", "category": "mars2020", "feedtype": "json", "num": 200, "page": page, "sol": sol}
                if cam:
                    q["search"] = cam
                items = (getter(PERSEVERANCE_API + "?" + urlencode(q)) or {}).get("images") or []
                new = 0
                for it in items:
                    rec = norm_perseverance(it) if it.get("sol") == sol else None
                    if rec and rec["imageid"] not in out:
                        out[rec["imageid"]] = rec
                        new += 1
                if len(items) < 200 or new == 0:  # the feed repeats the last page when asked for more
                    break
    else:
        for page in range(40):
            q = [("order", "sol desc"), ("per_page", 200), ("page", page), ("condition_1", "msl:mission"), ("condition_2", f"{sol}:sol")]
            d = getter(CURIOSITY_API + "?" + urlencode(q)) or {}
            items = d.get("items") or []
            for it in items:
                rec = norm_curiosity(it) if it.get("sol") == sol else None
                if rec and rec["imageid"] not in out and (not cameras or rec["camera"] in cameras):
                    out[rec["imageid"]] = rec
            if not d.get("more") or not items:
                break
    return list(out.values())


# ------------------------------------------------------------ frame selection
def size_bucket(dim: str) -> str:
    """Perseverance sizes such as 1280x960, 1288x968 and 1296x976 are the same frame with different crop
    margins; treat sizes within one 64 px step as one family (frames are scaled to the commonest exact size)."""
    m = re.match(r"(\d+)x(\d+)$", dim or "")
    return f"{round(int(m[1]) / 64) * 64}x{round(int(m[2]) / 64) * 64}" if m else ""


def resolve_cameras(rover: str, camera: str | None) -> list[str]:
    if not camera or camera.lower() == "nav":
        return NAV[rover]
    if camera.lower() in ("haz", "hazcam"):
        return HAZ[rover]
    return [camera.upper()]


def select_frames(records: list[dict], cameras: list[str], min_frames: int = MIN_FRAMES) -> tuple[str, list[dict]]:
    """Pick one camera and one frame kind/size: the largest (camera, kind, size family) group, ordered by time.

    If a Curiosity camera has at least `min_frames` traverse (TRAV) frames, only those groups compete,
    because they are the frames taken while driving; panoramas taken afterwards are ignored."""
    groups: dict[tuple, list[dict]] = defaultdict(list)
    for r in records:
        if r["camera"] in cameras and r["time"]:
            groups[(r["camera"], r["kind"], size_bucket(r["dim"]))].append(r)
    if not groups:
        return "", []
    trav = {k: v for k, v in groups.items() if sum(1 for f in v if f.get("trav")) >= min_frames}
    if trav:  # a Curiosity drive: use the traverse frames, not the panoramas taken afterwards
        groups = trav
    def score(item):
        key, frames = item
        return (len(frames), sum(1 for f in frames if f.get("trav")), key[0].endswith("LEFT") or "LEFT" in key[0])
    key, frames = max(groups.items(), key=score)
    frames = sorted(frames, key=lambda f: (f["time"], f["imageid"]))
    return key[0], frames


def positions(frames: list[dict]) -> list[tuple]:
    seen, out = set(), []
    for f in frames:
        if f["xyz"] and f["xyz"] not in seen:
            seen.add(f["xyz"])
            out.append(f["xyz"])
    return out


def rank_sol(rover: str, records: list[dict]) -> dict:
    """Summarise how good a sol looks as a timelapse (used by --rank and --auto)."""
    cam, frames = select_frames(records, NAV[rover])
    pos = positions(frames)
    trav = sum(1 for f in frames if f.get("trav"))
    return {"sol": records[0]["sol"] if records else None, "camera": cam, "frames": len(frames), "positions": len(pos), "trav": trav,
            "is_drive": (trav >= MIN_FRAMES) if rover == "curiosity" else (len(pos) >= 2 and len(frames) >= MIN_FRAMES)}


# ------------------------------------------------------------------- render
def have(cmd: str) -> bool:
    return shutil.which(cmd) is not None


def run(cmd: list[str]):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"{cmd[0]} failed: {r.stderr.strip()[-600:]}")


def fetch_images(frames: list[dict], workdir: Path, workers: int = 8) -> list[tuple[dict, Path, tuple[int, int]]]:
    from PIL import Image

    def one(arg):
        i, f = arg
        ext = ".png" if f["url"].lower().endswith(".png") else ".jpg"
        dest = workdir / f"src_{i:04d}{ext}"
        try:
            download(f["url"], dest, timeout=60)
            with Image.open(dest) as im:
                return f, dest, im.size
        except Exception as e:  # skip a bad frame, keep going
            print(f"  skip {f['imageid']}: {e}", file=sys.stderr)
            return None

    with ThreadPoolExecutor(workers) as ex:
        res = [r for r in ex.map(one, enumerate(frames)) if r]
    return res


def render(frames_paths: list[Path], fps: float, size: tuple[int, int], width: int, out: Path, workdir: Path, crf: int, webp_width: int) -> dict:
    stem = out
    n = len(frames_paths)
    seq = workdir / "seq"
    seq.mkdir()
    for i, p in enumerate(frames_paths):
        shutil.copy(p, seq / f"{i:04d}{p.suffix}")
    pattern = str(seq / f"%04d{frames_paths[0].suffix}")
    mp4, poster, webp = stem.with_suffix(".mp4"), stem.with_suffix(".jpg"), stem.with_suffix(".webp")
    even = lambda v: max(2, int(v) - int(v) % 2)
    h = even(width * size[1] / size[0])
    scale = f"scale={even(width)}:{h}:flags=lanczos"
    wh = even(webp_width * size[1] / size[0])
    run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", f"{fps}", "-i", pattern,
         "-vf", f"{scale},tpad=stop_mode=clone:stop_duration=1.2,format=yuv420p", "-r", "24",
         "-c:v", "libx264", "-preset", "slow", "-crf", str(crf), "-profile:v", "high", "-movflags", "+faststart", "-an", str(mp4)])
    mid = frames_paths[int(n * 0.4)]
    run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(mid), "-vf", scale, "-frames:v", "1", "-q:v", "4", str(poster)])
    for q in (55, 40, 28):
        run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", f"{fps}", "-i", pattern,
             "-vf", f"scale={even(webp_width)}:{wh}:flags=lanczos", "-c:v", "libwebp_anim", "-q:v", str(q), "-loop", "0", "-an", str(webp)])
        if webp.stat().st_size < 1_500_000:
            break
    if mp4.stat().st_size > 5_000_000:  # keep each file under 5 MB: re-encode harder
        run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", f"{fps}", "-i", pattern,
             "-vf", f"scale={even(min(width, 640))}:{even(min(width, 640) * size[1] / size[0])}:flags=lanczos,tpad=stop_mode=clone:stop_duration=1.2,format=yuv420p", "-r", "24",
             "-c:v", "libx264", "-preset", "slow", "-crf", str(crf + 5), "-movflags", "+faststart", "-an", str(mp4)])
    return {"mp4": mp4.name, "poster": poster.name, "webp": webp.name,
            "bytes": {"mp4": mp4.stat().st_size, "poster": poster.stat().st_size, "webp": webp.stat().st_size}}


# ------------------------------------------------------------------ manifest
def _dist(a, b):
    return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))


def facts(rover: str, sol: int, cam: str, frames: list[dict], fps: float) -> dict:
    drives = [f["drive"] for f in frames if f["drive"] is not None]
    sites = sorted({f["site"] for f in frames if f["site"] is not None})
    pos = positions(frames)
    out = {"site": sites[0] if len(sites) == 1 else None, "positions": len(pos)}
    if drives:
        out["drive_start"], out["drive_end"] = min(drives), max(drives)
    if len(sites) == 1 and len(pos) >= 2:
        out["distance_m"] = round(_dist(pos[0], pos[-1]), 1)
    return out


def make_caption(c: dict) -> str:
    who, cam = ROVER_NAME[c["rover"]], c["camera_label"].lower()
    t0, t1 = c["start_utc"][11:16], c["end_utc"][11:16]
    s = (f"{c['frames']} frames from {who}'s {cam}, taken between {t0} and {t1} UTC on sol {c['sol']} ({c['date']}) "
         f"and played in time order at {c['fps']:g} frames per second.")
    if c["rover"] == "curiosity" and c.get("trav"):
        s += " These are the small downsampled traverse images the rover takes while driving."
        if "drive_start" in c:
            s += f" The drive counter in the feed went from {c['drive_start']} to {c['drive_end']}."
        if c.get("distance_m"):
            s += f" The reported position changed by about {c['distance_m']:g} m in the site frame."
    elif c["rover"] == "perseverance":
        s += (f" Perseverance's public raw feed has no frame-by-frame drive images, so this shows the frames taken at "
              f"{c['positions']} stop{'s' if c['positions'] != 1 else ''} during the sol, not continuous motion.")
        if c.get("distance_m"):
            s += f" The reported position between the first and last stop differs by about {c['distance_m']:g} m."
    s += " Unprocessed raw images."
    if c.get("grok_note"):
        s += " " + c["grok_note"]
    return s


def grok_note(rover: str, sol: int, imageids: set[str]) -> str | None:
    """Quote a real Grok description of one of these frames if the archive already has one (never the demo samples)."""
    p = ROOT / "data" / "sols" / rover / f"{sol}.json"
    try:
        data = json.loads(p.read_text())
    except (OSError, ValueError):
        return None
    for im in data.get("images", []):
        d = im.get("description") or {}
        if im.get("imageid") in imageids and d.get("provider") in ("grok-bot", "xai") and d.get("text"):
            return f"Grok's description of one frame: \u201c{d['text']}\u201d"
    return None


def load_manifest() -> dict:
    p = OUT_DIR / "manifest.json"
    if p.exists():
        return json.loads(p.read_text())
    return {"credit": "NASA/JPL-Caltech", "clips": []}


def save_manifest(m: dict):
    m["generated"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    m["clips"].sort(key=lambda c: (c["start_utc"], c["rover"]), reverse=True)
    (OUT_DIR / "manifest.json").write_text(json.dumps(m, indent=1, ensure_ascii=False) + "\n")


# --------------------------------------------------------------------- main
def build(rover: str, sol: int, camera: str | None, fps: float | None, width: int, crf: int, max_frames: int,
          min_frames: int, records: list[dict] | None = None) -> dict | None:
    cams = resolve_cameras(rover, camera)
    records = records if records is not None else fetch_sol(rover, sol, cams)
    cam, frames = select_frames(records, cams)
    if len(frames) < min_frames:
        print(f"{rover} sol {sol}: only {len(frames)} usable frames (need {min_frames}); skipped", file=sys.stderr)
        return None
    if len(frames) > max_frames:  # thin evenly, keeping first and last
        idx = [round(i * (len(frames) - 1) / (max_frames - 1)) for i in range(max_frames)]
        frames = [frames[i] for i in sorted(set(idx))]
    with tempfile.TemporaryDirectory(prefix="timelapse_") as td:
        work = Path(td)
        got = fetch_images(frames, work)
        fam = Counter(size_bucket(f"{sz[0]}x{sz[1]}") for _, _, sz in got)
        if not fam:
            print("no frames downloaded", file=sys.stderr)
            return None
        keep_fam = fam.most_common(1)[0][0]  # keep one consistent frame size family
        got = [g for g in got if size_bucket(f"{g[2][0]}x{g[2][1]}") == keep_fam]
        size = Counter(g[2] for g in got).most_common(1)[0][0]  # commonest exact size; all frames are scaled to it
        if len(got) < min_frames:
            print(f"only {len(got)} frames share one size; skipped", file=sys.stderr)
            return None
        kept = [g[0] for g in got]
        fps_eff = fps or max(3.0, min(12.0, round(len(kept) / 6.0, 1)))
        width_eff = width if size[0] * 2 >= width else max(2 * (size[0] * 2 // 2), 2)
        OUT_DIR.mkdir(parents=True, exist_ok=True)
        stem = OUT_DIR / f"{rover}-{sol}"
        files = render([g[1] for g in got], fps_eff, size, width_eff, stem, work, crf, webp_width=min(360, size[0] - size[0] % 2))
    clip = {"id": f"{rover}-{sol}", "rover": rover, "sol": sol, "camera": cam, "camera_label": CAMERA_LABEL.get(cam, cam),
            "date": kept[0]["time"][:10], "start_utc": kept[0]["time"][:19] + "Z", "end_utc": kept[-1]["time"][:19] + "Z",
            "frames": len(kept), "fps": fps_eff, "duration_s": round(len(kept) / fps_eff + 1.2, 1),
            "frame_size": f"{size[0]}x{size[1]}", "trav": sum(1 for f in kept if f.get("trav")),
            **facts(rover, sol, cam, kept, fps_eff), **files,
            "nasa_url": kept[0]["nasa_url"], "credit": "NASA/JPL-Caltech"}
    if (ROOT / "data" / "sols" / rover / f"{sol}.json").exists():
        clip["archive_url"] = f"index.html?rover={rover}&sol={sol}"
    note = grok_note(rover, sol, {f["imageid"] for f in kept})
    if note:
        clip["grok_note"] = note
    clip["caption"] = make_caption(clip)
    m = load_manifest()
    m["clips"] = [c for c in m["clips"] if c["id"] != clip["id"]] + [clip]
    save_manifest(m)
    print(f"{clip['id']}: {clip['frames']} frames, {clip['camera']}, {clip['frame_size']}, "
          + ", ".join(f"{k} {v/1024:.0f} KB" for k, v in clip["bytes"].items()))
    return clip


def newest_sol(rover: str) -> int:
    if rover == "perseverance":
        d = _get(PERSEVERANCE_API + "?" + urlencode({"feed": "raw_images", "category": "mars2020", "feedtype": "json",
                                                       "num": 1, "page": 0, "order": "sol desc"}))
        return int(d["images"][0]["sol"])
    d = _get(CURIOSITY_API + "?" + urlencode([("order", "sol desc"), ("per_page", 1), ("page", 0), ("condition_1", "msl:mission")]))
    return int(d["items"][0]["sol"])


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("rover", nargs="?", choices=["perseverance", "curiosity"])
    ap.add_argument("sol", nargs="?", type=int)
    ap.add_argument("--camera", help="'nav' (default), 'haz', or an exact camera name such as NAVCAM_RIGHT or NAV_LEFT_B")
    ap.add_argument("--fps", type=float, help="frames per second (default: about 6 s of footage, 3-12 fps)")
    ap.add_argument("--width", type=int, default=720, help="video width in px (default 720, never upscaled beyond 2x)")
    ap.add_argument("--crf", type=int, default=29, help="x264 quality (higher = smaller; default 29)")
    ap.add_argument("--max-frames", type=int, default=150)
    ap.add_argument("--min-frames", type=int, default=MIN_FRAMES)
    ap.add_argument("--rank", choices=["perseverance", "curiosity"], help="list candidate drive sols in a range")
    ap.add_argument("--from-sol", type=int)
    ap.add_argument("--to-sol", type=int)
    ap.add_argument("--auto", action="store_true", help="build the newest drive sol per rover that is not in the manifest yet")
    ap.add_argument("--lookback", type=int, default=10, help="--auto: how many recent sols to scan (default 10)")
    a = ap.parse_args(argv)

    if a.rank:
        hi = a.to_sol or newest_sol(a.rank)
        lo = a.from_sol or hi - 30
        for sol in range(hi, lo - 1, -1):
            recs = fetch_sol(a.rank, sol, NAV[a.rank])
            if recs:
                r = rank_sol(a.rank, recs)
                print(f"{a.rank} sol {sol}: {r['frames']} frames {r['camera']}, {r['positions']} positions, {r['trav']} traverse frames"
                      + ("  <- drive" if r["is_drive"] else ""))
        return 0
    if a.auto:
        have_ids = {c["id"] for c in load_manifest()["clips"]}
        built = 0
        for rover in ("curiosity", "perseverance"):
            top = newest_sol(rover)
            for sol in range(top, top - a.lookback, -1):
                if f"{rover}-{sol}" in have_ids:
                    break
                recs = fetch_sol(rover, sol, NAV[rover])
                if recs and rank_sol(rover, recs)["is_drive"]:
                    if build(rover, sol, a.camera, a.fps, a.width, a.crf, a.max_frames, a.min_frames, recs):
                        built += 1
                    break
        print(f"--auto: built {built} clip(s)")
        return 0
    if not a.rover or a.sol is None:
        ap.error("give a rover and a sol (or use --rank / --auto)")
    for tool in ("ffmpeg",):
        if not have(tool):
            sys.exit("ffmpeg is required")
    return 0 if build(a.rover, a.sol, a.camera, a.fps, a.width, a.crf, a.max_frames, a.min_frames) else 1


if __name__ == "__main__":
    sys.exit(main())
