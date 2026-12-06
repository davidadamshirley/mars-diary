"""Run the Node validation of the trip planner physics (assets/trip-core.js) against NASA/TM-2010-216764 and Mars 2020."""
import shutil
import subprocess

import pytest

from conftest import ROOT


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_trip_core_validation():
    r = subprocess.run(["node", "--test", "scripts/trip_validate.test.mjs"], cwd=ROOT, capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stdout + r.stderr


def test_trip_page_present():
    html = (ROOT / "plan" / "trip.html").read_text(encoding="utf-8")
    assert "Earth to Mars" in html and "trip.js" in html
    for f in ["assets/trip-core.js", "assets/trip.js", "assets/trip.css", "assets/vendor/three/three.module.min.js", "assets/vendor/three/OrbitControls.js"]:
        assert (ROOT / f).exists(), f
