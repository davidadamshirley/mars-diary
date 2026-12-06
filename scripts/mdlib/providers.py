"""Optional description provider for people who want to call the xAI API directly.

xai : xAI Responses API (grok-4.7 vision); only when XAI_API_KEY is set. Billed to that key's owner.

The default pipeline does NOT use this module: descriptions normally come from a scheduled
Grok Bot routine (see docs/grok-bot-routine.md and scripts/merge_results.py).
"""
from __future__ import annotations

import json
import os
import re
import time
from pathlib import Path

from .http import request_json
from .ratelimit import RateLimiter

QUALITIES = {"ok", "dark", "blurry", "partial"}

PROMPT_HEAD = """You are writing alt text and search metadata for raw, unprocessed images from NASA's Mars rovers (Perseverance and Curiosity). Write for a curious general reader.

Look carefully at each listed image file. For each one return:
- "description": 2-3 plain-English sentences describing only what is visible. Use cautious wording such as "appears to" when unsure. Do not speculate about science, life or water beyond what can be seen. Do not just repeat the camera name.
- "tags": 5-10 short lowercase search tags (e.g. "layered rock", "sand ripples", "wheel tracks").
- "features": zero or more of these where visible: rocks, layered rock, sand, dust devil, sky, rover hardware, helicopter, wheel tracks, calibration target, drill hole, shadow, horizon, close-up.
- "quality": one of "ok", "dark", "blurry", "partial" (partial = mostly empty, cropped or a calibration frame).

Return ONLY one JSON object, with no commentary and no code fences, in exactly this shape:
{"results":[{"file":"<file name>","description":"...","tags":["..."],"features":["..."],"quality":"ok"}]}
Include one entry per file, using the exact file name."""


def build_prompt(entries: list[tuple[str, dict]], *, mode: str) -> str:
    """entries: [(file_name_or_path, image_record)]. mode: 'read' (tell the model to open files) or 'attached'."""
    lines = [PROMPT_HEAD, ""]
    if mode == "read":
        lines.append("Open and view each of these image files with your file-reading tool:")
    else:
        lines.append("The images are attached in this order:")
    for i, (fname, rec) in enumerate(entries, 1):
        ctx = f"{rover_name(rec)} rover, {rec.get('camera', '')} camera, sol {rec.get('sol')}"
        lines.append(f"{i}. {fname}  ({ctx})")
    return "\n".join(lines)


def rover_name(rec: dict) -> str:
    return str(rec.get("rover", "")).capitalize()


def parse_json_text(text: str):
    """Defensively pull the first JSON object/array out of model text (strip ``` fences)."""
    if text is None:
        raise ValueError("empty model output")
    t = text.strip()
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", t, flags=re.I)
    try:
        return json.loads(t)
    except json.JSONDecodeError:
        pass
    for opener, closer in (("{", "}"), ("[", "]")):
        s = t.find(opener)
        e = t.rfind(closer)
        if s != -1 and e > s:
            try:
                return json.loads(t[s:e + 1])
            except json.JSONDecodeError:
                continue
    raise ValueError("no JSON found in model output")


def clean_item(d: dict) -> dict | None:
    desc = d.get("description")
    if not isinstance(desc, str) or len(desc.strip()) < 10:
        return None
    desc = " ".join(desc.split())[:700]
    tags = [" ".join(str(t).lower().split()) for t in (d.get("tags") or []) if str(t).strip()]
    feats = [" ".join(str(t).lower().split()) for t in (d.get("features") or []) if str(t).strip()]
    seen = set()
    tags = [t for t in tags if not (t in seen or seen.add(t))][:12]
    feats = [t for t in dict.fromkeys(feats)][:12]
    q = str(d.get("quality", "ok")).lower().strip()
    return {"text": desc, "tags": tags, "features": feats, "quality": q if q in QUALITIES else "ok"}


def parse_results(text: str, expected: list[str]) -> dict[str, dict]:
    """Return {file: cleaned item} for expected file names found in the model output."""
    data = parse_json_text(text)
    if isinstance(data, dict) and "results" in data:
        items = data["results"]
    elif isinstance(data, list):
        items = data
    elif isinstance(data, dict) and {"description"} <= set(data) and len(expected) == 1:
        items = [dict(data, file=expected[0])]
    elif isinstance(data, dict):
        items = [dict(v, file=k) for k, v in data.items() if isinstance(v, dict)]
    else:
        raise ValueError("unexpected JSON shape")
    out = {}
    by_base = {Path(e).name: e for e in expected}
    for it in items:
        if not isinstance(it, dict):
            continue
        f = Path(str(it.get("file", ""))).name
        if f in by_base:
            c = clean_item(it)
            if c:
                out[by_base[f]] = c
    return out


class ProviderError(RuntimeError):
    pass


class BaseProvider:
    name = "base"
    uses_local_files = True
    label = ""

    def describe(self, items: list[dict], files: list[Path], workdir: Path) -> tuple[dict[str, dict], str]:
        raise NotImplementedError

    def complete_text(self, prompt: str, workdir: Path) -> tuple[str, str]:
        raise NotImplementedError


class XaiProvider(BaseProvider):
    """Optional: xAI Responses API with Grok vision. Billed to the key's owner. One call per image."""
    name = "xai"
    uses_local_files = False
    label = "Grok (xAI API)"
    URL = "https://api.x.ai/v1/responses"

    def __init__(self, model: str = "grok-4.7", api_key: str | None = None, per_minute: float = 30,
                 sleep=time.sleep, clock=time.monotonic, post=request_json):
        self.model = model
        self.api_key = api_key or os.environ.get("XAI_API_KEY")
        if not self.api_key:
            raise ProviderError("XAI_API_KEY is not set; the xai provider is optional and disabled without it")
        self.limiter = RateLimiter(per_minute, clock=clock, sleep=sleep)
        self.sleep, self.post = sleep, post

    def _body(self, content):
        return {"model": self.model, "input": [{"role": "user", "content": content}]}

    def _send(self, body: dict):
        self.limiter.wait()
        return self.post(self.URL, data=body, headers={"Authorization": f"Bearer {self.api_key}"},
                         timeout=120, retries=4, sleep=self.sleep)

    @staticmethod
    def extract_text(resp: dict) -> str:
        if isinstance(resp.get("output_text"), str) and resp["output_text"]:
            return resp["output_text"]
        parts = []
        for o in resp.get("output") or []:
            for c in o.get("content") or []:
                if c.get("type") == "output_text" and c.get("text"):
                    parts.append(c["text"])
        return "".join(parts)

    def describe(self, items, files, workdir):
        out = {}
        for it in items:
            url = it.get("image") or it.get("image_large")
            prompt = build_prompt([("image", it)], mode="attached") + \
                "\nThe single image is attached. Use file name \"image\"."
            body = self._body([{"type": "input_image", "image_url": url, "detail": "high"},
                               {"type": "input_text", "text": prompt}])
            text = self.extract_text(self._send(body))
            res = parse_results(text, ["image"])
            if "image" in res:
                out[it["id"]] = res["image"]
        return out, self.model

    def complete_text(self, prompt, workdir):
        text = self.extract_text(self._send(self._body([{"type": "input_text", "text": prompt}])))
        return text, self.model


def get_provider(name: str, cfg: dict, **kw) -> BaseProvider:
    d = cfg.get("describe", {})
    if name == "xai":
        return XaiProvider(d.get("xai_model", "grok-4.7"), per_minute=float(d.get("xai_requests_per_minute", 30)))
    raise ProviderError(f"unknown provider {name!r} (only the optional 'xai' provider exists; "
                        "the default flow is prepare_batch.py -> Grok Bot routine -> merge_results.py)")
