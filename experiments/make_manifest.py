"""Build the answer key for the real-photo benchmark.

    python experiments/make_manifest.py PHOTO_FOLDER [--truth truth.csv] > experiments/benchmark/manifest.json

For every JPEG in the folder this reads, from the phone's own EXIF data:
  - capture time (DateTimeOriginal + SubSecTimeOriginal), its UTC offset (OffsetTimeOriginal)
    and exposure time, giving the UTC instant of mid-exposure;
  - the 35 mm-equivalent focal length;
  - the GPS position, which is the TRUE location (the solver never sees it).

Photos without EXIF (sent through a messaging app, screenshots, etc.) can still be used by listing
them in an optional truth.csv with columns: file,lat,lon,utc[,horizon_type][,note]
where utc is ISO 8601, e.g. 2026-11-12T07:01:00Z. A row in truth.csv overrides the EXIF values.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import os
import sys

from PIL import Image
from PIL.ExifTags import GPSTAGS, TAGS


def exif_of(path):
    try:
        im = Image.open(path)
        raw = im._getexif() or {}
    except Exception:
        return {}, None
    tags = {TAGS.get(k, k): v for k, v in raw.items()}
    gps = {GPSTAGS.get(k, k): v for k, v in (tags.get("GPSInfo") or {}).items()} if isinstance(tags.get("GPSInfo"), dict) else {}
    return tags, gps


def dms(v):
    d, m, s = (float(x) for x in v)
    return d + m / 60 + s / 3600


def parse_offset(s):
    if not s or not isinstance(s, str) or len(s) < 6:
        return None
    sign = -1 if s[0] == "-" else 1
    h, m = s[1:].split(":")[:2]
    return sign * (int(h) + int(m) / 60)


def entry_from_exif(path):
    t, g = exif_of(path)
    e = {"file": os.path.abspath(path), "name": os.path.basename(path), "source": "exif"}
    when = t.get("DateTimeOriginal") or t.get("DateTime")
    off = parse_offset(t.get("OffsetTimeOriginal") or t.get("OffsetTime"))
    if when and off is not None:
        local = dt.datetime.strptime(when.strip(), "%Y:%m:%d %H:%M:%S")
        sub = str(t.get("SubsecTimeOriginal") or t.get("SubSecTimeOriginal") or "").strip()
        if sub.isdigit():
            local += dt.timedelta(seconds=float("0." + sub))
        exp = t.get("ExposureTime")
        if exp:
            local += dt.timedelta(seconds=float(exp) / 2)  # middle of the exposure
        utc = local - dt.timedelta(hours=off)
        e["utc"] = utc.replace(tzinfo=dt.timezone.utc).isoformat().replace("+00:00", "Z")
        e["utcOffsetH"] = off
        e["timeSigmaSec"] = 2
    elif when:
        e["note"] = "EXIF time has no UTC offset; add this photo to truth.csv with its UTC time"
    if t.get("FocalLengthIn35mmFilm"):
        e["f35"] = float(t["FocalLengthIn35mmFilm"])
    if g.get("GPSLatitude") and g.get("GPSLongitude"):
        lat, lon = dms(g["GPSLatitude"]), dms(g["GPSLongitude"])
        if g.get("GPSLatitudeRef") == "S":
            lat = -lat
        if g.get("GPSLongitudeRef") == "W":
            lon = -lon
        if not (lat == 0 and lon == 0):
            e["truth"] = {"lat": lat, "lon": lon}
    e["camera"] = " ".join(str(t.get(k, "")).strip() for k in ("Make", "Model")).strip() or None
    return e


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folder")
    ap.add_argument("--truth", help="CSV of file,lat,lon,utc[,horizon_type][,note] for photos without EXIF")
    a = ap.parse_args()
    over = {}
    if a.truth:
        for r in csv.DictReader(open(a.truth, encoding="utf-8")):
            over[r["file"].strip()] = r
    out = []
    for name in sorted(os.listdir(a.folder)):
        if not name.lower().endswith((".jpg", ".jpeg")):
            continue
        e = entry_from_exif(os.path.join(a.folder, name))
        r = over.get(name)
        if r:
            e["truth"] = {"lat": float(r["lat"]), "lon": float(r["lon"])}
            if r.get("utc"):
                e["utc"] = r["utc"].strip(); e["timeSigmaSec"] = float(r.get("time_sigma_sec") or 60); e["source"] = "truth.csv"
            if r.get("horizon_type"):
                e["horizonType"] = r["horizon_type"].strip()
            if r.get("note"):
                e["note"] = r["note"].strip()
        e["usable"] = bool(e.get("truth") and e.get("utc"))
        out.append(e)
    n = sum(e["usable"] for e in out)
    print(f"{len(out)} photos, {n} usable (have both a true location and a UTC time)", file=sys.stderr)
    for e in out:
        if not e["usable"]:
            print(f"  skipped {e['name']}: " + ("no GPS" if not e.get("truth") else e.get("note", "no time")), file=sys.stderr)
    json.dump(out, sys.stdout, indent=1)


if __name__ == "__main__":
    main()
