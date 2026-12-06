#!/usr/bin/env python3
"""List the static site files for a Vercel deployment (sha1 + size) and write base64 copies for upload.

Git auto-deploy is not linked for the Vercel project, so the daily run deploys files through the Vercel
connector (`upload_file` for each file Vercel does not have yet, then `create_deployment` with the
`files` list). This script prepares those inputs from a git checkout (tracked files only):

  python3 scripts/vercel_manifest.py --out /tmp/vercel-site
    -> /tmp/vercel-site/manifest.json   [{"file": "index.html", "sha": "...", "size": 4841}, ...]
    -> /tmp/vercel-site/<sha>.b64       base64 body for upload_file (xVercelDigest = sha, contentLength = size)

Deploy from a fresh clone of the latest origin/main (never the shared working tree). api/ (Vercel Functions for
the Detective votes), package.json and vercel.json are part of the deployment: leaving them out breaks /api/*.
After deploying, check https://marsdiary.app/api/votes returns 200.
No tokens are read or written here.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ROOT_FILES = {"feed.xml", "sitemap.xml", "site.json", "package.json", "package-lock.json", "vercel.json"}
SITE_DIRS = ("assets/", "data/", "api/", "plan/", "science/", "diary/")
SKIP_SUFFIXES = (".md", ".py", ".pyc", ".map")


def tracked(root: Path) -> list[str]:
    out = subprocess.run(["git", "ls-files"], cwd=root, capture_output=True, text=True, check=True).stdout
    return out.splitlines()


def is_site_file(rel: str) -> bool:
    if rel in ROOT_FILES or ("/" not in rel and rel.endswith(".html")):
        return True
    return rel.startswith(SITE_DIRS) and not rel.endswith(SKIP_SUFFIXES)


def build(root: Path, out: Path | None) -> list[dict]:
    files = []
    for rel in sorted(f for f in tracked(root) if is_site_file(f)):
        p = root / rel
        if not p.is_file():
            continue
        raw = p.read_bytes()
        sha = hashlib.sha1(raw).hexdigest()
        files.append({"file": rel, "sha": sha, "size": len(raw)})
        if out is not None:
            (out / f"{sha}.b64").write_text(base64.b64encode(raw).decode("ascii"))
    return files


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", default=str(ROOT))
    ap.add_argument("--out", help="directory for manifest.json and <sha>.b64 files")
    a = ap.parse_args(argv)
    out = Path(a.out) if a.out else None
    if out:
        out.mkdir(parents=True, exist_ok=True)
    files = build(Path(a.root), out)
    if out:
        (out / "manifest.json").write_text(json.dumps(files, indent=1))
    print(f"{len(files)} files, {sum(f['size'] for f in files)} bytes" + (f" -> {out}" if out else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
