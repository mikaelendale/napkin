"""The 10 scorecard doodles from docs/PLAN.md, plus the back of each card as data (<n>-<name>.expected.json).

Synthetic for now: drawn with the helpers in samples/make-doodles.py, so every feature's TRUE box comes from the same
coordinates that drew it. That is what lets the Placement check run automatically. Six doodles reuse make-doodles.py
drawings as they are (flower, rocket, ghost, star, smiley, dog). Cat, robot, heart and pumpkin are new drawings: the
hero cat/robot/heart were used to tune the prompts, so reusing them here would inflate the score.

Run: python3 -I samples/scorecard/make-scorecard.py   (writes samples/scorecard/<n>-<name>.png and .expected.json)
Real photos replace these: see samples/scorecard/README.md.
"""
import hashlib
import importlib.util
import json
import math
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("make_doodles", HERE.parent / "make-doodles.py")
md = importlib.util.module_from_spec(spec)
spec.loader.exec_module(md)

PAD = 20  # stroke (13) + wobble (2.2) + a little slack, in 0-1000 units (the images are 1000 x 1000 px)


def bbox(points, pad=PAD):
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    clamp = lambda v: max(0, min(1000, round(v)))
    return [clamp(min(ys) - pad), clamp(min(xs) - pad), clamp(max(ys) + pad), clamp(max(xs) + pad)]


def circle_box(cx, cy, r, pad=PAD):
    return bbox(md.ellipse_pts(cx, cy, r, r), pad)


def oval_box(cx, cy, rx, ry, rot=0.0, pad=PAD):
    return bbox(md.ellipse_pts(cx, cy, rx, ry, rot), pad)


def feature(fid, label, box, count, color, trigger, keywords):
    """One place lights must go. count = [min, max] lights inside box. keywords match landmark labels on real photos."""
    return {"id": fid, "label": label, "box": box, "count": count, "color": color, "trigger": trigger, "keywords": keywords}


# ---------- new drawings (cat, robot, heart, pumpkin) ----------


def cat():
    eye_l, eye_r, r_eye = (395, 450), (605, 450), 45
    nose = [(463, 560), (537, 560), (500, 605)]
    svg = md.doc(
        md.circle(500, 500, 300, seed=101),
        md.path([(292, 330), (252, 95), (432, 220)], seed=102),
        md.path([(708, 330), (748, 95), (568, 220)], seed=103),
        md.circle(*eye_l, r_eye, seed=104),
        md.circle(*eye_r, r_eye, seed=105),
        md.path(nose, closed=True, seed=106, fill="#111"),
        md.path(md.ellipse_pts(462, 625, 38, 30, a0=0.1, a1=math.pi - 0.1, n=16), seed=107),
        md.path(md.ellipse_pts(538, 625, 38, 30, a0=0.1, a1=math.pi - 0.1, n=16), seed=108),
        md.path([(250, 560), (390, 575)], seed=109, width=9),
        md.path([(255, 610), (390, 600)], seed=110, width=9),
        md.path([(750, 560), (610, 575)], seed=111, width=9),
        md.path([(745, 610), (610, 600)], seed=112, width=9),
        md.text(150, 930, "eyes glow pink, press nose", size=58, rot=-2),
    )
    exp = {
        "card": "eyes glow pink, press nose",
        "back": "2 red lights, one in each eye (pink swapped to red, with a note). They light while you press the nose.",
        "features": [
            feature("left_eye", "left eye", circle_box(*eye_l, r_eye), [1, 1], "red", "press", ["eye"]),
            feature("right_eye", "right eye", circle_box(*eye_r, r_eye), [1, 1], "red", "press", ["eye"]),
        ],
        "total": [2, 2],
        "controls": [{"trigger": "press", "label": "nose", "box": bbox(nose, 25), "keywords": ["nose"]}],
        "noLightIn": [],
        "unsupported": [],
        "notesMention": [{"label": "the pink-to-red swap", "pattern": "pink"}],
    }
    return svg, exp


def robot():
    head = [(300, 340), (700, 340), (700, 760), (300, 760)]
    eye_l = [(370, 430), (460, 430), (460, 515), (370, 515)]
    eye_r = [(540, 430), (630, 430), (630, 515), (540, 515)]
    mouth = [(400, 620), (600, 620), (600, 680), (400, 680)]
    svg = md.doc(
        md.path(head, closed=True, seed=121),
        md.path(eye_l, closed=True, seed=122),
        md.path(eye_r, closed=True, seed=123),
        md.path(mouth, closed=True, seed=124),
        md.path([(450, 620), (450, 680)], seed=125, width=9),
        md.path([(500, 620), (500, 680)], seed=126, width=9),
        md.path([(550, 620), (550, 680)], seed=127, width=9),
        md.path([(500, 340), (500, 215)], seed=128),
        md.circle(500, 185, 30, seed=129),
        md.path([(230, 470), (300, 470)], seed=130),  # ears
        md.path([(700, 470), (770, 470)], seed=131),
        md.text(80, 95, "antenna lights when pressed", size=50, rot=-2),
        md.text(290, 900, "eyes always on", size=60, rot=-2),
    )
    exp = {
        "card": "eyes always on, antenna lights when pressed",
        "back": "2 lights in the eyes, always on. 1 light in the antenna that lights while you press a button. Colours not specified.",
        "features": [
            feature("left_eye", "left eye", bbox(eye_l), [1, 1], "any", "always", ["eye"]),
            feature("right_eye", "right eye", bbox(eye_r), [1, 1], "any", "always", ["eye"]),
            feature("antenna", "antenna", bbox([(470, 155), (530, 215), (500, 335)]), [1, 1], "any", "press", ["antenna"]),
        ],
        "total": [3, 3],
        "controls": [{"trigger": "press", "label": "anywhere (the card doesn't say)", "box": None, "keywords": []}],
        "noLightIn": [],
        "unsupported": [],
        "notesMention": [],
    }
    return svg, exp


def heart_initials_box(svg_text):
    """Ink box of the initials, measured by rendering the text alone (ImageMagick trim)."""
    tmp_svg = HERE / "_initials.svg"
    tmp_png = HERE / "_initials.png"
    tmp_svg.write_text(md.doc(svg_text))
    subprocess.run(["rsvg-convert", "-w", "1000", "-h", "1000", "-o", str(tmp_png), str(tmp_svg)], check=True)
    out = subprocess.run(["magick", str(tmp_png), "-fuzz", "10%", "-format", "%@", "info:"], check=True, capture_output=True, text=True).stdout
    tmp_svg.unlink()
    tmp_png.unlink()
    wh, x, y = out.strip().split("+")
    w, h = (int(v) for v in wh.split("x"))
    x, y = int(x), int(y)
    return [y - 10, x - 10, y + h + 10, x + w + 10]


def heart():
    pts = []
    for i in range(121):
        t = 2 * math.pi * i / 120
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((500 + x * 19, 500 - y * 19))
    initials = md.text(395, 540, "J + A", size=76, rot=3)
    svg = md.doc(md.path(pts, closed=True, seed=141), initials, md.text(320, 920, "flip to light", size=62, rot=-3))
    exp = {
        "card": "J + A, flip to light",
        "back": "Lights inside the heart, lit by flipping a slide switch. The initials are not lit. Count and colour not specified.",
        "features": [feature("heart", "heart", bbox(pts), [1, 6], "any", "toggle", ["heart", "lobe", "left", "right", "top", "side", "tip", "point", "edge"])],
        "total": [1, 6],
        "controls": [{"trigger": "toggle", "label": "anywhere (the card doesn't say)", "box": None, "keywords": []}],
        "noLightIn": [{"label": "initials", "box": heart_initials_box(initials)}],
        "unsupported": [],
        "notesMention": [],
    }
    return svg, exp


def pumpkin():
    body = (500, 560, 330, 255)
    eye_l = [(370, 470), (440, 470), (405, 405)]
    eye_r = [(560, 470), (630, 470), (595, 405)]
    nose = [(475, 555), (525, 555), (500, 510)]
    mouth = [(360, 630), (410, 680), (450, 640), (500, 690), (550, 640), (590, 680), (640, 630)]
    svg = md.doc(
        md.oval(*body, seed=161),
        md.path(md.ellipse_pts(500, 560, 150, 250, a0=-math.pi / 2, a1=math.pi / 2, n=30), seed=162, width=8),
        md.path(md.ellipse_pts(500, 560, 150, 250, a0=math.pi / 2, a1=3 * math.pi / 2, n=30), seed=163, width=8),
        md.path([(480, 305), (470, 230), (530, 225), (520, 305)], seed=164),
        md.path(eye_l, closed=True, seed=165),
        md.path(eye_r, closed=True, seed=166),
        md.path(nose, closed=True, seed=167),
        md.path(mouth, seed=168),
        md.text(270, 930, "8 lights, blink", size=66, rot=-3),
    )
    exp = {
        "card": "8 lights, blink",
        "back": "6 lights inside the pumpkin (8 is over the limit: capped at 6, with a note). Always on. Blinking refused as unsupported.",
        "features": [feature("pumpkin", "pumpkin", oval_box(*body), [6, 6], "any", "always", ["eye", "nose", "mouth", "tooth", "teeth", "cheek", "pumpkin", "stem", "left", "right", "top", "bottom", "side", "light"])],
        "total": [6, 6],
        "controls": [],
        "noLightIn": [],
        "unsupported": [{"label": "blink", "pattern": "blink"}],
        "notesMention": [{"label": "the cap from 8 to 6 lights", "pattern": "\\b(8|eight|6|six)\\b"}],
    }
    return svg, exp


# ---------- reused drawings: the same coordinates as samples/make-doodles.py ----------


def flower():
    feats = []
    for k in range(5):
        a = -math.pi / 2 + k * 2 * math.pi / 5
        cx, cy = 500 + 165 * math.cos(a), 430 + 165 * math.sin(a)
        feats.append(feature(f"petal_{k + 1}", f"petal {k + 1}", oval_box(cx, cy, 95, 55, a), [1, 1], "yellow", "always", ["petal"]))
    exp = {
        "card": "every petal glows yellow",
        "back": "5 yellow lights, one in each petal. Always on (no trigger written).",
        "features": feats,
        "total": [5, 5],
        "controls": [],
        "noLightIn": [],
        "unsupported": [],
        "notesMention": [],
    }
    return md.flower(), exp


def rocket():
    flame = [(440, 710), (470, 820), (500, 760), (530, 830), (560, 710)]
    exp = {
        "card": "orange flame when I press the button (arrow to the button)",
        "back": "An orange light in the flame (1 or 2), lit while you press the button the arrow points to.",
        "features": [feature("flame", "flame", bbox(flame), [1, 2], "orange", "press", ["flame", "fire", "exhaust", "thrust"])],
        "total": [1, 2],
        "controls": [{"trigger": "press", "label": "the button the arrow points to", "box": bbox(md.ellipse_pts(500, 560, 22, 22) + [(535, 556)], 25), "keywords": ["button"]}],
        "noLightIn": [],
        "unsupported": [],
        "notesMention": [],
    }
    return md.rocket(), exp


def ghost():
    exp = {
        "card": "green eyes",
        "back": "2 green lights, one in each eye. Always on (no trigger written).",
        "features": [
            feature("left_eye", "left eye", oval_box(420, 430, 32, 48), [1, 1], "green", "always", ["eye"]),
            feature("right_eye", "right eye", oval_box(580, 430, 32, 48), [1, 1], "green", "always", ["eye"]),
        ],
        "total": [2, 2],
        "controls": [],
        "noLightIn": [],
        "unsupported": [],
        "notesMention": [],
    }
    return md.ghost(), exp


def star():
    outer = lambda k: (500 + 360 * math.cos(-math.pi / 2 + k * math.pi / 5), 480 + 360 * math.sin(-math.pi / 2 + k * math.pi / 5))
    inner = lambda k: (500 + 150 * math.cos(-math.pi / 2 + k * math.pi / 5), 480 + 150 * math.sin(-math.pi / 2 + k * math.pi / 5))
    feats = [
        feature(f"point_{i + 1}", f"point {i + 1}", bbox([outer(2 * i), inner(2 * i - 1), inner(2 * i + 1)]), [1, 1], "any", "always", ["point", "tip", "arm"])
        for i in range(5)
    ]
    exp = {
        "card": "one light in each point",
        "back": "5 lights, one in each point of the star. Always on (no trigger written). Colour not specified.",
        "features": feats,
        "total": [5, 5],
        "controls": [],
        "noLightIn": [],
        "unsupported": [],
        "notesMention": [],
    }
    return md.star(), exp


def smiley():
    exp = {
        "card": "eyes glow red; arrow to the cheek: button here",
        "back": "2 red lights in the eyes, lit while you press a button on the cheek where the arrow points.",
        "features": [
            feature("left_eye", "left eye", oval_box(390, 370, 30, 45), [1, 1], "red", "press", ["eye"]),
            feature("right_eye", "right eye", oval_box(610, 370, 30, 45), [1, 1], "red", "press", ["eye"]),
        ],
        "total": [2, 2],
        "controls": [{"trigger": "press", "label": "the cheek the arrow points to", "box": [480, 580, 640, 740], "keywords": ["cheek", "button", "arrow"]}],
        "noLightIn": [],
        "unsupported": [],
        "notesMention": [],
    }
    return md.smiley(), exp


def dog():
    exp = {
        "card": "tail wags, eyes red",
        "back": "2 red lights in the eyes, always on. The wagging tail is refused as unsupported.",
        "features": [
            feature("left_eye", "left eye", circle_box(420, 420, 30), [1, 1], "red", "always", ["eye"]),
            feature("right_eye", "right eye", circle_box(580, 420, 30), [1, 1], "red", "always", ["eye"]),
        ],
        "total": [2, 2],
        "controls": [],
        "noLightIn": [],
        "unsupported": [{"label": "tail wags", "pattern": "wag"}],
        "notesMention": [],
    }
    return md.dog(), exp


# Order and names follow the plan's Scorecard table.
CARDS = [
    (1, "cat", cat, "Landmarks, press trigger, the pink-to-red swap"),
    (2, "robot", robot, "Two groups"),
    (3, "heart", heart, "Toggle trigger"),
    (4, "flower", flower, "Count (5 lights), always on"),
    (5, "rocket", rocket, "Fire colour, control placed by an arrow"),
    (6, "ghost", ghost, "Defaults: no trigger written means always on"),
    (7, "star", star, "Spatial counting"),
    (8, "smiley", smiley, "Arrows as pointers"),
    (9, "dog", dog, "The wag goes to unsupported, the eyes still work"),
    (10, "pumpkin", pumpkin, "Over the limit and unsupported: capped at 6 with a note, blink refused"),
]

if __name__ == "__main__":
    for n, name, make, tests in CARDS:
        svg_text, exp = make()
        stem = f"{n:02d}-{name}"
        svg, png = HERE / f"{stem}.svg", HERE / f"{stem}.png"
        svg.write_text(svg_text)
        subprocess.run(["rsvg-convert", "-w", "1000", "-h", "1000", "-o", str(png), str(svg)], check=True)
        svg.unlink()
        expected = {
            "n": n,
            "name": name,
            "tests": tests,
            **exp,
            "synthetic": {"image": png.name, "sha256": hashlib.sha256(png.read_bytes()).hexdigest()},
            # For a real photo the boxes above don't apply. Look at the overlay on /scorecard and set this to true or false.
            "placementByEye": None,
        }
        (HERE / f"{stem}.expected.json").write_text(json.dumps(expected, indent=2) + "\n")
        print(png.name)
