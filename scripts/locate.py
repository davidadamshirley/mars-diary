#!/usr/bin/env python3
"""Put described images on the Mars map.

  python3 scripts/locate.py            # refresh NASA waypoints/traverse, locate images, rebuild map.json
  python3 scripts/locate.py --offline  # use the stored waypoint files only (no network except site/drive lookups off)

Positions come from NASA/JPL's public MMGIS rover waypoint feeds (no API key); see scripts/mdlib/mapdata.py.
`scripts/daily_batch.sh merge` runs the same steps automatically.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from mdlib import mapdata  # noqa: E402
from mdlib.common import ROOT  # noqa: E402


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", default=str(ROOT))
    ap.add_argument("--offline", action="store_true", help="do not download waypoints or look up site/drive")
    a = ap.parse_args(argv)
    root = Path(a.root)
    if not a.offline:
        mapdata.refresh_all(root)
    n = mapdata.fill_locations(root, lookup=not a.offline)
    out = mapdata.build_map(root)
    print(f"located {n} new images; {out['plotted']} described images on the map")


if __name__ == "__main__":
    main()
