"""How a character moves in each mood: springs between a few poses, so it settles as a toy would."""

import math

import bpy
import numpy as np
from mathutils import Matrix, Vector

from characters import ORBITS, on_orbit
from plush import REST, TAU
from sets import PUFFS

FPS = 24
# How many frames each mood lasts.
LENGTH = dict(
    idle=96,
    working=80,
    needs=72,
    stuck=84,
    asleep=80,
    waking=64,
    done=64,
    milestone=72,
    notes=80,
    music=72,
)
# These play once; every other mood ends where it began, and loops.
ONE_SHOT = ("waking", "done", "milestone")
HANGING = (0.12, 0, 0)
HOLDING = (0.02, 1.0, 0)
# Who idles with both hands round something.
HOLDERS = ("curie", "wu")


def spring(keys, T, n, f=2.4, z=0.62):
    """A loop through `keys` [(seconds, target)], followed by a spring of `f` Hz damped by `z`."""
    keys = sorted(keys)
    sub = 20
    dt = 1 / (FPS * sub)
    w = TAU * f
    x = np.array(keys[-1][1], float)
    v = x * 0
    out = []
    for lap in range(3):
        for i in range(n):
            if lap == 2:
                out.append(x.copy())
            for j in range(sub):
                t = (i + j / sub) / FPS
                tg = [k for k in keys if k[0] <= t]
                g = np.array((tg or [keys[-1]])[-1][1], float)
                a = w * w * (g - x) - 2 * z * w * v
                v = v + a * dt
                x = x + v * dt
    return out


def once(keys, n, f=2.4, z=0.62):
    """`spring` for a mood that plays once: it starts at rest on the first key."""
    keys = sorted(keys)
    sub = 20
    dt = 1 / (FPS * sub)
    w = TAU * f
    x = np.array(keys[0][1], float)
    v = x * 0
    out = []
    for i in range(n):
        out.append(x.copy())
        for j in range(sub):
            t = (i + j / sub) / FPS
            g = np.array([k for k in keys if k[0] <= t][-1][1], float)
            a = w * w * (g - x) - 2 * z * w * v
            v = v + a * dt
            x = x + v * dt
    return out


def blinks(times, n, closed=()):
    """How open the eyes are: blinking at `times`, shut through each span of `closed`."""
    o = np.ones(n)
    for i in range(n):
        t = i / FPS
        for b in times:
            u = abs(t - b) / 0.10
            if u < 1.25:
                o[i] = min(o[i], np.clip(u - 0.25, 0.08, 1))
        for a, b in closed:
            if a <= t <= b:
                o[i] = min(o[i], np.clip(1 - min(t - a, b - t) / 0.10, 0.10, 1))
    return o


def value(v):
    return v if v.ndim == 0 else tuple(v)


def _idle(who):
    """It looks right, left, then at you and smiles, breathing; Feynman drums instead."""
    n = LENGTH["idle"]
    T = n / FPS
    ch = dict(
        yaw=([(0, 0), (0.5, 0.34), (1.7, -0.30), (3.0, 0)], 1.5, 0.75),
        roll=([(0, 0), (0.5, 0.05), (1.7, -0.09), (3.0, 0)], 1.4, 0.6),
        look=(
            [
                (0, (0, 0)),
                (0.42, (0.026, 0.006)),
                (1.6, (-0.026, 0.004)),
                (2.9, (0, -0.03 if who in HOLDERS else 0)),
            ],
            5,
            0.95,
        ),
        smile=([(0, 1), (2.95, 1.7), (3.7, 1)], 3, 0.8),
    )
    if who == "feynman":
        ch["yaw"] = ([(0, 0.10), (2.0, -0.10)], 1.4, 0.7)
    tr = {k: spring(v[0], T, n, *v[1:]) for k, v in ch.items()}
    l = blinks((0.47, 1.66, 3.0, 3.3), n, ((2.3, 3.6),) if who == "feynman" else ())
    out = []
    for i in range(n):
        q = dict(REST, **{k: value(v[i]) for k, v in tr.items()})
        u = i / n
        w = 0.05 * math.sin(TAU * 2 * u)
        q["sq"] = 1 + 0.013 * math.sin(TAU * 2 * u)
        q["lids"] = (l[i], l[i])
        if who in HOLDERS:
            q["armL"] = q["armR"] = (0.02, 1.0 + w, 0)
        elif who == "feynman":
            b = math.sin(TAU * 6 * u)
            q["armL"] = (0.1, 1.18 + 0.26 * b, 0)
            q["armR"] = (0.1, 1.18 - 0.26 * b, 0)
            q["up"] = 0.02 * abs(b)
            q["smile"] = 1.7
            q["mw"] = 0.09
        else:
            q["armL"] = q["armR"] = (0.15 + w, 0, 0)
        out.append(q)
    return out


def _frames(m, who):
    cu = who == "curie"
    n = LENGTH[m]
    T = n / FPS
    B = ()
    C = ()
    ch = {}
    ex = None
    O = HOLDING if cu else HANGING
    if m == "working":
        ch = dict(
            pitch=([(0, 0.13), (1.9, 0.0), (2.7, 0.13)], 1.8, 0.6),
            yaw=([(0, -0.07), (0.9, 0.10), (1.9, 0.18), (2.7, -0.07)], 1.5, 0.7),
            roll=([(0, 0), (0.9, 0.03), (1.9, -0.09), (2.7, 0)], 1.5, 0.55),
            look=(
                [
                    (0, (-0.018, -0.034)),
                    (0.55, (0.018, -0.034)),
                    (1.2, (-0.016, -0.034)),
                    (1.9, (0.024, 0.03)),
                    (2.7, (0, -0.034)),
                ],
                5,
                0.95,
            ),
            smile=([(0, 0.6), (1.9, 0.0), (2.65, 1.6), (3.1, 0.6)], 3, 0.8),
            mw=([(0, 0.06), (1.9, 0.05), (2.65, 0.075)], 3, 0.8),
        )
        B = (0.5, 1.9, 2.65)

        def ex(q, t, u):
            on = 0 if 1.85 < t < 2.6 else 1
            w = lambda p: 1.0 + 0.12 * on * math.sin(TAU * 15 * u + p)
            q["armL"] = (0.02, w(0), 0)
            q["armR"] = (0.02, w(2.1), 0)
            q["up"] = 0.007 * on * abs(math.sin(TAU * 15 * u))

    if m == "needs":
        ch = dict(
            armL=([(0, (2.6, 0.1, 0)), (1.6, (2.85, 0.1, 0)), (2.4, (2.6, 0.1, 0))], 2.4, 0.5),
            pitch=([(0, 0.03), (0.9, 0.17), (2.3, 0.03)], 1.8, 0.55),
            roll=([(0, 0.02), (0.9, 0.09), (2.3, 0.02)], 1.6, 0.5),
            look=([(0, (0, 0.010))], 4, 0.9),
            smile=([(0, 0.2), (0.9, -0.9), (2.3, 0.2)], 3, 0.8),
            mw=([(0, 0.055), (0.9, 0.042), (2.3, 0.055)], 3, 0.8),
            sq=(
                [
                    (0, 1),
                    (0.05, 0.95),
                    (0.2, 1.04),
                    (0.42, 1),
                    (0.5, 0.95),
                    (0.65, 1.04),
                    (0.85, 1),
                ],
                3.4,
                0.55,
            ),
        )
        B = (1.5, 1.72)

        def ex(q, t, u):
            for s0 in (0.12, 0.57):
                v = (t - s0) / 0.32
                if 0 < v < 1:
                    q["up"] += 0.12 * 4 * v * (1 - v)
            q["armL"] = (q["armL"][0] + 0.17 * math.sin(TAU * 5 * u), q["armL"][1], 0)

    if m == "stuck":
        ch = dict(
            roll=([(0, -0.12), (1.5, 0.08), (2.8, -0.12)], 1.4, 0.6),
            yaw=([(0, 0.06), (1.5, -0.12), (2.8, 0.06)], 1.4, 0.7),
            look=(
                [
                    (0, (0.012, -0.02 if cu else 0.024)),
                    (1.5, (-0.016, 0.024)),
                    (2.8, (0.012, -0.02 if cu else 0.024)),
                ],
                5,
                0.95,
            ),
            sq=([(0, 0.985), (0.3, 0.95), (0.9, 0.985)], 1.8, 0.6),
        )
        B = (1.45, 2.8)

        def ex(q, t, u):
            q["smile"] = -1.1
            q["mw"] = 0.053
            q["armR"] = (
                HOLDING
                if cu
                else (2.5 + 0.10 * math.sin(TAU * 9 * u) * (1 if t < 1.9 else 0), 0.55, 0)
            )
            q["armL"] = O

    if m == "asleep":

        def ex(q, t, u):
            b = 0.5 - 0.5 * math.cos(TAU * u)
            q.update(
                sq=0.945 + 0.045 * b,
                pitch=0.25 - 0.05 * b,
                roll=0.12 + 0.02 * b,
                yaw=0.1,
                lids=(0.09, 0.09),
                lash=0.04,
                smile=0.7,
                mw=0.040 + 0.006 * b,
                armL=(0.05, 0.25, 0),
                armR=(0.05, 0.25, 0),
            )

    if m == "waking":
        ch = dict(
            sq=([(0, 0.95), (0.45, 1.07), (1.7, 0.96), (1.9, 1)], 2.2, 0.55),
            pitch=([(0, 0.24), (0.45, -0.06), (1.75, 0)], 1.8, 0.6),
            roll=([(0, 0.13), (0.5, -0.09), (1.2, 0.05), (1.75, 0)], 1.6, 0.55),
            yaw=([(0, 0.1), (0.5, 0)], 1.5, 0.7),
            smile=([(0, 0.7), (0.5, -1.6), (1.65, 1.7), (2.3, 1)], 3, 0.8),
            mw=([(0, 0.042), (0.5, 0.040), (1.65, 0.09), (2.3, 0.075)], 3, 0.8),
            armL=([(0, (0.05, 0.25, 0)), (0.45, (2.6, -0.1, 0)), (1.6, O)], 1.9, 0.6),
            armR=([(0, (0.05, 0.25, 0)), (0.55, (2.4, -0.1, 0)), (1.6, O)], 1.9, 0.6),
        )

        def ex(q, t, u):
            e = lambda a, b: float(np.clip((t - a) / (b - a), 0, 1))
            r = max(0.09, 0.45 * e(0.75, 0.95))
            r = r if t < 1.25 else (0.09 if t < 1.42 else e(1.42, 1.6))
            l = 0.09 if t < 1.42 else e(1.42, 1.6)
            b = lambda v: 0.09 if 1.9 < t < 2.02 else max(0.09, v)
            q["lids"] = (b(r), b(l))
            q["lash"] = 0.04 if t < 1.25 else -0.04
            if 0.45 < t < 1.4:
                q["armL"] = (q["armL"][0] + 0.05 * math.sin(t * 22), *q["armL"][1:])

    if m == "done":
        ch = dict(
            sq=([(0, 1), (0.05, 0.93), (0.25, 1.05), (0.5, 1), (2.05, 0.96), (2.2, 1)], 2.8, 0.5),
            roll=([(0, 0), (0.3, 0.09), (1.2, -0.06), (2.1, 0)], 1.7, 0.5),
            armL=([(0, O), (0.18, (0.02, 1.12, 0)), (2.1, O)], 2.4, 0.6),
            armR=([(0, O), (0.18, (0.02, 1.12, 0)), (2.1, O)], 2.4, 0.6),
            smile=([(0, 1), (0.25, 1.9), (2.2, 1)], 3, 0.8),
            mw=([(0, 0.075), (0.25, 0.095), (2.2, 0.075)], 3, 0.8),
        )
        C = ((0.45, 1.95),)
    if m == "milestone":
        UP = (2.6, 0.1, 0)
        ch = dict(
            sq=(
                [
                    (0, 1),
                    (0.05, 0.82),
                    (0.36, 1.12),
                    (0.62, 1.0),
                    (1.02, 0.80),
                    (1.18, 1.04),
                    (1.4, 1),
                ],
                3.4,
                0.5,
            ),
            armL=([(0, O), (0.05, (0.5, -0.4, 0)), (0.36, UP), (2.45, O)], 2.8, 0.6),
            armR=([(0, O), (0.05, (0.5, -0.4, 0)), (0.36, UP), (2.45, O)], 2.8, 0.6),
            smile=([(0, 1), (0.3, 1.9), (2.6, 1)], 3, 0.8),
            mw=([(0, 0.075), (0.3, 0.095), (2.6, 0.075)], 3, 0.8),
        )
        C = ((1.15, 2.5),)

        def ex(q, t, u):
            v = (t - 0.36) / 0.68
            if 0 < v < 1:
                q["up"] += 0.95 * 4 * v * (1 - v)
                s = v * v * (3 - 2 * v)
                q["flip"] = TAU * s
            for s0 in (1.45, 1.85):
                w = (t - s0) / 0.3
                if 0 < w < 1:
                    q["up"] += 0.09 * 4 * w * (1 - w)

    if m == "notes":
        ch = dict(
            pitch=([(0, 0.14), (1.75, -0.02), (2.6, 0.14)], 1.7, 0.6),
            yaw=([(0, 0.05), (1.75, -0.12), (2.6, 0.05)], 1.5, 0.7),
            roll=([(0, 0.02), (1.75, -0.08), (2.6, 0.02)], 1.5, 0.6),
            look=(
                [
                    (0, (-0.006, -0.033)),
                    (0.8, (0.012, -0.034)),
                    (1.7, (-0.022, 0.026)),
                    (2.55, (-0.006, -0.033)),
                ],
                5,
                0.95,
            ),
            smile=([(0, 0.7), (1.75, 0.1), (2.45, 1.5), (2.9, 0.7)], 3, 0.8),
        )
        B = (0.75, 1.7, 2.55)

        def ex(q, t, u):
            q["armL"] = HOLDING
            q["armR"] = (0.05, 1.3 + scrib(t)[0] * 0.6, 0)

    if m == "music":
        C = ((-1, 99),)

        def ex(q, t, u):  # six beats of half a second, swaying over two
            b = abs(math.sin(TAU * 3 * u))
            s = math.sin(TAU * 1.5 * u * 2 / 1.5)
            q.update(
                roll=0.13 * s,
                yaw=0.08 * s,
                pitch=0.05 * (1 - b),
                up=0.05 * b,
                sq=0.965 + 0.05 * b,
                lids=(0.1, 0.1),
                smile=1.9,
                mw=0.09 + 0.01 * b,
                armL=(0.45 + 0.35 * max(0, s), 0.5, 0),
                armR=(0.45 + 0.35 * max(0, -s), 0.5, 0),
            )

    tr = {
        k: (once(v[0], n, *v[1:]) if m in ONE_SHOT else spring(v[0], T, n, *v[1:]))
        for k, v in ch.items()
    }
    l = blinks(B, n, C)
    out = []
    for i in range(n):
        q = dict(REST, **{k: value(v[i]) for k, v in tr.items()})
        if m != "asleep":
            q["sq"] *= 1 + 0.010 * math.sin(TAU * 2 * i / n)
        q["lids"] = (l[i], l[i])
        if ex:
            ex(q, i / FPS, i / n)
        out.append(q)
    return out


def scrib(t):
    """The pencil: across, up, and lifted off the page."""
    on = 0 if 1.6 < t < 2.55 else 1
    return (
        on * 0.05 * math.sin(TAU * 5.1 * t),
        on * 0.018 * math.sin(TAU * 10.2 * t),
        0.05 * (1 - on),
    )


def about(o, c, s):
    return (
        Matrix.Translation(c) @ Matrix.Scale(max(0.001, s), 4) @ Matrix.Translation(-Vector(c)) @ o
    )


def _move_set(m, who, new, rest, q, t, u):
    cu = who == "curie"
    e = lambda a, b: float(np.clip((t - a) / (b - a), 0, 1))
    pop = lambda x: x if x >= 1 else 1 - (1 - x) ** 2 * math.cos(x * 7)
    font = [o for o in new if o.type == "FONT"]
    if m == "needs":
        for o in font:
            b = max(0, math.sin(TAU * 2 * u))
            o.matrix_world = Matrix.Translation((0, 0, 0.07 * b)) @ about(
                rest[o.name], rest[o.name].to_translation(), 1 + 0.10 * b
            )
    if m == "stuck":
        if cu:
            for k, o in enumerate(
                [o for o in new if o.type == "CURVES" and o.name.startswith("smoke")]
            ):
                w = (u * 2 + k / 3) % 1
                dx, dz, r = PUFFS[k]
                c0 = (dx, -1.02, dz)
                o.matrix_world = (
                    Matrix.Translation(
                        (
                            0.34 + 0.42 * w + 0.03 * math.sin(TAU * (w + k / 3)),
                            -1.02,
                            0.96 + 0.62 * w,
                        )
                    )
                    @ Matrix.Scale(
                        max(
                            0.001,
                            (0.5 + 0.8 * w) * min(1, w / 0.15) * min(1, (1 - w) / 0.3) * 0.09 / r,
                        ),
                        4,
                    )
                    @ Matrix.Translation(-Vector(c0))
                )
        else:
            for k, o in enumerate(font):
                o.matrix_world = (
                    Matrix.Translation((0, 0, 0.05 * math.sin(TAU * (u * 2 + k * 0.3))))
                    @ rest[o.name]
                    @ Matrix.Rotation(0.18 * math.sin(TAU * (u + k * 0.4)), 4, "Z")
                )
    if m in ("asleep", "waking"):
        for k, o in enumerate(font):
            w = (u + k / len(font)) % 1
            s = (
                min(1, w / 0.2)
                * min(1, (1 - w) / 0.25)
                * (0.5 + 0.6 * w)
                * (1 - e(0.35, 0.7) if m == "waking" else 1)
            )
            x = 0.66 + (0 if cu else 0.14)
            o.matrix_world = (
                Matrix.Translation(
                    (x + 0.42 * w + 0.05 * math.sin(TAU * w * 1.5), -0.3, 1.78 + 0.68 * w)
                )
                @ rest[o.name].to_3x3().to_4x4()
                @ Matrix.Scale(max(0.001, s), 4)
            )
    if m == "notes":
        o = max(new, key=lambda o: rest[o.name].to_translation().x)
        a, b, c = scrib(t)
        o.matrix_world = Matrix.Translation((a, -c, b + c)) @ rest[o.name]
    if m == "music":
        for o in new:
            if o.name.startswith(("headband", "cup")):
                continue
            x = np.mean([(rest[o.name] @ Vector(v))[0] for v in o.bound_box])
            k = x > 0
            o.matrix_world = (
                Matrix.Translation(
                    (
                        0.06 * math.sin(TAU * (2 * u + 0.5 * k)),
                        0,
                        0.13 * math.sin(TAU * (2 * u + 0.3 * k)),
                    )
                )
                @ rest[o.name]
            )
    if m == "done":
        a = pop(e(0.12, 0.5)) * (1 - e(1.95, 2.2))
        c = (0, -1.02, 0.55)
        for o in new:
            o.matrix_world = Matrix.Translation((0, 0, -0.18 * (1 - min(1, a)))) @ about(
                rest[o.name], c, a
            )
            o.hide_render = bool(a < 0.02)
    if m == "milestone":
        for k, o in enumerate(new):
            if o.name.startswith("star"):
                s = pop(e(1.05, 1.4)) * (1 - e(2.5, 2.75))
                o.matrix_world = o.matrix_world @ Matrix.Scale(max(0.001, s), 4)
                o.hide_render = bool(s < 0.02)
                continue
            P0 = rest[o.name].to_translation()
            w = max(0, t - 0.95 - 0.10 * (k % 4) / 3)
            g = 1 - math.exp(-4.2 * w)
            pos = Vector((0, -0.2, 1.2)).lerp(P0 + Vector((0, 0, 0.35)), g) + Vector(
                (0.05 * math.sin(w * 5 + k), 0, -0.42 * w * w)
            )
            s = min(1, w / 0.12) * (1 - e(2.6, 2.95))
            o.matrix_world = (
                Matrix.Translation(pos)
                @ Matrix.Rotation(w * (5 + k % 3) + k, 4, Vector((1, k % 3 - 1, 0.5)).normalized())
                @ Matrix.Scale(max(0.001, s), 4)
            )
            o.hide_render = bool(s < 0.02)


def frames(m, who):
    """The pose of each frame of mood `m`."""
    out = _idle(who) if m == "idle" else _frames(m, who)
    if who == "bohr":  # leaning further, his orbits would cross his face
        for q in out:
            q["pitch"] *= 0.35
    return out


def _move_outfit(p, who, q, u):
    if who == "bohr":
        electrons = [(o, at) for o, at in p.rig if o.name.startswith("electron")]
        for (o, at), (tilt, start), way in zip(electrons, ORBITS, (2, -2)):
            o.matrix_world = p.frame(at, q) @ Matrix.Translation(
                Vector(on_orbit(tilt, -start + TAU * u * way) - on_orbit(tilt, -start))
            )
    if who == "noether":
        s = 0.62 + 0.38 * abs(math.cos(TAU * 3 * u))
        for o, at in p.rig:
            if o.name.startswith("wg"):
                o.matrix_world = p.frame(at, q) @ Matrix.Diagonal((s, 1, 1, 1))
    if who == "wu":
        sparks = [o for o in bpy.data.objects if o.name.startswith("sp") and o.type == "MESH"]
        for k, o in enumerate(sparks):
            o.matrix_world = Matrix.Translation(
                (
                    0.02 * math.sin(TAU * (3 * u + k / 3)),
                    0,
                    0.05 * abs(math.sin(TAU * (2 * u + k / 3))),
                )
            )


def move(p, m, who, new, rest, q, i):
    """Moves what is around the character on frame `i`; `new` is the mood's set, `rest` where it stood."""
    t, u = i / FPS, i / LENGTH[m]
    if m != "idle":
        _move_set(m, who, new, rest, q, t, u)
    _move_outfit(p, who, q, u)
