import shutil
import subprocess
from pathlib import Path

import pytest

pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="node not installed")


def test_search_js_matches_python_and_ranks():
    r = subprocess.run(["node", str(Path(__file__).parent / "search_js_test.js")], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
