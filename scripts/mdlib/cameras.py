"""Camera names, credit lines and provenance labels."""
from __future__ import annotations

ROVERS = {
    "perseverance": {"name": "Perseverance", "mission": "Mars 2020"},
    "curiosity": {"name": "Curiosity", "mission": "Mars Science Laboratory"},
}

# code -> (friendly short name, long name)
CAMERAS = {
    # Perseverance
    "NAVCAM_LEFT": ("Navcam L", "Navigation Camera (left)"),
    "NAVCAM_RIGHT": ("Navcam R", "Navigation Camera (right)"),
    "FRONT_HAZCAM_LEFT_A": ("Front Hazcam L", "Front Hazard Camera (left)"),
    "FRONT_HAZCAM_RIGHT_A": ("Front Hazcam R", "Front Hazard Camera (right)"),
    "REAR_HAZCAM_LEFT": ("Rear Hazcam L", "Rear Hazard Camera (left)"),
    "REAR_HAZCAM_RIGHT": ("Rear Hazcam R", "Rear Hazard Camera (right)"),
    "MCZ_LEFT": ("Mastcam-Z L", "Mastcam-Z (left)"),
    "MCZ_RIGHT": ("Mastcam-Z R", "Mastcam-Z (right)"),
    "SUPERCAM_RMI": ("SuperCam RMI", "SuperCam Remote Micro-Imager"),
    "SKYCAM": ("Skycam", "MEDA Skycam"),
    "PIXL_MCC": ("PIXL MCC", "PIXL Micro Context Camera"),
    "SHERLOC_WATSON": ("WATSON", "SHERLOC WATSON imager"),
    "SHERLOC_ACI": ("SHERLOC ACI", "SHERLOC Autofocus Context Imager"),
    "CACHECAM": ("CacheCam", "Sample Caching System camera"),
    "LCAM": ("LCAM", "Lander Vision System camera"),
    "EDLCAM": ("EDL cam", "Entry, Descent and Landing camera"),
    # Curiosity
    "MAST_LEFT": ("Mastcam L", "Mast Camera (left)"),
    "MAST_RIGHT": ("Mastcam R", "Mast Camera (right)"),
    "MAHLI": ("MAHLI", "Mars Hand Lens Imager"),
    "MARDI": ("MARDI", "Mars Descent Imager"),
    "CHEMCAM_RMI": ("ChemCam RMI", "ChemCam Remote Micro-Imager"),
    "NAV_LEFT_A": ("Navcam L", "Navigation Camera (left)"),
    "NAV_LEFT_B": ("Navcam L", "Navigation Camera (left)"),
    "NAV_RIGHT_A": ("Navcam R", "Navigation Camera (right)"),
    "NAV_RIGHT_B": ("Navcam R", "Navigation Camera (right)"),
    "FHAZ_LEFT_A": ("Front Hazcam L", "Front Hazard Camera (left)"),
    "FHAZ_LEFT_B": ("Front Hazcam L", "Front Hazard Camera (left)"),
    "FHAZ_RIGHT_A": ("Front Hazcam R", "Front Hazard Camera (right)"),
    "FHAZ_RIGHT_B": ("Front Hazcam R", "Front Hazard Camera (right)"),
    "RHAZ_LEFT_A": ("Rear Hazcam L", "Rear Hazard Camera (left)"),
    "RHAZ_LEFT_B": ("Rear Hazcam L", "Rear Hazard Camera (left)"),
    "RHAZ_RIGHT_A": ("Rear Hazcam R", "Rear Hazard Camera (right)"),
    "RHAZ_RIGHT_B": ("Rear Hazcam R", "Rear Hazard Camera (right)"),
}


def camera_name(code: str) -> str:
    if code in CAMERAS:
        return CAMERAS[code][0]
    return code.replace("_", " ").title()


def camera_long_name(code: str) -> str:
    if code in CAMERAS:
        return CAMERAS[code][1]
    return camera_name(code)


def credit_for(rover: str, camera: str, feed_credit: str | None = None) -> str:
    """Credit line following the NASA/JPL image use policy conventions."""
    if rover == "curiosity" and camera in ("MAHLI", "MARDI", "MAST_LEFT", "MAST_RIGHT"):
        return "NASA/JPL-Caltech/MSSS"
    if rover == "perseverance" and camera in ("MCZ_LEFT", "MCZ_RIGHT"):
        return "NASA/JPL-Caltech/ASU"
    if camera == "SUPERCAM_RMI":
        return "NASA/JPL-Caltech/LANL/CNES/IRAP"
    return feed_credit or "NASA/JPL-Caltech"


PROVIDER_LABELS = {
    "grok-bot": "Described by Grok",
    "xai": "Described by Grok (xAI API)",
    "sample": "Sample description written for the demo \u2014 not Grok output",
}


def provenance_label(provider: str) -> str:
    return PROVIDER_LABELS.get(provider, f"Described by {provider}")
