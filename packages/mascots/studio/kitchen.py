"""Cooking, the mood where each character makes its own dish. Curie and Albert have one so far."""

import math

import numpy as np
from mathutils import Matrix, Vector

from motion import FPS, blinks, spring, value
from plush import REST, TAU, front_y, oklch
from shapes import ball, box, cyl, glow, rigged, text, torus

COOKS = ("curie", "albert")
COOKING_LENGTH = 96


def lump(p, pts, m, vox):
    """Balls melted into one soft shape."""
    d, f = p.uv(24, 14)
    vs = []
    fs = []
    for c, r in pts:
        b = sum(map(len, vs))
        vs.append(d * np.array(r) + np.array(c))
        fs += [tuple(i + b for i in q) for q in f]
    o = p.mesh("lm", np.concatenate(vs), fs, m)
    k = o.modifiers.new("r", "REMESH")
    k.mode = "VOXEL"
    k.voxel_size = vox
    k.use_smooth_shade = True
    k.use_remove_disconnected = False
    z = o.modifiers.new("s", "SMOOTH")
    z.iterations = 8
    z.factor = 0.6
    return o


def cook(p, who):
    """A chef's hat, a copper pot and what each cooks: Curie a glowing soup, Albert formulas."""
    cu = who == "curie"
    cloth = p.mat("toque", oklch(0.98, 0.004, 90), 0.9, sheen=0.4, bump=0.25)
    top = [
        (
            (0.30 * math.cos(a), 0.28 * math.sin(a), 0.50 + 0.03 * math.sin(3 * a)),
            (0.27, 0.27, 0.21),
        )
        for a in np.linspace(0, TAU, 8)[:-1]
    ] + [((0, 0, 0.60), (0.36, 0.34, 0.22))]
    p.toque = [lump(p, top, cloth, 0.022)]

    def pl(u, v):
        a = TAU * u
        r = (0.44 + 0.02 * v) * (1 + 0.012 * math.cos(a * 28))
        return (r * math.cos(a), r * 0.95 * math.sin(a), v * 0.42)

    o = p.grid("band", pl, 168, 6, cloth)
    o.modifiers.new("t", "SOLIDIFY").thickness = 0.02
    p.toque.append(o)
    # red neckerchief for Curie, Albert keeps his tie
    if cu:
        m = p.mat("nk", oklch(0.58, 0.20, 25), 0.8, sheen=0.3)
        y = front_y(0, 0.98) - 0.13
        for sg in (-1, 1):
            q = rigged(
                p,
                "nk",
                [(0, 0, 0.02), (sg * 0.21, 0.03, 0.10), (sg * 0.17, -0.01, -0.13)],
                [(0, 1, 2)],
                m,
                (0, y, 1.0),
            )
            q.modifiers.new("t", "SOLIDIFY").thickness = 0.04
        ed, ef = p.uv(16, 10)
        rigged(p, "kn", ed * np.array([0.05, 0.045, 0.05]), ef, m, (0, y - 0.02, 1.01))
    cop = p.mat("cop", oklch(0.66, 0.13, 45), 0.24)
    b = cop.node_tree.nodes["Principled BSDF"]
    b.inputs["Metallic"].default_value = 0.85
    dk = p.mat("dk", oklch(0.30, 0.01, 280), 0.5)
    prof = [
        (0, 0.0),
        (0.36, 0.0),
        (0.42, 0.03),
        (0.44, 0.10),
        (0.445, 0.34),
        (0.47, 0.36),
        (0.465, 0.375),
        (0.43, 0.37),
        (0.42, 0.33),
        (0.41, 0.10),
    ]

    def pot(u, v):
        r, z = prof[round(v * (len(prof) - 1))]
        a = TAU * u
        return (r * math.cos(a), -1.08 + r * 0.85 * math.sin(a), 0.26 + z)

    o = p.grid("pot", pot, 64, len(prof), cop)
    k = o.modifiers.new("s", "SUBSURF")
    k.render_levels = 1
    for sg in (-1, 1):
        v, f = torus(0.075, 0.018, n=24)
        p.mesh("h", [(a + sg * 0.50, c - 1.08, z * 0.8 + 0.53) for a, c, z in v], f, cop)
    box(p, (0, -1.08, 0.13), (1.12, 0.80, 0.22), dk, b=0.04)
    [
        ball(
            p,
            (x, -1.50, 0.13),
            (0.035, 0.02, 0.035),
            p.mat("kb", oklch(0.60, 0.19, 25), 0.4, emit=0.3),
        )
        for x in (-0.3, 0, 0.3)
    ]
    col = oklch(0.85, 0.21, 150) if cu else oklch(0.80, 0.15, 70)
    soup = p.mat("soup", col, 0.25, emit=1.1 if cu else 0.25)
    v, f = cyl(0.42, 0.42, 0.01, 48)
    p.mesh("soup", [(a, b * 0.85 - 1.08, c + 0.575) for a, b, c in v], f, soup)
    if cu:
        glow(p, "sg", (0, -1.12, 0.86), col, 9, 0.25)
    wd = p.mat("wd", oklch(0.70, 0.09, 65), 0.6)
    p.spoon = box(p, (0, 0, 0), (0.05, 0.035, 0.78), wd, b=0.016)
    p.fly = []
    R = np.random.default_rng(3)
    ink = p.mat("sym", oklch(0.50, 0.17, 258), 0.5)
    bub = p.mat("bub", oklch(0.85, 0.20, 150), 0.2, emit=1.3)
    syms = ["E", "=", "m", "c²", "λ", "π", "∇", "ψ"]
    for i in range(8):
        sg = -1 if i % 2 else 1
        o = (
            text(p, syms[i], (0, 0, 0), 0.27, ink)
            if not cu
            else ball(p, (0, 0, 0), (0.055 + 0.03 * R.random(),) * 3, bub)
        )
        p.fly.append((o, sg, i / 8, R.uniform(0.62, 1.02)))
    # bubbles sitting on the soup
    p.simmer = [
        (
            ball(p, (0, 0, 0), (0.05, 0.05, 0.04), soup),
            R.uniform(-0.28, 0.28),
            R.uniform(-0.20, 0.05),
            R.random(),
        )
        for _ in range(7)
    ]
    p.frame_cam((0, 0, 1.31), 6.85)


def cooking_frames():
    n = COOKING_LENGTH
    T = n / FPS
    ch = dict(
        pitch=([(0, 0.14), (2.2, -0.02), (3.5, 0.14)], 1.6, 0.6),
        yaw=([(0, -0.08), (1.1, 0.10), (2.2, 0.0), (3.5, -0.08)], 1.4, 0.7),
        roll=([(0, 0.05), (1.1, -0.05), (2.2, -0.11), (3.5, 0.05)], 1.4, 0.5),
        look=([(0, (0, -0.034)), (2.2, (0, 0.008)), (3.5, (0, -0.034))], 5, 0.95),
        smile=([(0, 0.8), (2.25, 1.9), (3.5, 0.8)], 3, 0.8),
        mw=([(0, 0.06), (2.25, 0.09), (3.5, 0.06)], 3, 0.8),
        hatroll=([(0, -0.03), (1.1, 0.05), (2.2, 0.12), (3.5, -0.03)], 1.7, 0.3),
        hatup=([(0, 0), (2.2, 0.05), (2.4, 0)], 3, 0.4),
    )
    tr = {k: spring(v[0], T, n, *v[1:]) for k, v in ch.items()}
    l = blinks((1.05, 2.15, 3.45), n, ((2.5, 3.15),))
    out = []
    for i in range(n):
        q = dict(REST, **{k: value(v[i]) for k, v in tr.items()})
        a = TAU * 3 * i / n
        q["sq"] = 1 + 0.010 * math.sin(TAU * 2 * i / n)
        q["lids"] = (l[i], l[i])
        q["armR"] = (0.04 + 0.07 * math.cos(a), 1.32 + 0.10 * math.sin(a), 0)
        q["armL"] = (0.02, 0.95 + 0.03 * math.sin(TAU * 2 * i / n), 0)
        q["dx"] = 0.012 * math.cos(a)
        out.append(q)
    return out


def stir(p, q, i):
    """Turns the spoon, and floats up what the pot gives off."""
    t = i / COOKING_LENGTH
    a = TAU * 3 * t
    m = (
        p.frame((0, 0.02, 1.80), q)
        @ Matrix.Translation((0, 0, q["hatup"]))
        @ Matrix.Rotation(-0.06 + q["hatroll"], 4, "Y")
        @ Matrix.Rotation(-0.05, 4, "X")
    )
    for o in p.toque:
        o.matrix_world = m
    tip = Vector((0.02 + 0.17 * math.cos(a), -1.08 + 0.13 * math.sin(a), 0.52))
    hand = Vector((0.50 + 0.05 * math.cos(a), -1.00 + 0.06 * math.sin(a), 1.12))
    d = (hand - tip).normalized()
    p.spoon.matrix_world = (
        Matrix.Translation(tip + d * 0.37) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    )
    for o, sg, ph, w in p.fly:
        u = (t + ph) % 1
        k = max(0.001, min(1, u / 0.18) * min(1, (1 - u) / 0.22))
        x = sg * (0.28 + w * min(1, u * 1.5) ** 0.8 * 0.95 + 0.05 * math.sin(TAU * (u * 2 + ph)))
        o.matrix_world = (
            Matrix.Translation((x, -1.02 + 0.3 * u, 0.72 + 1.75 * u))
            @ Matrix.Rotation(sg * 0.25 * math.sin(TAU * (u + ph)), 4, "Y")
            @ (Matrix.Rotation(math.pi / 2, 4, "X") if o.type == "FONT" else Matrix.Identity(4))
            @ Matrix.Scale(k, 4)
        )
    for o, x, y, ph in p.simmer:
        u = (t * 3 + ph) % 1
        k = max(0.001, math.sin(math.pi * u))
        o.matrix_world = Matrix.Translation((x, -1.08 + y, 0.585)) @ Matrix.Scale(k, 4)
