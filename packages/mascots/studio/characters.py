"""The eight characters: the colour each is, what it wears, and what it holds while it idles."""

import math
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
from mathutils import Matrix, Vector

import plush
from plush import EYE, TAU, K, Plush, ell, front_y, oklch, rng
from shapes import cyl, glow, rigged, strands_of, torus

WHITE = oklch(0.97, 0.008, 90)
GREEN = oklch(0.85, 0.21, 150)
IN_HANDS = (0, -1.02, 0.70)
# Each of Bohr's two orbits: how far it tilts, and where its electron starts.
ORBITS = ((0.20, 1.35), (-0.24, 0.35))


def orbit_turn(tilt):
    return np.array(Matrix.Rotation(tilt, 3, "Y") @ Matrix.Rotation(0.20, 3, "X"))


def on_orbit(tilt, angle):
    return np.array([math.cos(angle), 0.92 * math.sin(angle), 0]) @ orbit_turn(tilt).T


def glasses(p):
    R, r, dy = 0.135, 0.022, -0.09
    m = p.mat("br", oklch(0.62, 0.10, 75), 0.3)
    for x, ez in EYE:
        v, f = torus(R, r)
        rigged(p, "g", v, f, m, (x, front_y(x, ez) + dy, ez))
    v, f = torus(0.115, r * 0.9, n=24)
    o = p.mesh("br", [(a * 0.95, b, c * 0.35) for a, b, c in v], f, m)
    p.rig.append((o, Vector((0, front_y(0, 1.36) + dy - 0.01, 1.38))))


def tie(p, col):
    m = p.mat("tie", col, 0.8, sheen=0.3, bump=0.3)
    y = front_y(0, 0.92) - 0.12
    v = [
        (-0.06, 0, 0),
        (0.06, 0, 0),
        (0.04, -0.03, -0.09),
        (-0.04, -0.03, -0.09),
        (-0.10, -0.05, -0.40),
        (0.10, -0.05, -0.40),
        (0, -0.05, -0.50),
    ]
    o = rigged(p, "tie", v, [(0, 1, 2, 3), (3, 2, 5, 4), (4, 5, 6)], m, (0, y, 1.0))
    o.modifiers.new("t", "SOLIDIFY").thickness = 0.04
    for s in (-1, 1):
        w = [(0, 0, 0.0), (s * 0.22, 0.02, 0.09), (s * 0.24, 0.02, -0.05)]
        q = rigged(p, "col", w, [(0, 1, 2)], p.mat("w", oklch(0.97, 0, 0), 0.8), (0, y + 0.02, 1.0))
        q.modifiers.new("t", "SOLIDIFY").thickness = 0.03


def flask(p, col, at, lit=True):
    """A flask of glowing liquid, or of one that has gone out."""
    g = p.mat("liq", col, 0.25, emit=2.0 if lit else 0)
    w = p.mat("neck", oklch(0.95, 0.01, 200), 0.08)
    d, f = p.uv(28, 16)
    rigged(p, "fl", d * np.array([0.16, 0.16, 0.15]), f, g, at)
    v, ff = cyl(0.055, 0.05, 0.20)
    rigged(p, "nk", v, ff, w, (at[0], at[1], at[2] + 0.12))
    v, ff = torus(0.055, 0.014, n=24)
    rigged(p, "rim", [(a, c, b) for a, b, c in v], ff, w, (at[0], at[1], at[2] + 0.32))
    glow(p, "fl", (at[0], at[1] - 0.25, at[2] + 0.2), col, 7 if lit else 0, 0.2)


def moustache(p):
    at = np.array([0, front_y(0, 1.19), 1.2])
    s0 = np.array([0, -0.03, 0.005])
    for s in (-1, 1):
        n = 900
        P0 = np.stack(
            [s * rng.uniform(0.0, 0.12, n), rng.normal(0, 0.015, n), rng.normal(0, 0.018, n)], 1
        )
        D = np.stack(
            [
                s * rng.uniform(0.06, 0.13, n),
                -0.03 + rng.normal(0, 0.015, n),
                -0.05 + rng.normal(0, 0.02, n),
            ],
            1,
        )
        X = (P0[:, None] + D[:, None] * np.linspace(0, 1, K)[None, :, None]) + s0
        p.rig.append(
            (strands_of(p, "t", X, 0.005, p.mat("ta", oklch(0.93, 0.01, 85), 0.9)), Vector(at))
        )


def scarf(p, col, c2):
    m = p.mat("sc", col, 0.95, sheen=0.6, bump=0.9)
    w = p.mat("sc2", c2, 0.95, sheen=0.6, bump=0.9)
    for k, (dz, R) in enumerate(((0, 1.0), (0.10, 0.955))):
        v = []
        f = []
        n = 72
        mm = 14
        for i in range(n):
            for j in range(mm):
                a = TAU * i / n
                b = TAU * j / mm
                r = 1 + 0.085 * math.cos(b) * (1 + 0.10 * math.cos(a * 36))
                v.append(
                    (
                        0.90 * R * r * math.cos(a),
                        0.80 * R * r * math.sin(a),
                        0.115 * math.sin(b) + 0.03 * math.sin(a * 2 + k),
                    )
                )
                f.append(
                    (
                        i * mm + j,
                        ((i + 1) % n) * mm + j,
                        ((i + 1) % n) * mm + (j + 1) % mm,
                        i * mm + (j + 1) % mm,
                    )
                )
        rigged(p, "scarf", v, f, m, (0, 0, 0.93 + dz))
    y = front_y(0.3, 0.8) - 0.20
    for i in range(6):
        o = rigged(
            p,
            "tl",
            [(-0.12, 0, 0), (0.12, 0, 0), (0.125, -0.01, -0.085), (-0.125, -0.01, -0.085)],
            [(0, 1, 2, 3)],
            m if i % 2 == 0 else w,
            (0.30 + 0.012 * i, y - 0.012 * i, 0.88 - 0.085 * i),
        )
        o.modifiers.new("t", "SOLIDIFY").thickness = 0.055
        b = o.modifiers.new("b", "BEVEL")
        b.width = 0.018
        b.segments = 2


def butterfly(p):
    """Two wings, each a big and a small oval, and their mirror."""
    A = p.mat("wa", oklch(0.62, 0.17, 258), 0.4, sheen=0.3)
    B = p.mat("wb", oklch(0.90, 0.06, 240), 0.4)
    dark = p.mat("bd", oklch(0.30, 0.03, 280), 0.6)
    at = (0.0, -0.40, 2.02)
    d, f = p.uv(28, 16)
    for s in (-1, 1):
        for cx, cz, rx, rz, t in (
            (0.23, 0.13, 0.21, 0.17, 0.45),
            (0.18, -0.11, 0.145, 0.115, -0.45),
        ):
            for q, mm, y in ((1, A, 0), (0.55, B, -0.03)):
                v = d * np.array([rx * q, 0.028, rz * q])
                c, sn = math.cos(t * s), math.sin(t * s)
                v = np.stack(
                    [
                        v[:, 0] * c + v[:, 2] * sn,
                        v[:, 1] + y - 0.12 * np.abs(v[:, 0] + s * cx),
                        -v[:, 0] * sn + v[:, 2] * c,
                    ],
                    1,
                ) + np.array([s * cx, 0, cz])
                rigged(p, "wg", v, f, mm, at)
        v, ff = cyl(0.010, 0.006, 0.17, 10)
        v = np.array(v) @ np.array(Matrix.Rotation(-s * 0.5, 3, "Y"))
        rigged(p, "an", v + np.array([s * 0.02, -0.03, 0.17]), ff, dark, at)
    rigged(p, "bd", d * np.array([0.035, 0.04, 0.17]), f, dark, at)


def orbits(p):
    g = p.mat("orb", oklch(0.93, 0.10, 95), 0.4, emit=2.2)
    el = p.mat("el", oklch(0.62, 0.20, 25), 0.25, emit=0.5, coat=0.5)
    d, f = p.uv(24, 14)
    at = (0, 0, 1.86)
    for tilt, start in ORBITS:
        turn = orbit_turn(tilt)
        v, ff = torus(1.0, 0.017, n=96, m=8)
        v = np.array(v)[:, [0, 2, 1]] * [1, 0.92, 1]
        rigged(p, "orb", v @ turn.T, ff, g, at)
        rigged(p, "electron", d * 0.075 + on_orbit(tilt, -start), f, el, at)


def drums(p):
    for x, r_, h in ((-0.20, 0.215, 0.36), (0.235, 0.175, 0.33)):
        z = 0.36
        v, f = cyl(r_ * 0.80, r_, h)
        rigged(p, "dr", v, f, p.mat("wood", oklch(0.50, 0.11, 45), 0.35, coat=0.4), (x, -1.0, z))
        v, f = cyl(r_ * 1.04, r_ * 1.04, 0.05)
        rigged(p, "rm", v, f, p.mat("rmm", oklch(0.82, 0.12, 85), 0.25), (x, -1.0, z + h - 0.04))
        v, f = cyl(r_ * 0.96, r_ * 0.96, 0.02)
        rigged(p, "sk", v, f, p.mat("skin2", oklch(0.95, 0.02, 85), 0.7), (x, -1.0, z + h + 0.005))


def magnet(p):
    r = p.mat("mg", oklch(0.56, 0.21, 25), 0.3, coat=0.5)
    w = p.mat("mw", oklch(0.93, 0.005, 250), 0.25)
    v = []
    f = []
    n = 40
    R, h, t = 0.19, 0.055, 0.07
    for i in range(n + 1):
        a = math.pi + math.pi * i / n
        for dr, y in ((-t, -h), (t, -h), (t, h), (-t, h)):
            v.append(((R + dr) * math.cos(a), y, (R + dr) * math.sin(a)))
        if i:
            f += [
                ((i - 1) * 4 + j, i * 4 + j, i * 4 + (j + 1) % 4, (i - 1) * 4 + (j + 1) % 4)
                for j in range(4)
            ]
    f += [(0, 1, 2, 3), (n * 4 + 3, n * 4 + 2, n * 4 + 1, n * 4)]
    at = (0, -1.03, 0.66)
    rigged(p, "mag", v, f, r, at)
    for s in (-1, 1):
        for z0, z1, mm in ((0, 0.10, r), (0.10, 0.22, w)):
            rigged(
                p,
                "leg",
                [
                    (s * R + a * t, b * h, z)
                    for z in (z0, z1)
                    for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))
                ],
                [
                    (0, 1, 5, 4),
                    (1, 2, 6, 5),
                    (2, 3, 7, 6),
                    (3, 0, 4, 7),
                    (3, 2, 1, 0),
                    (4, 5, 6, 7),
                ],
                mm,
                at,
            )
    g = p.mat("spk", oklch(0.90, 0.14, 95), 0.3, emit=2.2)
    d, q = p.uv(16, 10)
    for x, z, s in ((-0.10, 1.03, 0.028), (0.02, 1.10, 0.036), (0.12, 1.01, 0.024)):
        p.mesh("sp", d * s + np.array([x, -1.05, z]), q, g)


def wild_hair():
    """Adds a white mane to the parts that grow fur."""
    plush.PARTS["mane"] = (lambda d: ell(d, (0, 0.14, 1.74), (0.60, 0.42, 0.20)), 6500, 0.34)


def white_mane(part, roots, colour):
    return WHITE * (colour / colour.mean(0)) ** 0.5 if part == "mane" else colour * 0.86


def dress_albert(p):
    moustache(p)
    tie(p, oklch(0.45, 0.12, 260))


@dataclass(frozen=True)
class Character:
    colour: str
    dress: Callable[[Plush], None] = lambda p: None
    # What it holds only while it idles: other moods put something else in its hands.
    holds: Callable[[Plush], None] = lambda p: None
    hat: str = "none"
    # How far the camera stands back while it idles.
    distance: float = 6.2
    # The camera backs off in the moods that lift an arm or put something over its head.
    roomy: bool = True
    # Its face, cut from the still: left, top and side, as parts of the picture.
    face: tuple[float, float, float] = (0.23, 0.22, 0.53)


CHARACTERS = {
    "curie": Character(
        "lilac",
        glasses,
        lambda p: flask(p, GREEN, IN_HANDS),
        distance=6.0,
        roomy=False,
        face=(0.20, 0.20, 0.55),
    ),
    "albert": Character("snow", dress_albert, distance=6.0, roomy=False, face=(0.23, 0.16, 0.55)),
    "oppie": Character(
        "tangerine", lambda p: tie(p, oklch(0.50, 0.17, 25)), hat="fedora", face=(0.18, 0.15, 0.62)
    ),
    "meitner": Character("mint", lambda p: scarf(p, oklch(0.58, 0.19, 25), oklch(0.95, 0.01, 90))),
    "bohr": Character("sky", orbits, distance=6.4, face=(0.18, 0.20, 0.59)),
    "noether": Character("lemon", butterfly, face=(0.20, 0.12, 0.61)),
    "feynman": Character("coral", holds=drums),
    "wu": Character("moss", holds=magnet),
}


def make(who, density, res, samples, threads):
    """`who`, dressed, with nothing in its hands."""
    c = CHARACTERS[who]
    plush.HATTED[0] = c.hat != "none"
    if who == "albert":
        wild_hair()
    p = Plush(
        c.colour,
        c.hat,
        density,
        res,
        samples,
        threads,
        tint=white_mane if who == "albert" else None,
    )
    p.frame_cam((0, 0, 1.27), c.distance)
    c.dress(p)
    return p
