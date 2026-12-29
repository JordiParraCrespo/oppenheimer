"""The plush itself: its body, its fur, its face, its studio, and how a pose bends them."""

import math

import bpy
import numpy as np
from mathutils import Matrix, Vector
from scipy.spatial import cKDTree

rng = np.random.default_rng(7)
TAU = 2 * math.pi


def oklch(L, C, h):
    """An OKLCH colour, as the design system writes them, in linear RGB."""
    a = C * math.cos(math.radians(h))
    b = C * math.sin(math.radians(h))
    l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    return np.clip(
        np.array(
            [
                4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
                -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
                -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
            ]
        ),
        0.001,
        1,
    )


COLORS = dict(
    mint=(0.80, 0.085, 175),
    tangerine=(0.76, 0.14, 55),
    snow=(0.94, 0.015, 85),
    sky=(0.78, 0.085, 240),
    lilac=(0.78, 0.085, 300),
    lemon=(0.88, 0.11, 95),
    coral=(0.75, 0.12, 22),
    moss=(0.72, 0.09, 135),
)

# ---------- body shape ----------
# Whether the top of the head is under a hat: flat, and its fur short.
HATTED = [True]


def body_pt(d):
    """unit directions (n,3) -> body surface"""
    z = d[:, 2]
    h = (z + 1) * 0.98
    r = 0.84 * np.power(np.clip(1 - z * z, 0, 1), 0.40)
    r *= 1 - 0.17 * np.clip((h - 0.5) / 1.5, 0, 1)
    r *= 1 - 0.05 * np.exp(-(((h - 0.95) / 0.16) ** 2))
    q = np.sqrt(d[:, 0] ** 2 + d[:, 1] ** 2) + 1e-9
    p = np.stack([d[:, 0] / q * r, d[:, 1] / q * r * 0.88, h], 1)
    p[:, 2] = np.where(
        (p[:, 2] > 1.68) & HATTED[0], 1.68 + (p[:, 2] - 1.68) * 0.45, p[:, 2]
    )  # flat under the hat
    # snout
    g = np.exp(-((p[:, 0] / 0.24) ** 2 + ((p[:, 2] - 1.19) / 0.17) ** 2)) * (p[:, 1] < 0)
    p[:, 1] -= 0.13 * g
    return p


def ell(d, c, r):
    return d * np.array(r) + np.array(c)


def arm_pt(d):  # hangs from origin downwards
    p = d * np.array([0.16, 0.16, 0.34])
    p[:, 2] -= 0.24
    return p


def fib(n):
    """`n` directions spread evenly over a sphere."""
    i = np.arange(n) + 0.5
    z = 1 - 2 * i / n
    ph = i * math.pi * (1 + 5**0.5)
    s = np.sqrt(1 - z * z)
    return np.stack([np.cos(ph) * s, np.sin(ph) * s, z], 1)


def normals(f, d):
    e = 1e-3
    a = np.cross(d, np.array([0.3, 0.5, 0.81]))
    a /= np.linalg.norm(a, axis=1, keepdims=True)
    b = np.cross(d, a)
    n_ = lambda v: v / np.linalg.norm(v, axis=1, keepdims=True)
    n = np.cross(f(n_(d + e * a)) - f(n_(d - e * a)), f(n_(d + e * b)) - f(n_(d - e * b)))
    n = n_(n)
    return n * np.sign((n * d).sum(1, keepdims=True))


PARTS = {
    "body": (body_pt, 52000, 0.10),
    "earL": (lambda d: ell(d, (-0.66, 0.0, 1.56), (0.19, 0.10, 0.19)), 3500, 0.07),
    "earR": (lambda d: ell(d, (0.66, 0.0, 1.56), (0.19, 0.10, 0.19)), 3500, 0.07),
    "footL": (lambda d: ell(d, (-0.36, -0.50, 0.12), (0.22, 0.27, 0.16)), 4500, 0.09),
    "footR": (lambda d: ell(d, (0.36, -0.50, 0.12), (0.22, 0.27, 0.16)), 4500, 0.09),
    "armL": (arm_pt, 6500, 0.10),
    "armR": (arm_pt, 6500, 0.10),
}
EYE = [(-0.235, 1.36), (0.235, 1.36)]
K = 6


def front_y(x, z):
    d = fib(60000)
    p = body_pt(d)
    m = p[:, 1] < 0
    p = p[m]
    i = np.argmin((p[:, 0] - x) ** 2 + (p[:, 2] - z) ** 2)
    return p[i, 1]


def strands(name, density=1):
    """The fur of one part: its strands' points, and how pink and how pale each is."""
    f, n, L = PARTS[name]
    n = int(n * density)
    d = fib(n) + rng.normal(0, 0.35 / math.sqrt(n), (n, 3))
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    if name == "body":
        d = d[d[:, 2] > -0.93]
    p = f(d)
    nn = normals(f, d)
    n = len(p)
    ln = L * (1 + rng.normal(0, 0.18, n))
    warm = np.zeros(n)
    pale = np.zeros(n)
    if name == "body":
        fr = p[:, 1] < 0
        for ex, ez in EYE:
            q = np.sqrt((p[:, 0] - ex) ** 2 + (p[:, 2] - ez) ** 2)
            ln *= np.where(fr, np.clip((q - 0.05) / 0.22, 0.12, 1), 1)
            c = np.sqrt(((p[:, 0] - ex * 1.75) / 0.13) ** 2 + ((p[:, 2] - 1.20) / 0.09) ** 2)
            warm += np.where(fr, np.exp(-(c**2)), 0)
        q = np.sqrt((p[:, 0] / 1.25) ** 2 + (p[:, 2] - 1.18) ** 2)
        ln *= np.where(fr, np.clip((q + 0.04) / 0.30, 0.26, 1), 1)
        pale = np.where(
            fr,
            1
            / (
                1
                + np.exp((np.sqrt((p[:, 0] / 0.27) ** 2 + ((p[:, 2] - 1.17) / 0.18) ** 2) - 1) * 9)
            ),
            0,
        )
        belly = np.where(
            fr,
            1
            / (
                1
                + np.exp((np.sqrt((p[:, 0] / 0.44) ** 2 + ((p[:, 2] - 0.52) / 0.42) ** 2) - 1) * 7)
            ),
            0,
        )
        pale = np.maximum(pale, belly * 0.75)
        ln *= np.clip(1 - (p[:, 2] - 1.56) / 0.12, 0.22, 1) if HATTED[0] else 1
    if name.startswith("ear"):
        pale = np.where(p[:, 1] < -0.05, 0.55, 0)
    comb = np.array([0, 0, -1.0]) - nn * (-nn[:, 2:3])
    if name == "body":  # face fur swirls outward from the snout
        o = np.stack([p[:, 0], np.zeros(n), p[:, 2] - 1.22], 1)
        w = np.exp(-((o**2).sum(1) / 0.16))[:, None] * (p[:, 1:2] < 0)
        comb = comb * (1 - w) + w * o * 3
    dirn = nn * 0.75 + comb * 0.55 + rng.normal(0, 0.20, (n, 3))
    # clumps
    nc = max(40, n // 22)
    ci = rng.integers(0, n, nc)
    own = ci[cKDTree(p[ci]).query(p)[1]]
    dirn /= np.linalg.norm(dirn, axis=1, keepdims=True)
    s = np.linspace(0, 1, K)
    P = p[:, None] + (dirn * ln[:, None])[:, None] * s[None, :, None]
    P += (comb * ln[:, None] * 0.35)[:, None] * (s**2)[None, :, None]
    curl = rng.normal(0, 0.10, (n, 3)) * ln[:, None]
    P += curl[:, None] * np.sin(s * math.pi * 1.3)[None, :, None]
    T = P[own] - p[own][:, None]
    tgt = p[own][:, None] + T
    cl = (0.55 * s**1.6)[None, :, None] * np.minimum(1, ln / L)[:, None, None]
    P = P * (1 - cl) + (tgt + (p - p[own])[:, None] * 0.35) * cl
    return P.astype(np.float64), warm, pale


# ---------- scene ----------
class Plush:
    """One character in its studio. `rig` holds what moves with the head and body: (object, where it sits)."""

    def __init__(s, color, hat="none", density=1, res=256, samples=12, threads=1, tint=None):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        sc = s.sc = bpy.context.scene
        sc.render.engine = "CYCLES"
        cy = sc.cycles
        cy.samples = samples
        cy.use_denoising = True
        cy.denoiser = "OPENIMAGEDENOISE"
        cy.use_adaptive_sampling = True
        cy.adaptive_threshold = 0.06
        cy.max_bounces = 4
        cy.diffuse_bounces = 2
        cy.glossy_bounces = 2
        cy.transmission_bounces = 3
        cy.caustics_reflective = cy.caustics_refractive = False
        sc.render.threads_mode = "FIXED"
        sc.render.threads = threads
        s.tint = tint
        sc.render.use_persistent_data = True
        sc.render.resolution_x = sc.render.resolution_y = res
        sc.view_settings.view_transform = "Khronos PBR Neutral"
        sc.view_settings.exposure = -0.12
        s.L, s.C, s.h = COLORS[color]
        s.base = oklch(min(0.97, s.L + 0.05), s.C * 0.95, s.h)
        s.hat = hat
        s.build(density)
        s.stage()

    def mat(s, name, col, rough=0.6, sheen=0, emit=0, bump=0, coat=0):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        b = nt.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*col, 1)
        b.inputs["Roughness"].default_value = rough
        b.inputs["Sheen Weight"].default_value = sheen
        b.inputs["Coat Weight"].default_value = coat
        if emit:
            b.inputs["Emission Color"].default_value = (*col, 1)
            b.inputs["Emission Strength"].default_value = emit
        if bump:
            t = nt.nodes.new("ShaderNodeTexNoise")
            t.inputs["Scale"].default_value = 90
            t.inputs["Detail"].default_value = 6
            u = nt.nodes.new("ShaderNodeBump")
            u.inputs["Strength"].default_value = bump
            u.inputs["Distance"].default_value = 0.02
            nt.links.new(
                t.outputs["Fac"] if "Fac" in t.outputs else t.outputs[0], u.inputs["Height"]
            )
            nt.links.new(u.outputs[0], b.inputs["Normal"])
        return m

    def hairmat(s):
        m = bpy.data.materials.new("fur")
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        o = nt.nodes.new("ShaderNodeOutputMaterial")
        h = nt.nodes.new("ShaderNodeBsdfHairPrincipled")
        a = nt.nodes.new("ShaderNodeAttribute")
        a.attribute_name = "col"
        h.model = "CHIANG"
        h.parametrization = "COLOR"
        h.inputs["Roughness"].default_value = 0.55
        h.inputs["Radial Roughness"].default_value = 0.75
        d = nt.nodes.new("ShaderNodeBsdfDiffuse")
        x = nt.nodes.new("ShaderNodeMixShader")
        x.inputs[0].default_value = 0.45
        nt.links.new(a.outputs["Color"], h.inputs["Color"])
        nt.links.new(a.outputs["Color"], d.inputs["Color"])
        nt.links.new(h.outputs[0], x.inputs[1])
        nt.links.new(d.outputs[0], x.inputs[2])
        nt.links.new(x.outputs[0], o.inputs[0])
        return m

    def mesh(s, name, v, f, mat, smooth=True, sub=0):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(p) for p in v], [], f)
        ob = bpy.data.objects.new(name, me)
        s.sc.collection.objects.link(ob)
        if smooth:
            me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        if mat:
            me.materials.append(mat)
        if sub:
            ob.modifiers.new("s", "SUBSURF").render_levels = sub
        return ob

    def grid(s, name, fn, nu, nv, mat, closed_u=True, **k):
        v = []
        f = []
        for j in range(nv):
            for i in range(nu):
                v.append(fn(i / nu if closed_u else i / (nu - 1), j / (nv - 1)))
        for j in range(nv - 1):
            for i in range(nu if closed_u else nu - 1):
                a = j * nu + i
                b = j * nu + (i + 1) % nu
                f.append((a, b, b + nu, a + nu))
        return s.mesh(name, v, f, mat, **k)

    def uv(s, nu=48, nv=28):
        t = np.linspace(0, math.pi, nv)
        v = []
        for a in t:
            for i in range(nu):
                v.append(
                    (
                        math.sin(a) * math.cos(TAU * i / nu),
                        math.sin(a) * math.sin(TAU * i / nu),
                        math.cos(a),
                    )
                )
        f = [
            (j * nu + i, (j + 1) * nu + i, (j + 1) * nu + (i + 1) % nu, j * nu + (i + 1) % nu)
            for j in range(nv - 1)
            for i in range(nu)
        ]
        return np.array(v), f

    def build(s, density):
        fur = s.hairmat()
        skin = s.mat("skin", s.base * 0.55, 0.9)
        d, f = s.uv()
        s.meshes = {}
        s.hair = {}
        pale = oklch(min(0.95, s.L + 0.13), s.C * 0.38, s.h + 4)
        pink = oklch(0.70, 0.15, 18)
        for n in PARTS:
            v = PARTS[n][0](d)
            ob = s.mesh(n, v, f, skin)
            s.meshes[n] = (ob, v)
            P, w, pl = strands(n, density)
            N = len(P)
            c = bpy.data.hair_curves.new(n + "fur")
            c.add_curves([K] * N)
            r = c.attributes.get("radius") or c.attributes.new("radius", "FLOAT", "POINT")
            r.data.foreach_set(
                "value",
                np.tile(np.array([0.0042, 0.0040, 0.0036, 0.0030, 0.0020, 0.0008]), N)
                * (1 / math.sqrt(density)),
            )
            col = s.base * (1 + rng.normal(0, 0.10, N))[:, None]
            col = col * (1 - pl[:, None]) + pale * pl[:, None]
            ww = np.clip(w * 0.6, 0, 0.6)[:, None]
            col = col * (1 - ww) + pink * ww
            if s.tint:
                col = s.tint(n, P[:, 0], col)
            shade = np.linspace(0.80, 1.12, K)
            cc = np.ones((N, K, 4))
            cc[:, :, :3] = np.clip(col[:, None] * shade[None, :, None], 0.001, 0.98)
            a = c.attributes.new("col", "FLOAT_COLOR", "POINT")
            a.data.foreach_set("color", cc.ravel())
            c.materials.append(fur)
            o = bpy.data.objects.new(n + "fur", c)
            s.sc.collection.objects.link(o)
            s.hair[n] = (o, P)
        # face
        s.rig = []
        black = s.mat("eye", np.array([0.006, 0.005, 0.006]), 0.07, coat=1)
        glint = s.mat("glint", np.array([1, 1, 1.0]), 0.5, emit=1.6)
        ed, ef = s.uv(32, 18)
        s.eyes = []
        for x, z in EYE:
            y = front_y(x, z)
            e = s.mesh("eye", ed * np.array([0.092, 0.06, 0.104]), ef, black)
            g = s.mesh("gl", ed * 0.021 + np.array([0.028, -0.055, 0.042]), ef, glint)
            ac = bpy.data.curves.new("arc", "CURVE")
            ac.dimensions = "3D"
            ac.bevel_depth = 0.017
            ac.bevel_resolution = 4
            ac.use_fill_caps = True
            q = ac.splines.new("POLY")
            q.points.add(16)
            ac.materials.append(black)
            ao = bpy.data.objects.new("arc", ac)
            s.sc.collection.objects.link(ao)
            s.eyes.append((e, g, Vector((x, y - 0.022, z)), ao, q))
        ny = front_y(0, 1.25)
        s.nose = s.mesh(
            "nose",
            ed * np.array([0.062, 0.045, 0.042]),
            ef,
            s.mat("nose", oklch(0.30, 0.03, 30), 0.45, sheen=0.5, bump=0.2),
        )
        s.rig.append((s.nose, Vector((0, ny - 0.035, 1.262))))
        cu = bpy.data.curves.new("m", "CURVE")
        cu.dimensions = "3D"
        cu.bevel_depth = 0.0125
        cu.bevel_resolution = 4
        cu.use_fill_caps = True
        sp = cu.splines.new("POLY")
        sp.points.add(16)
        s.mouthc = sp
        s.my = front_y(0, 1.15)
        s.mouth = bpy.data.objects.new("mouth", cu)
        cu.materials.append(s.mat("mouth", np.array([0.03, 0.015, 0.012]), 0.6))
        s.sc.collection.objects.link(s.mouth)
        s.rig.append((s.mouth, Vector((0, s.my - 0.045, 1.155))))
        s.set_mouth(1)
        s.make_hat()

    def set_mouth(s, smile, w=0.075):
        for i, p in enumerate(s.mouthc.points):
            u = i / 8 - 1
            p.co = (u * w, abs(u) * 0.03, 0.035 * smile * (u * u - 0.5), 1)

    def make_hat(s):
        """A fedora, creased along the crown, with a blue band."""
        s.hatobs = []
        if s.hat == "none":
            return
        felt = s.mat("felt", oklch(0.27, 0.012, 285), 0.95, sheen=0.35, bump=0.5)
        band = s.mat("band", oklch(0.55, 0.19, 258), 0.55, sheen=0.3, bump=0.15)
        R = 0.52
        H = 0.50
        B = 0.88
        top = 0.40

        def lathe(prof, mat, mod, name, thick):
            n = len(prof)

            def fn(u, v):
                r, z = prof[min(n - 1, round(v * (n - 1)))]
                a = TAU * u
                p = [r * math.cos(a), r * 0.95 * math.sin(a), z]
                return mod(p, a, r, z) if mod else p

            o = s.grid(name, fn, 64, n, mat)
            o.modifiers.new("t", "SOLIDIFY").thickness = thick
            b = o.modifiers.new("s", "SUBSURF")
            b.levels = b.render_levels = 2
            s.hatobs.append(o)

        def crease(p, a, r, z):
            if r > R + 0.02:
                e = max(0, (r - 0.5) / 0.35)
                p[2] += e * e * (0.14 * abs(math.cos(a)) ** 2 - 0.05 * max(0, -math.sin(a)))
                return p
            if z > 0.2:
                k = (z - 0.2) / 0.3
                p[2] -= 0.16 * k * math.exp(-((p[0] / 0.13) ** 2)) * (1 if r < 0.41 else 0.5)
                f = max(0, -math.sin(a)) ** 2
                p[0] *= 1 - 0.30 * k * f
                p[2] += 0.03 * k * (-math.sin(a))
            return p

        crown = [(R + (top - R) * t, H * t) for t in np.linspace(0, 0.88, 7)] + [
            (top * 0.97, H * 0.96),
            (top * 0.86, H),
            (top * 0.5, H * 0.99),
            (0, H * 0.98),
        ]
        lathe(
            [(B, 0.0), (B - 0.05, 0.0), (B - 0.14, 0.0), (R + 0.06, 0.0), (R + 0.01, 0.012)]
            + crown,
            felt,
            crease,
            "hat",
            0.02,
        )
        t = 0.11
        f = (top - R) / H
        lathe(
            [
                (R + 0.008, 0.012),
                (R + 0.016, 0.03),
                (R + 0.016 + f * t, t),
                (R + 0.004 + f * t, t + 0.02),
            ],
            band,
            None,
            "band",
            0.012,
        )

    def stage(s):
        bg = oklch(
            min(0.93, s.L + 0.10) if s.L < 0.93 else 0.84, s.C * 0.42 if s.L < 0.93 else 0.02, s.h
        )
        m = s.mat("bg", bg, 1, emit=0.38)

        def cyc(u, v):
            x = (u - 0.5) * 24
            t = v * 3
            if t < 1:
                return (x, -10 + t * 14, 0)
            if t < 2:
                a = (t - 1) * math.pi / 2
                return (x, 4 + 2.5 * math.sin(a), 2.5 - 2.5 * math.cos(a))
            return (x, 6.5, 2.5 + (t - 2) * 10)

        s.grid("cyc", cyc, 3, 40, m, closed_u=False)
        w = bpy.data.worlds.new("w")
        s.sc.world = w
        w.use_nodes = True
        w.node_tree.nodes["Background"].inputs[0].default_value = (1, 0.98, 0.96, 1)
        w.node_tree.nodes["Background"].inputs[1].default_value = 0.75

        def area(loc, size, power, col, at=(0, 0, 1.1)):
            l = bpy.data.lights.new("a", "AREA")
            l.size = size
            l.energy = power
            l.color = col
            o = bpy.data.objects.new("a", l)
            o.location = loc
            o.rotation_euler = (Vector(at) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
            s.sc.collection.objects.link(o)
            return o

        area((-2.6, -3.2, 4.0), 2.6, 250, (1, 0.95, 0.88))
        area((3.2, -2.4, 1.8), 3, 70, (0.92, 0.95, 1))
        rl = area((1.9, 2.0, 3.4), 1.4, 150, (1, 0.97, 0.92))
        rl.data.spread = math.radians(70)
        c = bpy.data.cameras.new("c")
        s.cam = bpy.data.objects.new("c", c)
        s.sc.collection.objects.link(s.cam)
        s.sc.camera = s.cam
        c.lens = 70
        s.frame_cam()

    def frame_cam(s, at=(0, 0, 1.27), dist=5.7, h=1.62, x=0):
        s.cam.location = (x, -dist, h)
        s.cam.rotation_euler = (Vector(at) - s.cam.location).to_track_quat("-Z", "Y").to_euler()

    # ---------- pose ----------
    def deform(s, p, q):
        """Points of the body at rest -> where pose `q` puts them: turned, squashed, leaned, flipped."""
        p = p.copy()
        z = np.clip(p[..., 2], 0, 2.4)
        k = np.clip((z - 0.35) / 1.0, 0, 1)
        k = k * k * (3 - 2 * k)
        a = q["yaw"] * k
        c, n = np.cos(a), np.sin(a)
        x = p[..., 0] * c - p[..., 1] * n
        y = p[..., 0] * n + p[..., 1] * c
        w = 1 / math.sqrt(q["sq"])
        x = x * w
        y = y * w
        z0 = p[..., 2] * q["sq"]
        b = np.clip(z0, 0, 3)
        ro = q["roll"] * (b / 2) ** 1.4
        pi = (
            q["pitch"] * (b / 2) ** 1.4
        )  # +roll leans to viewer's right, +pitch leans to the viewer
        x2 = x * np.cos(ro) + 0.9 * b * np.sin(ro)
        z1 = z0 - x * np.sin(ro) * 1.0
        y2 = y * np.cos(pi) - 0.9 * b * np.sin(pi)
        z2 = z1 + y * np.sin(pi)
        f = q.get("flip", 0)
        if f:
            c0, s0 = math.cos(f), math.sin(f)
            y3, z3 = y2, z2 - 1.0
            y2 = y3 * c0 - z3 * s0
            z2 = y3 * s0 + z3 * c0 + 1.0
        return np.stack([x2 + q["dx"], y2, z2 + q["up"]], -1)

    def rot_arm(s, P, side, q):
        up, fw, tw = q["arm" + side]
        sg = -1 if side == "L" else 1
        R = Matrix.Rotation(-sg * up, 3, "Y") @ Matrix.Rotation(-fw, 3, "X")
        R = np.array(R)
        return P @ R.T + np.array([sg * 0.74, -0.22 + tw, 0.98])

    def local(s, n, P, q):
        if n.startswith("arm"):
            return s.rot_arm(P, n[3], q)
        return P

    def frame(s, at, q):
        """The matrix that carries something sitting at `at` along with pose `q`."""
        e = 0.02
        o = np.array(at)
        pts = np.array([o, o + [e, 0, 0], o + [0, e, 0], o + [0, 0, e]])
        r = s.deform(pts, q)
        M = np.stack([(r[i] - r[0]) / e for i in (1, 2, 3)], 1)
        u, _, v = np.linalg.svd(M)
        R = u @ v
        m = Matrix.Identity(4)
        for i in range(3):
            for j in range(3):
                m[i][j] = R[i, j]
            m[i][3] = r[0, i]
        return m

    def pose(s, q, prev=None, t=0):
        """Puts the character in pose `q`; the tips of the fur trail behind the pose before it."""
        pv = prev or q
        for n, (ob, v) in s.meshes.items():
            ob.data.vertices.foreach_set("co", s.deform(s.local(n, v, q), q).ravel())
            ob.data.update()
        w = np.linspace(0, 1, K) ** 2
        for n, (o, P) in s.hair.items():
            W = s.deform(s.local(n, P, q), q)
            if prev:
                Wp = s.deform(s.local(n, P[:, :1], pv), pv)
                vel = np.clip(W[:, :1] - Wp, -0.05, 0.05)
                W = W - vel * (w * 0.9)[None, :, None]
            r = P[:, 0]
            br = np.sin(TAU * t + r[:, 0] * 3 + r[:, 2] * 2.2) * 0.006
            W[:, :, 0] += br[:, None] * w[None]
            o.data.points.foreach_set("position", W.ravel())
            o.data.update_tag()
        for (e, g, at, ao, arc), bl in zip(s.eyes, q["lids"]):
            m = s.frame(at, q)
            look = Matrix.Translation((q["look"][0], 0, q["look"][1]))
            S = Matrix.Diagonal((1 + 0.12 * (1 - bl), 1, max(0.10, bl), 1))
            e.matrix_world = m @ look @ S
            g.matrix_world = m @ look @ Matrix.Translation((0, 0, 0))
            g.hide_render = bool(bl < 0.6)
            shut = bool(bl < 0.2)
            e.hide_render = shut
            ao.hide_render = not shut
            ao.matrix_world = m @ Matrix.Translation((0, -0.055, 0))
            for i, pt in enumerate(arc.points):
                u = i / 8 - 1
                pt.co = (u * 0.085, abs(u) ** 2 * 0.03, q.get("lash", -0.04) * (u * u - 0.5), 1)
        for o, at in s.rig:
            o.matrix_world = s.frame(at, q)
        s.set_mouth(q["smile"], q.get("mw", 0.075))
        hm = (
            s.frame((0, 0.02, 1.715), q)
            @ Matrix.Translation((0, 0, q["hatup"]))
            @ Matrix.Rotation(math.radians(-7) + q["hatroll"], 4, "Y")
            @ Matrix.Rotation(math.radians(-5) + q.get("hatpitch", 0), 4, "X")
        )
        for o in s.hatobs:
            o.matrix_world = hm

    def render(s, path, fmt="PNG"):
        s.sc.render.image_settings.file_format = fmt
        s.sc.render.filepath = path
        bpy.ops.render.render(write_still=True)


# The pose at rest. A mood's frames are this with some of it changed.
REST = dict(
    yaw=0,
    sq=1,
    roll=0,
    pitch=0,
    dx=0,
    up=0,
    armL=(0.12, 0, 0),
    armR=(0.12, 0, 0),
    lids=(1, 1),
    look=(0, 0),
    smile=1,
    hatup=0,
    hatroll=0,
)
