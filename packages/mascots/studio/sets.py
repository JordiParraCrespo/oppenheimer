"""What each mood puts around a character: a laptop, a page, confetti. `motion.py` moves it."""

import math

import numpy as np
from mathutils import Vector

from characters import CHARACTERS, WHITE, flask
from plush import TAU, K, fib, front_y, oklch
from shapes import ball, box, rigged, strands_of, text, torus

BLUE = oklch(0.55, 0.17, 258)
# Each puff of smoke over Curie's flask: across, up, and how big.
PUFFS = ((0.27, 1.0, 0.07), (0.40, 1.10, 0.09), (0.54, 1.24, 0.115))


def laptop(p):
    lid = p.mat("lid", oklch(0.36, 0.012, 280), 0.35)
    wh = p.mat("wh", WHITE, 0.5, emit=0.3)
    scr = p.mat("scr", oklch(0.9, 0.05, 240), 0.5, emit=2.2)
    box(p, (0, -1.02, 0.34), (1.06, 0.62, 0.045), lid, b=0.02)
    box(p, (0, -1.40, 0.62), (1.06, 0.045, 0.60), lid, 0.18, b=0.02)
    box(p, (0, -1.365, 0.63), (0.98, 0.02, 0.52), scr, 0.18, b=0.005)
    box(p, (0, -1.421, 0.585), (0.26, 0.012, 0.03), wh, 0.18)
    box(p, (0, -1.431, 0.638), (0.145, 0.012, 0.10), wh, 0.18)


def page(p):
    z = 0.70
    box(p, (0, -1.02, z), (0.62, 0.02, 0.78), p.mat("pg", WHITE, 0.8), -0.08, b=0.008)
    g = p.mat("ln", oklch(0.70, 0.02, 280), 0.8)
    for i, w in enumerate((0.40, 0.44, 0.36)):
        box(p, (-0.02 * i, -1.045, z - 0.02 - 0.10 * i), (w, 0.008, 0.022), g, -0.08, b=0.003)
    G = p.mat("gr", oklch(0.62, 0.17, 150), 0.4)
    box(p, (-0.045, -1.065, z + 0.20), (0.10, 0.02, 0.04), G, -0.08, ry=0.8, b=0.008)
    box(p, (0.055, -1.065, z + 0.235), (0.20, 0.02, 0.04), G, -0.08, ry=-0.9, b=0.008)


def working(p, who):
    laptop(p)
    p.frame_cam((0, 0, 1.2), 6.3)


def needs(p, who):
    text(
        p, "!", (0.84 if who == "curie" else 0.98, -0.2, 2.14), 0.56, p.mat("qm", BLUE, 0.4), ry=0.2
    )
    p.frame_cam((0, 0, 1.33), 6.5)


def stuck(p, who):
    if who != "curie":
        q = p.mat("qm", BLUE, 0.4)
        text(p, "?", (0.62, -0.2, 2.28), 0.46, q, ry=0.2)
        text(p, "?", (0.92, -0.2, 2.02), 0.28, q, ry=0.35)
        p.frame_cam((0, 0, 1.36), 6.6)
        return
    flask(p, oklch(0.45, 0.03, 280), (0, -1.02, 0.62), False)
    smoke = p.mat("smk", oklch(0.84, 0.01, 280), 1, emit=0.12)
    R = np.random.default_rng(2)
    for dx, dz, r0 in PUFFS:
        pt = fib(1500)
        X = (
            pt[:, None]
            * np.linspace(0.2, 1, K)[None, :, None]
            * r0
            * (1 + 0.18 * R.normal(0, 1, (1500, 1, 1)))
        ) + R.normal(0, 0.10 * r0, (1500, K, 3))
        strands_of(p, "smoke", X + np.array([dx, -1.02, dz]), 0.005, smoke)


def asleep(p, who):
    z = p.mat("z", oklch(0.55, 0.12, 275), 0.5)
    p.frame_cam((0.05, 0, 1.33), 6.5)
    for x, h, s in ((0.78, 1.98, 0.32), (1.0, 2.24, 0.24)):
        text(p, "z", (x + (0 if who == "curie" else 0.12), -0.3, h), s, z, ry=0.2)


def waking(p, who):
    asleep(p, who)
    p.frame_cam((0, 0, 1.33), 6.6)


def done(p, who):
    page(p)


def milestone(p, who):
    """Confetti and a star on the chest."""
    p.frame_cam((0, 0, 1.55), 8.2)
    R = np.random.default_rng(12)
    cs = [
        p.mat("cf", oklch(*c), 0.5)
        for c in (
            (0.65, 0.19, 25),
            (0.82, 0.15, 90),
            (0.60, 0.17, 258),
            (0.72, 0.15, 150),
            (0.70, 0.16, 340),
        )
    ]
    for i in range(46):
        x, z = R.uniform(-1.65, 1.65), R.uniform(0.7, 3.0)
        if abs(x) < 0.95 and z < 2.55:
            continue
        box(
            p,
            (x, R.uniform(-0.6, 0.5), z),
            (0.075, 0.012, 0.045),
            cs[i % 5],
            R.uniform(0, 3),
            R.uniform(0, 3),
            0.003,
            R.uniform(0, 3),
        )
    gd = p.mat("gold", oklch(0.80, 0.15, 85), 0.25, coat=0.6)
    y = front_y(0, 0.62) - 0.13
    v = [
        (
            math.sin(TAU * i / 10) * (0.17 if i % 2 == 0 else 0.075),
            0,
            math.cos(TAU * i / 10) * (0.17 if i % 2 == 0 else 0.075),
        )
        for i in range(10)
    ]
    o = rigged(
        p,
        "star",
        v,
        [tuple(range(10))],
        gd,
        (0, y - (0 if who == "curie" else 0.06), 0.72 if who == "curie" else 0.44),
    )
    k = o.modifiers.new("t", "SOLIDIFY")
    k.thickness = 0.05
    o.modifiers.new("b", "BEVEL").width = 0.012


def notes(p, who):
    box(
        p,
        (-0.08, -1.0, 0.72),
        (0.60, 0.05, 0.70),
        p.mat("nb", oklch(0.55, 0.15, 25), 0.6),
        -0.25,
        b=0.02,
    )
    box(p, (-0.08, -1.0, 0.745), (0.54, 0.075, 0.64), p.mat("np", WHITE, 0.8), -0.25, b=0.01)
    box(
        p,
        (0.34, -1.06, 0.98),
        (0.035, 0.035, 0.42),
        p.mat("pc", oklch(0.80, 0.15, 85), 0.5),
        -0.3,
        ry=0.45,
    )


def music(p, who):
    k = p.mat("hp", oklch(0.35, 0.03, 280), 0.35)
    v, f = torus(0.80, 0.035, n=64)
    v = [(a, b, c * (1.12 if who == "curie" else 1.36)) for a, b, c in v]
    o = p.mesh("headband", v, f, k)
    p.rig.append((o, Vector((0, 0.0, 1.30))))
    for s in (-1, 1):
        rigged(
            p,
            "cup",
            p.uv(28, 16)[0] * np.array([0.10, 0.17, 0.20]),
            p.uv(28, 16)[1],
            k,
            (s * 0.84, -0.04, 1.36),
        )
    n = p.mat("nt", oklch(0.55, 0.17, 258), 0.4)
    for x, z, s in ((-1.12, 2.0, 0.36), (1.12, 2.2, 0.30)):
        ball(p, (x, -0.3, z), (0.09 * s * 2.4, 0.03, 0.07 * s * 2.4), n)
        box(p, (x + 0.07 * s * 2.4, -0.3, z + 0.36 * s), (0.035, 0.03, 0.72 * s), n, b=0.006)
        box(
            p,
            (x + 0.07 * s * 2.4 + 0.08 * s * 2, -0.3, z + 0.66 * s),
            (0.2 * s * 2, 0.03, 0.10 * s),
            n,
            ry=0.45,
            b=0.006,
        )
    p.frame_cam((0, 0, 1.36), 6.8)


SETS = dict(
    working=working,
    needs=needs,
    stuck=stuck,
    asleep=asleep,
    waking=waking,
    done=done,
    milestone=milestone,
    notes=notes,
    music=music,
)

TALL = ("needs", "asleep", "waking", "milestone", "music")


def set_up(p, who, mood):
    """Puts the things of `mood` around `who`, and the camera where they fit."""
    SETS[mood](p, who)
    if CHARACTERS[who].roomy and mood in TALL:
        if mood == "milestone":
            p.frame_cam((0, 0, 1.55), 8.3)
        else:
            p.frame_cam((0, 0, 1.38), 6.9)
