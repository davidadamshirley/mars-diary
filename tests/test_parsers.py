from mdlib import nasa
from mdlib.cameras import credit_for, provenance_label


def test_perseverance_parse(pers_page):
    recs = nasa.parse_page("perseverance", pers_page)
    assert len(recs) == len(pers_page["images"]) > 0
    r = recs[0]
    assert r["rover"] == "perseverance" and isinstance(r["sol"], int)
    assert r["id"] == f"perseverance-{r['sol']}-{r['imageid']}"
    assert r["image"].endswith(".jpg") and r["full_res"].endswith(".png")
    assert r["thumb"].endswith("_320.jpg") and r["image_large"].endswith("_1200.jpg")
    assert r["earth_date"] and len(r["earth_date"]) == 10
    assert "\n" not in r["caption"]
    assert r["nasa_url"].startswith("https://mars.nasa.gov/mars2020/")


def test_perseverance_skips_thumbnails(pers_page):
    pers_page["images"][0]["sample_type"] = "Thumbnail"
    recs = nasa.parse_page("perseverance", pers_page)
    assert len(recs) == len(pers_page["images"]) - 1


def test_perseverance_skips_incomplete(pers_page):
    del pers_page["images"][1]["image_files"]["medium"]
    del pers_page["images"][1]["image_files"]["large"]
    pers_page["images"][2]["imageid"] = None
    assert len(nasa.parse_page("perseverance", pers_page)) == len(pers_page["images"]) - 2


def test_curiosity_parse_and_thumbnail_skip(cur_page):
    raw = nasa.raw_count("curiosity", cur_page)
    recs = nasa.parse_page("curiosity", cur_page)
    assert raw == len(cur_page["items"]) and len(recs) == raw - 1  # the appended thumbnail is skipped
    r = recs[0]
    assert r["rover"] == "curiosity" and r["image"].startswith("https://")
    assert r["nasa_url"].startswith("https://mars.nasa.gov/")
    assert "<" not in r["caption"]
    assert r["id"] == f"curiosity-{r['sol']}-{r['imageid']}"


def test_curiosity_flag_and_sample_type_thumbnail(cur_page):
    cur_page["items"][0]["is_thumbnail"] = True
    cur_page["items"][1]["extended"]["sample_type"] = "thumbnail"
    assert len(nasa.parse_page("curiosity", cur_page)) == len(cur_page["items"]) - 1 - 2


def test_curiosity_non_image_urls_skipped(cur_page):
    cur_page["items"][0]["https_url"] = cur_page["items"][0]["url"] = "https://x.test/file.gif"
    n = len(nasa.parse_page("curiosity", cur_page))
    assert n == len(cur_page["items"]) - 2


def test_page_sols(pers_page, cur_page):
    assert all(isinstance(s, int) for s in nasa.page_sols("perseverance", pers_page))
    assert nasa.page_sols("curiosity", cur_page) == [5093] * len(cur_page["items"])


def test_urls():
    assert "page=3" in nasa.perseverance_page_url(3) and "order=sol+desc" in nasa.perseverance_page_url(0)
    u = nasa.curiosity_page_url(1, 50, 5093)
    assert "condition_2=5093%3Asol" in u and "condition_1=msl%3Amission" in u and "per_page=50" in u
    assert "condition_2" not in nasa.curiosity_page_url(0)


def test_credits():
    assert credit_for("curiosity", "MAHLI") == "NASA/JPL-Caltech/MSSS"
    assert credit_for("curiosity", "MAST_LEFT") == "NASA/JPL-Caltech/MSSS"
    assert credit_for("curiosity", "MARDI") == "NASA/JPL-Caltech/MSSS"
    assert credit_for("perseverance", "MCZ_LEFT") == "NASA/JPL-Caltech/ASU"
    assert credit_for("perseverance", "SUPERCAM_RMI") == "NASA/JPL-Caltech/LANL/CNES/IRAP"
    assert credit_for("perseverance", "NAVCAM_LEFT") == "NASA/JPL-Caltech"
    assert credit_for("curiosity", "NAV_LEFT_B", None) == "NASA/JPL-Caltech"


def test_provenance_labels_honest():
    assert provenance_label("grok-bot") == "Described by Grok"
    assert provenance_label("xai") == "Described by Grok (xAI API)"
    assert "not Grok output" in provenance_label("sample")
