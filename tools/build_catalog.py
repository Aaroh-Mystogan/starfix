"""Build Starfix's extended star catalogue (site/models/stars_extra.json) from the HYG database.

    1. Download https://www.astronexus.com/downloads/catalogs/hygdata_v42.csv.gz   (HYG 4.2, CC BY-SA 4.0, ~14 MB)
    2. python tools/build_catalog.py hygdata_v42.csv.gz --mag 5.5

The website's built-in list has the 230 brightest named stars, which is what the pattern recogniser
indexes. The extended list adds fainter stars (to magnitude 5.5 by default: about 2,800 stars, ~120 KB)
that are used after recognition to match many more points in the photo, which tightens the camera fit,
and helps narrower lenses where only a few bright stars are in frame. If the file is missing, the site
works exactly as before.

Each row: [name, constellation, ra_deg, dec_deg, mag, pmRA_mas_per_yr (includes cos dec), pmDec_mas_per_yr].
Stars already in the built-in list (matched by Hipparcos number or position) are skipped.
"""
from __future__ import annotations

import argparse
import csv
import gzip
import io
import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def builtin_positions():
    """(ra_deg, dec_deg) of the stars already built into site/solver.js."""
    src = (ROOT / "site" / "solver.js").read_text(encoding="utf8")
    out = []
    for m in re.finditer(r'\["[^"]+",\s*"[^"]*",\s*"([^"]+)",\s*"([^"]+)"', src):
        h, d = m.group(1), m.group(2)
        hp = [float(x) for x in re.split(r"[ :hms]+", h.strip()) if x]
        sign = -1 if d.strip().startswith("-") else 1
        dp = [abs(float(x)) for x in re.split(r"[ :°'\"d]+", d.strip().lstrip("+-")) if x]
        ra = 15 * (hp[0] + (hp[1] if len(hp) > 1 else 0) / 60 + (hp[2] if len(hp) > 2 else 0) / 3600)
        dec = sign * (dp[0] + (dp[1] if len(dp) > 1 else 0) / 60 + (dp[2] if len(dp) > 2 else 0) / 3600)
        out.append((ra, dec))
    return out


def sep_deg(a, b):
    r1, d1, r2, d2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    c = math.sin(d1) * math.sin(d2) + math.cos(d1) * math.cos(d2) * math.cos(r1 - r2)
    return math.degrees(math.acos(max(-1, min(1, c))))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("hyg", help="hygdata_v42.csv or .csv.gz")
    ap.add_argument("--mag", type=float, default=5.5, help="faintest magnitude to keep")
    ap.add_argument("--out", default=str(ROOT / "site" / "models" / "stars_extra.json"))
    a = ap.parse_args()
    raw = open(a.hyg, "rb").read()
    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    rows = csv.DictReader(io.StringIO(raw.decode("utf8")))
    have = builtin_positions()
    print(f"built-in stars found in solver.js: {len(have)}")
    keep = []
    for r in rows:
        try:
            mag = float(r["mag"])
        except (ValueError, KeyError):
            continue
        if mag > a.mag or r.get("proper") == "Sol" or r.get("id") == "0":
            continue
        ra, dec = math.degrees(float(r["rarad"])), math.degrees(float(r["decrad"]))
        if any(abs(dec - d) < 0.1 and sep_deg((ra, dec), (r0, d)) < 0.1 for r0, d in have):
            continue
        if r.get("proper"):
            name = r["proper"]
        elif r.get("bayer") or r.get("flam"):
            name = f"{r.get('bayer') or r.get('flam')} {r.get('con', '')}".strip()
        elif r.get("hip"):
            name = "HIP " + r["hip"]
        else:
            name = "HYG " + r["id"]
        pm = lambda k: round(float(r[k]), 1) if r.get(k) not in (None, "") else 0
        keep.append([name, r.get("con", ""), round(ra, 5), round(dec, 5), round(mag, 2), pm("pmra"), pm("pmdec")])
    keep.sort(key=lambda s: s[4])
    meta = {"source": "HYG database v4.2 (astronexus.com), CC BY-SA 4.0", "magLimit": a.mag, "n": len(keep),
            "columns": ["name", "con", "raDeg", "decDeg", "mag", "pmRA_masyr_cosdec", "pmDec_masyr"]}
    Path(a.out).write_text(json.dumps({"meta": meta, "stars": keep}, separators=(",", ":")), encoding="utf8")
    print(f"wrote {len(keep)} stars to {a.out} ({Path(a.out).stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
