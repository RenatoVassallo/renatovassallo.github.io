#!/usr/bin/env python3
"""Clean the affiliation logos: remove the white background, trim, write RGBA PNGs.

Pure standard library. Reads every PNG in static/images/logos/src/ (the originals,
kept untouched) and writes the cleaned file to static/images/logos/.

    python3 tools/clean_logos.py

Method ("colour to alpha" against white): each pixel is first flattened on white,
then its opacity becomes its distance from white and its colour is recovered so
that the logo looks identical on a white ground and has clean, antialiased edges
on any other ground. White shapes inside a logo (letters knocked out of a
coloured block) become transparent, which is what a one-colour version needs.
Large files are downsampled with macOS `sips` first when it is available.
"""
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "static", "images", "logos", "src")
OUT = os.path.join(HERE, "..", "static", "images", "logos")
MAX_SIDE = 720      # pixels; logos display at well under half of this
TRIM_ALPHA = 10     # alpha at or below this counts as empty when trimming


def read_png(path):
    data = open(path, "rb").read()
    assert data[:8] == b"\x89PNG\r\n\x1a\n", path
    pos, idat, plte, trns = 8, b"", None, None
    while pos < len(data):
        n, kind = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + n]
        pos += 12 + n
        if kind == b"IHDR":
            w, h, depth, ctype, _c, _f, interlace = struct.unpack(">IIBBBBB", body)
            assert interlace == 0 and depth in (8, 16), (path, depth, interlace)
        elif kind == b"PLTE":
            plte = body
        elif kind == b"tRNS":
            trns = body
        elif kind == b"IDAT":
            idat += body
    raw = zlib.decompress(idat)
    ch = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[ctype]
    bps = depth // 8
    bpp = ch * bps
    stride = w * bpp
    rows, prev, p = [], bytearray(stride), 0
    for _ in range(h):
        f = raw[p]
        line = bytearray(raw[p + 1:p + 1 + stride])
        p += 1 + stride
        if f == 1:
            for i in range(bpp, stride):
                line[i] = (line[i] + line[i - bpp]) & 255
        elif f == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 255
        elif f == 3:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + ((a + prev[i]) >> 1)) & 255
        elif f == 4:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                pr = a if pa <= pb and pa <= pc else (b if pb <= pc else c)
                line[i] = (line[i] + pr) & 255
        rows.append(line)
        prev = line
    px = []  # rows of (r, g, b, a)
    for line in rows:
        row = []
        for x in range(w):
            s = line[x * bpp:(x + 1) * bpp:bps]  # high byte of each channel
            if ctype == 6:
                row.append((s[0], s[1], s[2], s[3]))
            elif ctype == 2:
                row.append((s[0], s[1], s[2], 255))
            elif ctype == 3:
                i = s[0]
                a = trns[i] if trns and i < len(trns) else 255
                row.append((plte[3 * i], plte[3 * i + 1], plte[3 * i + 2], a))
            elif ctype == 4:
                row.append((s[0], s[0], s[0], s[1]))
            else:
                row.append((s[0], s[0], s[0], 255))
        px.append(row)
    return px


def write_png(path, px):
    h, w = len(px), len(px[0])
    raw = bytearray()
    for row in px:
        raw.append(0)
        for r, g, b, a in row:
            raw += bytes((r, g, b, a))

    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)

    with open(path, "wb") as fh:
        fh.write(b"\x89PNG\r\n\x1a\n")
        fh.write(chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)))
        fh.write(chunk(b"IDAT", zlib.compress(bytes(raw), 9)))
        fh.write(chunk(b"IEND", b""))


def white_to_alpha(px):
    out = []
    for row in px:
        new = []
        for r, g, b, a in row:
            t = a / 255.0
            r, g, b = (r * t + 255 * (1 - t), g * t + 255 * (1 - t), b * t + 255 * (1 - t))
            alpha = (255 - min(r, g, b)) / 255.0
            if alpha <= 0.004:
                new.append((0, 0, 0, 0))
                continue
            rr, gg, bb = ((c - 255 * (1 - alpha)) / alpha for c in (r, g, b))
            new.append((max(0, min(255, round(rr))), max(0, min(255, round(gg))),
                        max(0, min(255, round(bb))), round(alpha * 255)))
        out.append(new)
    return out


def trim(px):
    h, w = len(px), len(px[0])
    ys = [y for y in range(h) if any(p[3] > TRIM_ALPHA for p in px[y])]
    xs = [x for x in range(w) if any(px[y][x][3] > TRIM_ALPHA for y in ys)]
    return [row[xs[0]:xs[-1] + 1] for row in px[ys[0]:ys[-1] + 1]]


def main():
    names = sorted(f for f in os.listdir(SRC) if f.lower().endswith(".png"))
    tmp = tempfile.mkdtemp()
    for name in names:
        src = os.path.join(SRC, name)
        work = os.path.join(tmp, name)
        w, h = struct.unpack(">II", open(src, "rb").read()[16:24])
        if shutil.which("sips"):  # re-encode to plain 8-bit; shrink only, never enlarge
            size = ["-Z", str(MAX_SIDE)] if max(w, h) > MAX_SIDE else []
            subprocess.run(["sips", "-s", "format", "png", *size, src, "--out", work],
                           check=True, capture_output=True)
        else:
            shutil.copyfile(src, work)
        px = trim(white_to_alpha(read_png(work)))
        write_png(os.path.join(OUT, name), px)
        print(f"{name:<18} {len(px[0])} x {len(px)}")
    shutil.rmtree(tmp)


if __name__ == "__main__":
    sys.exit(main())
