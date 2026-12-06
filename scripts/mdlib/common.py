"""Paths, config, JSON IO and small helpers shared by all scripts."""
from __future__ import annotations

import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(os.environ.get("MARS_DIARY_ROOT", Path(__file__).resolve().parents[2]))

DEFAULT_CONFIG = {
    "fetch": {
        # Cost control: at most this many NEW images are kept per rover per run.
        "max_per_rover_per_run": 40,
        # ...and at most this many per camera per sol, so one busy camera cannot dominate.
        "max_per_camera_per_sol": 4,
        # Safety limit on NASA API pages read per rover per run (100 images/page).
        "max_pages_per_rover": 40,
        # Re-read this many sols before the last seen one (late-arriving images).
        "overlap_sols": 1,
        "per_page": 100,
        "request_delay_s": 0.5,
        "timeout_s": 60,
    },
    "grokbot": {
        # Images per daily pending batch handed to the Grok Bot routine.
        "batch_size": 20,
        "pending_dir": "pending",
        "results_dir": "results",
    },
    "describe": {
        # Optional direct xAI API use (scripts/describe.py --provider xai); billed to XAI_API_KEY.
        "provider": "xai",
        "batch_size": 8,
        "max_images_per_run": 120,
        "sleep_between_batches_s": 20,
        "retries": 3,
        "xai_model": "grok-4.7",
        "xai_requests_per_minute": 30,
    },
}


def utcnow_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _mini_yaml(text: str) -> dict:
    """Tiny YAML subset parser (nested maps of scalars) used when PyYAML is missing."""
    root: dict = {}
    stack = [(-1, root)]
    for raw in text.splitlines():
        line = raw.split("#", 1)[0].rstrip()
        if not line.strip():
            continue
        indent = len(line) - len(line.lstrip())
        key, _, val = line.strip().partition(":")
        val = val.strip()
        while stack and stack[-1][0] >= indent:
            stack.pop()
        parent = stack[-1][1]
        if val == "":
            parent[key] = {}
            stack.append((indent, parent[key]))
        else:
            parent[key] = _scalar(val)
    return root


def _scalar(v: str):
    if v.lower() in ("true", "false"):
        return v.lower() == "true"
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
        return v[1:-1]
    try:
        return int(v)
    except ValueError:
        pass
    try:
        return float(v)
    except ValueError:
        return v


def load_config(path: Path | None = None) -> dict:
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    path = path or ROOT / "config.yml"
    if path.exists():
        text = path.read_text(encoding="utf-8")
        try:
            import yaml  # type: ignore

            user = yaml.safe_load(text) or {}
        except ImportError:
            user = _mini_yaml(text)
        for section, vals in user.items():
            if isinstance(vals, dict):
                cfg.setdefault(section, {}).update(vals)
            else:
                cfg[section] = vals
    return cfg


def read_json(path: Path, default=None):
    path = Path(path)
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, obj, *, pretty: bool = False) -> None:
    """Atomic write; compact by default, stable key order for clean git diffs."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(obj, ensure_ascii=False, indent=1 if pretty else None,
                      separators=None if pretty else (",", ":"), sort_keys=pretty)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=path.name + ".", suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text + "\n")
    os.chmod(tmp, 0o644)
    os.replace(tmp, path)


def sol_path(root: Path, rover: str, sol: int) -> Path:
    return Path(root) / "data" / "sols" / rover / f"{int(sol)}.json"


def load_sol(root: Path, rover: str, sol: int) -> dict:
    d = read_json(sol_path(root, rover, sol))
    if d is None:
        d = {"rover": rover, "sol": int(sol), "earth_date": None, "images": []}
    return d


def save_sol(root: Path, sol_doc: dict) -> None:
    write_json(sol_path(root, sol_doc["rover"], sol_doc["sol"]), sol_doc, pretty=True)


def iter_sol_docs(root: Path, rover: str | None = None):
    base = Path(root) / "data" / "sols"
    rovers = [rover] if rover else sorted(p.name for p in base.glob("*") if p.is_dir())
    for r in rovers:
        files = sorted((base / r).glob("*.json"), key=lambda p: int(p.stem))
        for f in files:
            yield json.loads(f.read_text(encoding="utf-8"))


def make_id(rover: str, sol: int, imageid: str) -> str:
    return f"{rover}-{int(sol)}-{imageid}"


def split_id(image_id: str):
    rover, sol, imageid = image_id.split("-", 2)
    return rover, int(sol), imageid


# ---- Grok Bot batch flow shared constants ---------------------------------------------------
FEATURE_VOCAB = ["rocks", "layered rock", "sand", "dust devil", "sky", "rover hardware", "helicopter",
                 "wheel tracks", "calibration target", "drill hole", "shadow", "horizon", "close-up"]
QUALITIES = ("ok", "dark", "blurry", "partial")


def resolve_dir(root: Path, cfg: dict, key: str, default: str) -> Path:
    p = Path(str(cfg.get("grokbot", {}).get(key, default)))
    return p if p.is_absolute() else Path(root) / p
