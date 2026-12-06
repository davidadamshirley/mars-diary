"""Site-wide design polish: one h1, alt text, footer credit, reduced motion, WebGL fallback, skeleton/error helpers, a11y basics."""
import re
import sys

import pytest

from conftest import ROOT

sys.path.insert(0, str(ROOT / "scripts"))
import sync_nav  # noqa: E402

PAGES = sync_nav.pages()
ids = [p.relative_to(ROOT).as_posix() for p in PAGES]


def css(*names):
    return "".join((ROOT / n).read_text(encoding="utf-8") for n in names)


@pytest.mark.parametrize("page", PAGES, ids=ids)
def test_one_h1_alt_text_footer_and_viewport(page):
    html = page.read_text(encoding="utf-8")
    assert len(re.findall(r"<h1\b", html)) == 1, "exactly one h1"
    for tag in re.findall(r"<img\b[^>]*>", html):
        assert re.search(r"\balt=", tag), f"img without alt: {tag[:80]}"
    assert "NASA/JPL-Caltech" in html and 'id="site-footer"' in html
    assert 'name="viewport"' in html and "display=swap" in html and 'rel="preconnect" href="https://fonts.googleapis.com"' in html


@pytest.mark.parametrize("page", PAGES, ids=ids)
def test_no_skipped_heading_levels_in_static_markup(page):
    html = re.sub(r"<script.*?</script>", "", page.read_text(encoding="utf-8"), flags=re.S)
    levels = [int(m) for m in re.findall(r"<h([1-6])\b", html)]
    for a, b in zip(levels, levels[1:]):
        assert b - a <= 1, f"{page.name}: h{a} followed by h{b}"


def test_non_hero_static_images_are_lazy():
    for p in PAGES:
        html = p.read_text(encoding="utf-8")
        eager = 0
        for tag in re.findall(r"<img\b[^>]*>", html):
            if "hero-img" in tag or 'id="photo-' in tag or "data-src" in tag or 'id="ss-img' in tag:
                continue
            assert 'decoding="async"' in tag, (p.name, tag[:90])
            if 'loading="eager"' in tag:      # a diary page's first photo is its largest content paint
                eager += 1
            else:
                assert 'loading="lazy"' in tag, (p.name, tag[:90])
        assert eager <= 2, p.name      # one per rover gallery


def test_reduced_motion_rules_exist_globally_and_per_component():
    style = css("assets/style.css")
    assert "@media (prefers-reduced-motion: reduce)" in style
    block = style.split("@media (prefers-reduced-motion: reduce)")
    assert any("animation-duration: .001ms" in b and "transition-duration: .001ms" in b for b in block)   # the one global rule
    assert any(".skeleton::after" in b for b in block) and any(".menu-badge" in b for b in block) and any(".reveal" in b for b in block)
    assert "prefers-reduced-motion" in css("assets/nav.css") and "prefers-reduced-motion" in css("assets/ui.js")


def test_shared_components_and_states_exist():
    style = css("assets/style.css")
    for sel in (".page-head", ".card-ui", ".btn.primary", ".pill-perseverance", ".pill-curiosity", ".pill-measured", ".pill-computed", ".pill-modelled",
                ".pill-archive", ".pill-grok", ".pill-sample", ".skeleton", ".state-box.error", ".site-footer", ".gate-poster"):
        assert sel in style, sel
    ui = css("assets/ui.js")
    for fn in ("MDUI.skeleton", "MDUI.error", "MDUI.empty", "MDUI.reveal", "MDUI.retry", "Retry"):
        assert fn in ui, fn


def test_every_page_loads_ui_helpers_after_the_footer_except_the_window():
    for p in PAGES:
        html = p.read_text(encoding="utf-8")
        if p.name == "window.html":
            assert "assets/ui.js" not in html
        else:
            assert html.count("assets/ui.js") == 1 and html.index("assets/ui.js") > html.index("</footer>"), p


@pytest.mark.parametrize("page", ["globe.html", "rovers.html"])
def test_webgl_pages_have_a_poster_and_load_button_and_no_eager_3d_script(page):
    html = (ROOT / page).read_text(encoding="utf-8")
    assert "data-gate-poster" in html and "data-gate-load" in html and ">Load 3D<" in html
    assert 'src="assets/gate.js"' in html
    # the heavy scripts are only named in the gate's data-scripts, never loaded directly
    assert not re.search(r'<script[^>]*type="module"[^>]*src="assets/(globe\.js|vendor/model-viewer)', html)
    js = css("assets/gate.js")
    for needle in ("768px", "saveData", "deviceMemory", "hardwareConcurrency", "webgl"):
        assert needle in js, needle
    if page == "globe.html":
        assert 'data-src="assets/globe/mars-color-2048.jpg"' in html


def test_form_controls_are_16px_on_phones_and_taps_are_44px():
    style = css("assets/style.css")
    assert "font-size: 16px !important" in style and "--tap: 44px" in style
    assert "min-height: var(--tap)" in style
    assert "min-height: 44px" in css("assets/rocks.css") and "min-height: 44px" in css("assets/detective.css")


def test_muted_text_contrast_is_at_least_aa():
    def lum(h):
        c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
        c = [x / 12.92 if x <= .03928 else ((x + .055) / 1.055) ** 2.4 for x in c]
        return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]

    def ratio(a, b):
        la, lb = sorted((lum(a), lum(b)), reverse=True)
        return (la + .05) / (lb + .05)

    root = css("assets/style.css").split("* { box-sizing")[0]
    toks = dict(re.findall(r"--([a-z0-9-]+): (#[0-9a-f]{6})", root))
    toks["text"] = "#ffffff"
    for name in ("muted", "text") + tuple(k for k in toks if k.startswith(("cat-", "kind-", "rover-"))):
        for bg in ("#000000", toks["surface"], toks["surface-2"]):
            assert ratio(toks[name], bg) >= 4.5, (name, bg, ratio(toks[name], bg))
