"""Read EXIF metadata, including Apple's MakerNote, straight from an iPhone HEIC (or JPEG) file.

    python model/heic_meta.py photo.HEIC [more files...]        # prints JSON per file

No image decoder is needed: HEIC is an ISO base-media container whose 'Exif' item holds an ordinary
TIFF/EXIF block. Reported fields: capture time with sub-seconds and UTC offset, exposure, 35 mm focal
length, lens, GPS position (used only as the answer key), image size and orientation, and from Apple's
MakerNote the AccelerationVector: the phone's gravity reading at capture, in units of g, in the
camera's frame. That vector tells which way is down when the photo was taken.
"""
from __future__ import annotations

import json
import struct
import sys

# ------------------------------------------------------------------ ISO-BMFF (HEIC) container


def boxes(buf, start, end):
    p = start
    while p + 8 <= end:
        size, typ = struct.unpack(">I4s", buf[p:p + 8])
        hdr = 8
        if size == 1:
            size = struct.unpack(">Q", buf[p + 8:p + 16])[0]; hdr = 16
        elif size == 0:
            size = end - p
        if size < hdr:
            break
        yield typ.decode("latin-1"), p + hdr, p + size
        p += size


def heic_exif(buf):
    meta = next(((s, e) for t, s, e in boxes(buf, 0, len(buf)) if t == "meta"), None)
    if not meta:
        return None
    ms, me = meta[0] + 4, meta[1]  # meta is a FullBox
    sub = {t: (s, e) for t, s, e in boxes(buf, ms, me)}
    # item infos: find the Exif item id
    s, e = sub["iinf"]; ver = buf[s]; p = s + 4
    count = struct.unpack(">H", buf[p:p + 2])[0] if ver == 0 else struct.unpack(">I", buf[p:p + 4])[0]
    p += 2 if ver == 0 else 4
    exif_id = None
    for t, bs, be in boxes(buf, p, e):
        if t != "infe":
            continue
        v = buf[bs]
        if v >= 2:
            q = bs + 4
            iid = struct.unpack(">H" if v == 2 else ">I", buf[q:q + (2 if v == 2 else 4)])[0]; q += 2 if v == 2 else 4
            q += 2  # protection index
            itype = buf[q:q + 4].decode("latin-1")
            if itype == "Exif":
                exif_id = iid
    if exif_id is None:
        return None
    # item locations
    s, e = sub["iloc"]; ver = buf[s]; p = s + 4
    a, b = buf[p], buf[p + 1]; p += 2
    off_sz, len_sz, base_sz = a >> 4, a & 15, b >> 4
    idx_sz = (b & 15) if ver in (1, 2) else 0
    n = struct.unpack(">H", buf[p:p + 2])[0] if ver < 2 else struct.unpack(">I", buf[p:p + 4])[0]
    p += 2 if ver < 2 else 4

    def rd(sz):
        nonlocal p
        if sz == 0:
            return 0
        v = int.from_bytes(buf[p:p + sz], "big"); p += sz; return v
    for _ in range(n):
        iid = rd(2 if ver < 2 else 4)
        if ver in (1, 2):
            rd(2)  # construction method
        rd(2)  # data reference index
        base = rd(base_sz)
        ext = rd(2)
        exts = []
        for _ in range(ext):
            if idx_sz:
                rd(idx_sz)
            eo = rd(off_sz); el = rd(len_sz); exts.append((base + eo, el))
        if iid == exif_id:
            data = b"".join(buf[o:o + l] for o, l in exts)
            tiff_off = struct.unpack(">I", data[:4])[0]
            return data[4 + tiff_off:]
    return None


def jpeg_exif(buf):
    p = 2
    while p + 4 <= len(buf) and buf[p] == 0xFF:
        marker = buf[p + 1]; ln = struct.unpack(">H", buf[p + 2:p + 4])[0]
        if marker == 0xE1 and buf[p + 4:p + 10] == b"Exif\x00\x00":
            return buf[p + 10:p + 2 + ln]
        if marker == 0xDA:
            break
        p += 2 + ln
    return None

# ------------------------------------------------------------------ TIFF / EXIF

TYPES = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8}


def read_ifd(t, off, bo, base=0):
    """Return {tag: value} for the IFD at off (offsets relative to base)."""
    out = {}
    n = struct.unpack(bo + "H", t[base + off:base + off + 2])[0]
    for i in range(n):
        e = base + off + 2 + 12 * i
        tag, typ, cnt = struct.unpack(bo + "HHI", t[e:e + 8])
        sz = TYPES.get(typ, 1) * cnt
        voff = e + 8 if sz <= 4 else base + struct.unpack(bo + "I", t[e + 8:e + 12])[0]
        raw = t[voff:voff + sz]
        if typ == 2:
            v = raw.split(b"\x00")[0].decode("latin-1", "replace")
        elif typ in (3, 8):
            v = list(struct.unpack(bo + ("H" if typ == 3 else "h") * cnt, raw))
        elif typ in (4, 9):
            v = list(struct.unpack(bo + ("I" if typ == 4 else "i") * cnt, raw))
        elif typ in (5, 10):
            f = "I" if typ == 5 else "i"
            nums = struct.unpack(bo + f * (2 * cnt), raw)
            v = [nums[2 * k] / nums[2 * k + 1] if nums[2 * k + 1] else 0.0 for k in range(cnt)]
        else:
            v = raw
        if isinstance(v, list) and len(v) == 1:
            v = v[0]
        out[tag] = (v, voff)
    return out


def parse_exif(t):
    bo = "<" if t[:2] == b"II" else ">"
    ifd0 = read_ifd(t, struct.unpack(bo + "I", t[4:8])[0], bo)
    r = {"make": ifd0.get(0x010F, (None,))[0], "model": ifd0.get(0x0110, (None,))[0], "orientation": ifd0.get(0x0112, (None,))[0],
         "software": ifd0.get(0x0131, (None,))[0]}
    ex = read_ifd(t, ifd0[0x8769][0], bo) if 0x8769 in ifd0 else {}
    g = lambda k: ex.get(k, (None,))[0]
    r.update({"dateTimeOriginal": g(0x9003), "offsetTimeOriginal": g(0x9011), "subSecTimeOriginal": g(0x9291),
              "exposureTime": g(0x829A), "fNumber": g(0x829D), "iso": g(0x8827), "focalLength": g(0x920A),
              "focalLength35": g(0xA405), "lensModel": g(0xA434), "width": g(0xA002), "height": g(0xA003)})
    if 0x8825 in ifd0:
        gp = read_ifd(t, ifd0[0x8825][0], bo); gg = lambda k: gp.get(k, (None,))[0]
        if gg(2) and gg(4):
            lat = gg(2)[0] + gg(2)[1] / 60 + gg(2)[2] / 3600; lon = gg(4)[0] + gg(4)[1] / 60 + gg(4)[2] / 3600
            if gg(1) == "S":
                lat = -lat
            if gg(3) == "W":
                lon = -lon
            r["gps"] = {"lat": lat, "lon": lon, "alt": gg(6), "hAccuracyM": gg(31), "imgDirection": gg(17), "imgDirectionRef": gg(16)}
    # Apple MakerNote: "Apple iOS\0" + version + "MM", then an IFD whose offsets are relative to the MakerNote start
    if 0x927C in ex:
        mn_off = ex[0x927C][1]
        if t[mn_off:mn_off + 9] == b"Apple iOS":
            mbo = ">" if t[mn_off + 12:mn_off + 14] == b"MM" else "<"
            try:
                mn = read_ifd(t, 14, mbo, base=mn_off)
                if 0x0008 in mn:
                    r["accelerationVector"] = mn[0x0008][0]   # [x, y, z] in g, camera frame
                r["appleMakerNoteTags"] = sorted(hex(k) for k in mn)
            except Exception as err:  # noqa: BLE001
                r["makerNoteError"] = str(err)
    return r


def read_meta(path):
    buf = open(path, "rb").read()
    t = jpeg_exif(buf) if buf[:2] == b"\xff\xd8" else heic_exif(buf)
    return parse_exif(t) if t else None


if __name__ == "__main__":
    out = {}
    for f in sys.argv[1:]:
        out[f.rsplit("/", 1)[-1]] = read_meta(f)
    print(json.dumps(out, indent=1, default=str))
