import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
FIX = Path(__file__).parent / "fixtures"


def load_fixture(name):
    return json.loads((FIX / name).read_text(encoding="utf-8"))


@pytest.fixture
def pers_page():
    return load_fixture("perseverance_page.json")


@pytest.fixture
def cur_page():
    return load_fixture("curiosity_page.json")


@pytest.fixture
def tmp_root(tmp_path):
    (tmp_path / "data" / "sols").mkdir(parents=True)
    (tmp_path / "data" / "index").mkdir(parents=True)
    (tmp_path / "site.json").write_text(json.dumps({"base_url": "https://example.org/diary/"}))
    return tmp_path


def make_image(rover="perseverance", sol=100, n=1, camera="NAVCAM_LEFT", **kw):
    iid = f"IMG{n:04d}"
    d = {"id": f"{rover}-{sol}-{iid}", "rover": rover, "sol": sol, "imageid": iid, "camera": camera,
         "date_taken": f"2026-01-01T00:{n % 60:02d}:00", "earth_date": "2026-01-01", "title": f"Sol {sol}", "caption": "cap",
         "image": f"https://x.test/{iid}_800.jpg", "image_large": f"https://x.test/{iid}_1200.jpg",
         "thumb": f"https://x.test/{iid}_320.jpg", "full_res": f"https://x.test/{iid}.png",
         "nasa_url": "https://mars.nasa.gov/x", "credit": "NASA/JPL-Caltech"}
    d.update(kw)
    return d


@pytest.fixture(autouse=True)
def _no_map_network(monkeypatch):
    """merge_results would otherwise download NASA rover waypoints; tests never touch the network."""
    monkeypatch.setenv("NO_MAP_FETCH", "1")
