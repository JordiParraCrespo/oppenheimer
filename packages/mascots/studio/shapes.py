"""Small things built from code: rings, cylinders, boxes, letters."""

import math

import bpy
import numpy as np
from mathutils import Vector

from plush import TAU, K


def torus(R, r, n=48, m=12, sx=1, sz=1):
    v = []
    f = []
    for i in range(n):
        for j in range(m):
            a = TAU * i / n
            b = TAU * j / m
            c = R + r * math.cos(b)
            v.append((c * math.cos(a) * sx, r * math.sin(b), c * math.sin(a) * sz))
            f.append(
                (
                    i * m + j,
                    ((i + 1) % n) * m + j,
                    ((i + 1) % n) * m + (j + 1) % m,
                    i * m + (j + 1) % m,
                )
            )
    return v, f


def rigged(p, name, v, f, m, at, sub=0):
    """A mesh that moves with the character, at `at`."""
    o = p.mesh(name, v, f, m, sub=sub)
    p.rig.append((o, Vector(at)))
    return o


def cyl(r0, r1, h, n=32):
    v = [
        (r * math.cos(TAU * i / n), r * math.sin(TAU * i / n), z)
        for r, z in ((r0, 0), (r1, h))
        for i in range(n)
    ]
    f = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [
        tuple(range(n))[::-1],
        tuple(range(n, 2 * n)),
    ]
    return v, f


def box(p, c, d, m, rx=0, rz=0, b=0.015, ry=0):
    """A box at `c`, `d` across, with its edges rounded by `b`."""
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    o.scale = d
    bpy.ops.object.transform_apply(scale=True)
    o.location = c
    o.rotation_euler = (rx, ry, rz)
    o.data.materials.append(m)
    k = o.modifiers.new("b", "BEVEL")
    k.width = b
    k.segments = 3
    return o


def text(p, t, c, s, m, rx=math.pi / 2, rz=0, ry=0):
    """`t` as a solid letter or formula, `s` tall."""
    q = bpy.data.curves.new("t", "FONT")
    q.body = t
    q.size = s
    q.align_x = "CENTER"
    q.align_y = "CENTER"
    q.extrude = 0.004
    q.materials.append(m)
    o = bpy.data.objects.new("t", q)
    o.location = c
    o.rotation_euler = (rx, ry, rz)
    p.sc.collection.objects.link(o)
    return o


def ball(p, c, r, m):
    d, f = p.uv(24, 14)
    return p.mesh("b", d * np.array(r) + np.array(c), f, m)


def strands_of(p, name, points, radius, mat):
    """Hair from its points, `K` a strand, at rest in the studio."""
    c = bpy.data.hair_curves.new(name)
    c.add_curves([K] * len(points))
    c.points.foreach_set("position", np.asarray(points).ravel())
    r = c.attributes.get("radius") or c.attributes.new("radius", "FLOAT", "POINT")
    r.data.foreach_set("value", np.full(len(points) * K, radius))
    c.materials.append(mat)
    o = bpy.data.objects.new(name, c)
    p.sc.collection.objects.link(o)
    return o


def glow(p, name, at, colour, energy, size):
    l = bpy.data.lights.new(name, "POINT")
    l.energy = energy
    l.color = tuple(colour)
    l.shadow_soft_size = size
    o = bpy.data.objects.new(name, l)
    o.location = at
    p.sc.collection.objects.link(o)
