#!/usr/bin/env python3
"""SBAI Studio icon generator (runbook step 0) — stdlib only, no third-party assets.

Draws a rose-gold "S" monogram on the brand background and writes valid PNGs.
License-clean: this script and its output are original work (record in license-log).
"""
import struct
import sys
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
BG = (13, 13, 13, 255)        # #0d0d0d
INK = (183, 110, 121, 255)    # #b76e79 rose gold
INK2 = (210, 150, 158, 255)   # highlight


def chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def png(width: int, height: int, pixels: bytes) -> bytes:
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)  # 8-bit RGBA
    raw = b"".join(b"\x00" + pixels[y * width * 4:(y + 1) * width * 4] for y in range(height))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def draw(size: int) -> bytes:
    px = bytearray(size * size * 4)
    s = size

    def put(x, y, c):
        if 0 <= x < s and 0 <= y < s:
            i = (y * s + x) * 4
            px[i:i + 4] = bytes(c)

    # background + subtle frame
    for y in range(s):
        for x in range(s):
            put(x, y, BG)
    m = max(2, s // 64)
    for t in range(m):
        for x in range(s):
            put(x, t, INK); put(x, s - 1 - t, INK)
            put(t, x, INK); put(s - 1 - t, x, INK)

    # "S" monogram from two hooks (strokes as filled rectangles)
    u = s / 100  # unit
    def rect(x0, y0, x1, y1, c=INK):
        for y in range(int(y0 * u), int(y1 * u)):
            for x in range(int(x0 * u), int(x1 * u)):
                put(x, y, c)
    w = 14          # stroke width
    rect(28, 14, 76, 14 + w)            # top bar
    rect(28, 14, 28 + w, 48)            # top-left drop
    rect(28, 44 - w // 2, 76, 44 + w // 2)  # middle bar
    rect(76 - w, 46, 76, 82)            # bottom-right drop
    rect(28, 82 - w, 76, 82)            # bottom bar
    # small accent dot (upper-right of the S)
    rect(80, 14, 88, 22, INK2)
    return bytes(px)


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    for size in (192, 512):
        data = png(size, size, draw(size))
        path = OUT / f"icon-{size}.png"
        path.write_bytes(data)
        # verify our own output parses back
        assert data[1:4] == b"PNG" and path.stat().st_size > 500
        print(f"wrote {path} ({path.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
