"""Synthetic marker doodles for e2e and scorecard runs (Python stdlib only).

Writes SVG with wobbly thick strokes and handwritten-style notes, then renders PNG with rsvg-convert.
Run: python3 -I samples/make-doodles.py   (writes samples/doodle-*.png)
Real photos of real cards replace these for the demo; these exist to stress the pipeline.
"""
import math
import random
import subprocess
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent
W = H = 1000
STROKE = 13
FONT = "URW Gothic"


def wobble(points, amp=2.2, seed=0):
    rnd = random.Random(seed)
    return [(x + rnd.uniform(-amp, amp), y + rnd.uniform(-amp, amp)) for x, y in points]


def path(points, closed=False, seed=0, width=STROKE, fill="none"):
    pts = wobble(points, seed=seed)
    d = "M " + " L ".join(f"{x:.1f} {y:.1f}" for x, y in pts) + (" Z" if closed else "")
    return f'<path d="{d}" fill="{fill}" stroke="#111" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round"/>'


def ellipse_pts(cx, cy, rx, ry, rot=0.0, n=72, a0=0.0, a1=2 * math.pi):
    out = []
    for i in range(n + 1):
        a = a0 + (a1 - a0) * i / n
        x, y = rx * math.cos(a), ry * math.sin(a)
        c, s = math.cos(rot), math.sin(rot)
        out.append((cx + x * c - y * s, cy + x * s + y * c))
    return out


def circle(cx, cy, r, seed=0, fill="none", width=STROKE):
    return path(ellipse_pts(cx, cy, r, r), closed=True, seed=seed, fill=fill, width=width)


def oval(cx, cy, rx, ry, rot=0.0, seed=0, fill="none", width=STROKE):
    return path(ellipse_pts(cx, cy, rx, ry, rot), closed=True, seed=seed, fill=fill, width=width)


def text(x, y, s, size=54, rot=-3.0):
    return (
        f'<text x="{x}" y="{y}" font-family="{FONT}" font-weight="600" font-size="{size}" fill="#111" '
        f'transform="rotate({rot} {x} {y})">{s}</text>'
    )


def arrow(x0, y0, x1, y1, seed=0):
    a = math.atan2(y1 - y0, x1 - x0)
    head = 34
    l = (x1 - head * math.cos(a - 0.45), y1 - head * math.sin(a - 0.45))
    r = (x1 - head * math.cos(a + 0.45), y1 - head * math.sin(a + 0.45))
    return path([(x0, y0), (x1, y1)], seed=seed, width=10) + path([l, (x1, y1), r], seed=seed + 1, width=10)


def doc(*parts):
    body = "\n".join(parts)
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}"><rect width="100%" height="100%" fill="#fbfaf6"/>{body}</svg>'


# ---------- doodles ----------


def heart():
    pts = []
    for i in range(121):
        t = 2 * math.pi * i / 120
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((500 + x * 21, 470 - y * 21))
    return doc(
        path(pts, closed=True, seed=1),
        text(400, 470, "M + L", size=80, rot=-4),
        text(300, 900, "flip to light", size=60, rot=-2),
    )


def flower():
    parts = [circle(500, 430, 70, seed=2)]
    for k in range(5):
        a = -math.pi / 2 + k * 2 * math.pi / 5
        cx, cy = 500 + 165 * math.cos(a), 430 + 165 * math.sin(a)
        parts.append(oval(cx, cy, 95, 55, rot=a, seed=10 + k))
    parts += [
        path([(500, 600), (505, 700), (498, 800), (502, 860)], seed=3),
        oval(560, 760, 55, 22, rot=-0.5, seed=4),
        text(180, 960, "every petal glows yellow", size=56, rot=-2),
    ]
    return doc(*parts)


def star():
    pts = []
    for k in range(11):
        a = -math.pi / 2 + k * math.pi / 5
        r = 360 if k % 2 == 0 else 150
        pts.append((500 + r * math.cos(a), 480 + r * math.sin(a)))
    return doc(path(pts, closed=True, seed=5), text(190, 940, "one light in each point", size=56, rot=-2))


def ghost():
    pts = ellipse_pts(500, 400, 230, 230, a0=math.pi, a1=2 * math.pi, n=60)
    pts.append((730, 760))
    for k in range(6):  # wavy hem, right to left
        x0 = 730 - k * 460 / 6
        pts += [(x0 - 38, 720), (x0 - 76, 760)]
    pts.append((270, 400))
    return doc(
        path(pts, closed=True, seed=6),
        oval(420, 430, 32, 48, seed=7, fill="#111"),
        oval(580, 430, 32, 48, seed=8, fill="#111"),
        oval(500, 560, 40, 30, seed=9),
        text(340, 930, "green eyes", size=64, rot=-3),
    )


def rocket():
    body = [(420, 300), (420, 700), (580, 700), (580, 300)]
    nose = [(420, 300), (500, 140), (580, 300)]
    return doc(
        path(body, closed=False, seed=11),
        path(nose, seed=12),
        circle(500, 400, 45, seed=13),
        path([(420, 600), (340, 720), (420, 700)], seed=14),
        path([(580, 600), (660, 720), (580, 700)], seed=15),
        path([(440, 710), (470, 820), (500, 760), (530, 830), (560, 710)], seed=16),  # flame
        circle(500, 560, 22, seed=17),  # the button
        arrow(760, 520, 535, 556, seed=18),
        text(690, 500, "button", size=52, rot=-4),
        text(150, 940, "orange flame when I press the button", size=46, rot=-2),
    )


def smiley():
    return doc(
        circle(500, 470, 330, seed=19),
        oval(390, 370, 30, 45, seed=20, fill="#111"),
        oval(610, 370, 30, 45, seed=21, fill="#111"),
        path(ellipse_pts(500, 480, 200, 160, a0=0.35, a1=math.pi - 0.35, n=40), seed=22),
        arrow(880, 760, 660, 560, seed=23),
        text(720, 850, "button here", size=52, rot=-5),
        text(120, 110, "eyes glow red", size=58, rot=-3),
    )


def dog():
    return doc(
        circle(500, 460, 250, seed=24),
        oval(275, 420, 70, 150, rot=0.25, seed=25),  # floppy ears
        oval(725, 420, 70, 150, rot=-0.25, seed=26),
        circle(420, 420, 30, seed=27, fill="#111"),
        circle(580, 420, 30, seed=28, fill="#111"),
        oval(500, 530, 45, 32, seed=29, fill="#111"),
        path([(500, 562), (500, 600)], seed=30),
        path(ellipse_pts(500, 590, 70, 40, a0=0.2, a1=math.pi - 0.2, n=20), seed=31),
        text(170, 900, "tail wags, eyes red", size=60, rot=-2),
    )


DOODLES = {"heart": heart, "flower": flower, "star": star, "ghost": ghost, "rocket": rocket, "smiley": smiley, "dog": dog}

if __name__ == "__main__":
    names = sys.argv[1:] or list(DOODLES)
    for name in names:
        svg = OUT / f"doodle-{name}.svg"
        png = OUT / f"doodle-{name}.png"
        svg.write_text(DOODLES[name]())
        subprocess.run(["rsvg-convert", "-w", str(W), "-h", str(H), "-o", str(png), str(svg)], check=True)
        svg.unlink()
        print(png.name)
