"""Parsers and fetchers for the two NASA raw-image JSON feeds."""
from __future__ import annotations

import time
from urllib.parse import urlencode

from .cameras import credit_for
from .common import make_id
from .http import request_json

PERSEVERANCE_URL = "https://mars.nasa.gov/rss/api/"
CURIOSITY_URL = "https://mars.nasa.gov/api/v1/raw_image_items/"
NASA_ORIGIN = "https://mars.nasa.gov"


def perseverance_page_url(page: int, num: int = 100) -> str:
    q = {"feed": "raw_images", "category": "mars2020", "feedtype": "json",
         "num": num, "page": page, "order": "sol desc"}
    return PERSEVERANCE_URL + "?" + urlencode(q)


def curiosity_page_url(page: int, per_page: int = 100, sol: int | None = None) -> str:
    q = [("order", "sol desc"), ("per_page", per_page), ("page", page), ("condition_1", "msl:mission")]
    if sol is not None:
        q.append(("condition_2", f"{int(sol)}:sol"))
    return CURIOSITY_URL + "?" + urlencode(q)


def _date_part(s):
    return s[:10] if s else None


def _site_drive(item: dict) -> dict:
    """Rover `site` and `drive` counters (used to place the image on the map), when NASA gives them."""
    out = {}
    for k in ("site", "drive"):
        v = item.get(k)
        try:
            if v is not None and str(v).strip() != "":
                out[k] = int(v)
        except (TypeError, ValueError):
            pass
    return out


def parse_perseverance(item: dict) -> dict | None:
    """Normalise one Perseverance feed item. Returns None for thumbnails/unusable items."""
    files = item.get("image_files") or {}
    if str(item.get("sample_type", "")).lower() == "thumbnail":
        return None
    imageid = item.get("imageid")
    if not imageid or item.get("sol") is None:
        return None
    medium = files.get("medium") or files.get("large")
    if not medium:
        return None
    cam = (item.get("camera") or {}).get("instrument") or "UNKNOWN"
    sol = int(item["sol"])
    return {
        "id": make_id("perseverance", sol, imageid),
        "rover": "perseverance",
        "sol": sol,
        "imageid": imageid,
        "camera": cam,
        "date_taken": item.get("date_taken_utc"),
        "earth_date": _date_part(item.get("date_taken_utc")),
        "title": (item.get("title") or "").strip(),
        "caption": " ".join((item.get("caption") or "").split()),
        "image": medium,
        "image_large": files.get("large") or medium,
        "thumb": files.get("small") or medium,
        "full_res": files.get("full_res"),
        "nasa_url": item.get("link"),
        "credit": credit_for("perseverance", cam, item.get("credit")),
        **_site_drive(item),
    }


def _strip_html(s: str) -> str:
    out, intag = [], False
    for ch in s:
        if ch == "<":
            intag = True
            out.append(" ")
        elif ch == ">":
            intag = False
        elif not intag:
            out.append(ch)
    return " ".join("".join(out).split())


def parse_curiosity(item: dict) -> dict | None:
    ext = item.get("extended") or {}
    if item.get("is_thumbnail") or str(ext.get("sample_type", "")).lower() == "thumbnail":
        return None
    imageid = item.get("imageid")
    url = item.get("https_url") or item.get("url")
    if not imageid or item.get("sol") is None or not url:
        return None
    if not url.lower().endswith((".jpg", ".jpeg", ".png")):
        return None
    cam = item.get("instrument") or "UNKNOWN"
    sol = int(item["sol"])
    link = item.get("link") or ""
    desc = _strip_html(item.get("description") or "")
    # Curiosity descriptions are long boilerplate; keep only the first sentence.
    caption = desc.split(". ")[0].rstrip(".") + "." if desc else ""
    return {
        "id": make_id("curiosity", sol, imageid),
        "rover": "curiosity",
        "sol": sol,
        "imageid": imageid,
        "camera": cam,
        "date_taken": item.get("date_taken"),
        "earth_date": _date_part(item.get("date_taken")),
        "title": (item.get("title") or "").strip(),
        "caption": caption,
        "image": url,
        "image_large": url,
        "thumb": url,
        "full_res": url,
        "nasa_url": (NASA_ORIGIN + link) if link.startswith("/") else (link or None),
        "credit": credit_for("curiosity", cam, item.get("image_credit")),
        **_site_drive(item),
    }


def parse_page(rover: str, payload: dict) -> list[dict]:
    items = payload.get("images" if rover == "perseverance" else "items") or []
    parser = parse_perseverance if rover == "perseverance" else parse_curiosity
    out = []
    for it in items:
        rec = parser(it)
        if rec:
            out.append(rec)
    return out


def raw_count(rover: str, payload: dict) -> int:
    return len(payload.get("images" if rover == "perseverance" else "items") or [])


def page_sols(rover: str, payload: dict) -> list[int]:
    items = payload.get("images" if rover == "perseverance" else "items") or []
    return [int(i["sol"]) for i in items if i.get("sol") is not None]


class NasaClient:
    """Thin fetcher; `getter(url)` is injectable for tests."""

    def __init__(self, getter=None, delay: float = 0.5, timeout: float = 60, sleep=time.sleep):
        self.getter = getter or (lambda url: request_json(url, timeout=timeout))
        self.delay = delay
        self.sleep = sleep
        self.calls = 0

    def get(self, url: str) -> dict:
        if self.calls and self.delay:
            self.sleep(self.delay)
        self.calls += 1
        return self.getter(url)

    def perseverance_page(self, page: int, num: int = 100) -> dict:
        return self.get(perseverance_page_url(page, num))

    def curiosity_page(self, page: int, per_page: int = 100, sol: int | None = None) -> dict:
        return self.get(curiosity_page_url(page, per_page, sol))
