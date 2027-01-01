"""Builds the boy character in Blender: low-poly mesh, texture, armature and animations.

Run with:  npm run model:build            (refuses to overwrite an existing .blend)
           npm run model:build -- --force (regenerates it from scratch)

The result is saved to assets/character/boy.blend, which is the source for
manual refining in Blender, and exported to public/models/boy.glb for the game.
After editing the .blend by hand, re-export with `npm run model:export` instead
of rebuilding, or the manual changes are lost.

The texture, assets/character/boy_texture.png, is generated from the painted
sheet texture_sheet.jpg: the white background around the face, shirt and shorts
is filled in, irises are painted into the empty eye sockets, and flat color
swatches are painted over the unused hand drawings. Every mesh shares one
material that samples it, so UVs can be refined (or the PNG painted over) in
Blender without touching the rest.

Conventions (Blender space): Z is up, the character faces -Y, so its left side
is +X. Units are meters; the boy is about 1.75 tall.
"""

import math
import os
import random
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from export_character import export_glb  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
CHARACTER_DIR = os.path.join(ROOT, "assets", "character")
BLEND_PATH = os.path.join(CHARACTER_DIR, "boy.blend")
REFERENCE_PATH = os.path.join(CHARACTER_DIR, "reference.jpg")
SHEET_PATH = os.path.join(CHARACTER_DIR, "texture_sheet.jpg")
TEXTURE_PATH = os.path.join(CHARACTER_DIR, "boy_texture.png")

# Bone name -> (head, tail, parent). Names use Blender's .L/.R convention so
# X-mirror editing and pose flipping work when refining the rig. Proportions
# follow the reference: a big head on a short body.
BONES = {
    "Hips": ((0, 0, 0.46), (0, 0, 0.56), None),
    "Spine": ((0, 0, 0.56), (0, 0, 0.88), "Hips"),
    "Neck": ((0, 0, 0.88), (0, 0, 0.98), "Spine"),
    "Head": ((0, 0, 0.98), (0, 0, 1.62), "Neck"),
    "UpperArm.L": ((0.19, 0, 0.84), (0.28, 0, 0.66), "Spine"),
    "LowerArm.L": ((0.28, 0, 0.66), (0.35, 0, 0.50), "UpperArm.L"),
    "Hand.L": ((0.35, 0, 0.50), (0.39, 0, 0.41), "LowerArm.L"),
    "Thigh.L": ((0.09, 0, 0.44), (0.09, 0, 0.25), "Hips"),
    "Shin.L": ((0.09, 0, 0.25), (0.09, 0, 0.06), "Thigh.L"),
    "Foot.L": ((0.09, 0, 0.06), (0.09, -0.12, 0.02), "Shin.L"),
}
for name in [n for n in BONES if n.endswith(".L")]:
    head, tail, parent = BONES[name]
    BONES[name[:-2] + ".R"] = (
        (-head[0], head[1], head[2]),
        (-tail[0], tail[1], tail[2]),
        parent[:-2] + ".R" if parent.endswith(".L") else parent,
    )

FPS = 24
WALK_FRAMES = 24  # one full cycle (two steps)
RUN_FRAMES = 16  # one full cycle (two strides)
IDLE_FRAMES = 48
PICKUP_FRAMES = 32  # plays once: crouch, grab, stand up and look at the find


def bone_head(name):
    return Vector(BONES[name][0])


def bone_tail(name):
    return Vector(BONES[name][1])


# --- Texture ------------------------------------------------------------------------
#
# Regions of the 1024x1024 sheet, in pixels from its top-left corner.

SHEET_SIZE = 1024
FACE_RECT = (0, 100, 360, 420)  # bald face with empty eye sockets
SHIRT_FRONT_RECT = (305, 15, 580, 238)
SHIRT_BACK_RECT = (515, 212, 785, 438)
SHORTS_FRONT_RECT = (300, 435, 537, 607)
SHORTS_BACK_RECT = (538, 435, 775, 607)
EYE_SOCKETS = ((125, 228), (235, 228))
IRIS_SOURCE = ((605, 690), 25)  # center and radius of a painted iris on the sheet

# Flat color swatches painted over the hand drawings, which the model doesn't use.
SWATCH_SIZE = (50, 45)
SWATCHES = {
    "Skin": (535, 825),
    "SkinShade": (590, 825),
    "Blue": (535, 875),
    "White": (590, 875),
    "Yellow": (535, 925),
    "Green": (590, 925),
    "Hair": (535, 975),
    "Dark": (590, 975),
}


def load_sheet():
    image = bpy.data.images.load(SHEET_PATH)
    width, height = image.size
    pixels = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    return pixels.reshape(height, width, 4)[::-1].copy()  # top row first


def sample(px, x, y, radius=3):
    return px[y - radius:y + radius + 1, x - radius:x + radius + 1, :3].reshape(-1, 3).mean(axis=0)


def fill_background(px, rect, color):
    """Flood-fills the white background reachable from the rect's border with a color."""
    x0, y0, x1, y1 = rect
    region = px[y0:y1, x0:x1]
    white = region[:, :, :3].min(axis=2) > 0.95
    filled = np.zeros_like(white)
    filled[0, :], filled[-1, :], filled[:, 0], filled[:, -1] = white[0, :], white[-1, :], white[:, 0], white[:, -1]
    while True:
        grown = filled.copy()
        grown[1:, :] |= filled[:-1, :]
        grown[:-1, :] |= filled[1:, :]
        grown[:, 1:] |= filled[:, :-1]
        grown[:, :-1] |= filled[:, 1:]
        grown &= white
        if (grown == filled).all():
            break
        filled = grown
    region[filled, :3] = color


def paint_iris(px, socket):
    """Copies the sheet's painted iris, scaled down, into an empty eye socket."""
    (sx, sy), source_radius = IRIS_SOURCE
    cx, cy = socket
    # The socket is the pale area around its center (eye white, not skin).
    window = px[cy - 40:cy + 41, cx - 40:cx + 41, :3]
    pale = (window[:, :, 1] > 0.84) & (window[:, :, 2] > 0.76)
    ys, xs = np.nonzero(pale)
    cx, cy = cx - 40 + int(xs.mean()), cy - 40 + int(ys.mean())
    radius = int(0.55 * min(np.ptp(xs), np.ptp(ys)) / 2)
    cy += radius // 5  # look slightly down, toward the player

    scale = source_radius / radius
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            if dx * dx + dy * dy > radius * radius:
                continue
            x, y = cx + dx, cy + dy
            r, g, b = px[y, x, :3]
            if not (g > 0.8 and b > 0.7):
                continue  # keep the eyelid outline over the iris
            px[y, x, :3] = px[sy + round(dy * scale), sx + round(dx * scale), :3]


def build_texture():
    px = load_sheet()
    colors = {
        "Skin": (sample(px, 180, 140) + sample(px, 180, 385)) / 2,
        "SkinShade": sample(px, 55, 105),
        "Blue": np.array((0.20, 0.38, 0.72)),
        "White": np.array((0.93, 0.93, 0.92)),
        "Yellow": sample(px, 650, 330),
        "Green": sample(px, 600, 520),
        "Hair": sample(px, 835, 565),
        "Dark": np.array((0.22, 0.13, 0.09)),
    }
    fill_background(px, FACE_RECT, colors["Skin"])
    fill_background(px, SHIRT_FRONT_RECT, colors["Yellow"])
    fill_background(px, SHIRT_BACK_RECT, colors["Yellow"])
    fill_background(px, SHORTS_FRONT_RECT, colors["Green"])
    fill_background(px, SHORTS_BACK_RECT, colors["Green"])
    for socket in EYE_SOCKETS:
        paint_iris(px, socket)
    w, h = SWATCH_SIZE
    for name, (x, y) in SWATCHES.items():
        px[y:y + h, x:x + w, :3] = colors[name]

    image = bpy.data.images.new("BoyTexture", SHEET_SIZE, SHEET_SIZE)
    image.pixels.foreach_set(px[::-1].ravel())
    image.filepath_raw = TEXTURE_PATH
    image.file_format = "PNG"
    image.save()
    return image


def make_material(image):
    mat = bpy.data.materials.new("Boy")
    nodes = mat.node_tree.nodes
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.85
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = image
    texture.location = (-400, 300)
    mat.node_tree.links.new(texture.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


# --- UV mapping -----------------------------------------------------------------------
#
# Each part gets a function (position, face normal) -> sheet pixel. Painted parts
# are projected onto their region of the sheet, everything else onto a swatch.


def swatch(name):
    x, y = SWATCHES[name]
    w, h = SWATCH_SIZE
    cx, cy = x + w / 2, y + h / 2

    # Spread the UVs a little inside the swatch so faces aren't degenerate in the UV editor.
    def uv(co, normal):
        return (cx + 0.35 * w * math.sin(co.x * 13 + co.y * 7), cy + 0.35 * h * math.sin(co.z * 11 + co.y * 5))

    return uv


def front_back(front, back, fallback=None, threshold=0.0):
    """Projects faces pointing forward with `front`, backward with `back`, others with `fallback`."""

    def uv(co, normal):
        if normal.y < -threshold:
            return front(co)
        if back is not None and (normal.y > threshold or fallback is None):
            return back(co)
        return fallback(co, normal)

    return uv


def clamp(value, low, high):
    return max(low, min(high, value))


# Painted face: eye sockets at x = ±0.13, eyes at z = 1.29.
face_uv = front_back(
    lambda co: (180 + co.x * 420, clamp(228 - (co.z - 1.29) * 470, 112, 418)),
    None,
    fallback=swatch("Skin"),
    threshold=0.3,
)
# Shirt front with the toucan, and back, covering z = 0.50 (hem) to 0.94 (collar).
shirt_uv = front_back(
    lambda co: (440 + co.x * 430, clamp(232 - (co.z - 0.50) * 432, 40, 232)),
    lambda co: (650 - co.x * 430, clamp(430 - (co.z - 0.50) * 432, 238, 430)),
)
# Shorts front with the drawstring, and back with pockets, from z = 0.60 to 0.30.
shorts_uv = front_back(
    lambda co: (418 + co.x * 520, clamp(442 + (0.60 - co.z) * 527, 442, 600)),
    lambda co: (656 - co.x * 520, clamp(442 + (0.60 - co.z) * 527, 442, 600)),
)


def hair_uv(co, normal):
    # Top-down projection onto the painted strands of the big hair piece.
    return (900 + co.x * 150, 415 + co.y * 150)


def sole_uv(co, normal):
    return swatch("White" if normal.z > 0.7 else "Blue")(co, normal)


# --- Mesh building ----------------------------------------------------------------
#
# Parts are built from small primitives and tubes, each with UVs and vertex
# weights, then joined into a handful of objects (Body, Head, Hair, Shirt,
# Shorts, Sandals) so they stay easy to select and refine separately in Blender.
# Weights are either a single bone (rigid) or a function of the vertex position,
# which tubes use to blend smoothly across elbows, knees and shoulders.


class Parts:
    def __init__(self, material):
        self.material = material
        self.objects = {}  # group name -> list of objects to join

    def add(self, group, build, uv, weights, matrix=Matrix.Identity(4), jitter=0.0, seed=0):
        bm = bmesh.new()
        build(bm)
        bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts)
        if jitter:
            rng = random.Random(seed)
            for v in bm.verts:
                v.co += Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))) * jitter
        bm.normal_update()

        uv_layer = bm.loops.layers.uv.new("UVMap")
        for face in bm.faces:
            face.smooth = False  # faceted low-poly look
            for loop in face.loops:
                x, y = uv(loop.vert.co, face.normal)
                loop[uv_layer].uv = (x / SHEET_SIZE, 1 - y / SHEET_SIZE)

        mesh = bpy.data.meshes.new(group)
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(self.material)

        obj = bpy.data.objects.new(mesh.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        weight_fn = (lambda co: {weights: 1.0}) if isinstance(weights, str) else weights
        for vertex in mesh.vertices:
            for bone, weight in weight_fn(vertex.co).items():
                if weight > 0.001:
                    group_ = obj.vertex_groups.get(bone) or obj.vertex_groups.new(name=bone)
                    group_.add([vertex.index], weight, "REPLACE")
        self.objects.setdefault(group, []).append(obj)
        return obj

    def join(self, armature):
        joined = []
        for group, objects in self.objects.items():
            bpy.ops.object.select_all(action="DESELECT")
            for obj in objects:
                obj.select_set(True)
            bpy.context.view_layer.objects.active = objects[0]
            bpy.ops.object.join()
            obj = bpy.context.view_layer.objects.active
            obj.name = obj.data.name = group

            obj.parent = armature
            modifier = obj.modifiers.new("Armature", "ARMATURE")
            modifier.object = armature
            joined.append(obj)
        return joined


def ico(radius, subdivisions=1):
    return lambda bm: bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=radius)


def uv_sphere(radius, segments=8, rings=6):
    return lambda bm: bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=radius)


def cone(radius_bottom, radius_top, depth, segments=8):
    return lambda bm: bmesh.ops.create_cone(
        bm, cap_ends=True, segments=segments, radius1=radius_bottom, radius2=radius_top, depth=depth
    )


def cube(size=1.0):
    return lambda bm: bmesh.ops.create_cube(bm, size=size)


def at(location, scale=(1, 1, 1), rotation=None):
    """Matrix placing a primitive: scale first, then rotate, then move."""
    mat = Matrix.Translation(Vector(location))
    if rotation is not None:
        mat = mat @ rotation.to_matrix().to_4x4()
    return mat @ Matrix.Diagonal((*scale, 1.0))


def along(start, end):
    """Rotation and midpoint that align a Z-axis primitive from start to end."""
    start, end = Vector(start), Vector(end)
    direction = end - start
    rotation = Vector((0, 0, 1)).rotation_difference(direction.normalized())
    return (start + end) / 2, rotation, direction.length


def spike(parts, group, uv, bone, start, end, radius, segments=5, jitter=0.0, seed=0):
    middle, rotation, length = along(start, end)
    # create_cone puts radius1 at -Z, which `along` maps to the start point.
    parts.add(group, cone(radius, 0.004, length, segments), uv, bone, at(middle, rotation=rotation),
              jitter=jitter, seed=seed)


def tube(points, radii, segments=6):
    """Builds a capped tube through `points`; each radius is a number or an (x, y) ellipse.

    Rings are perpendicular to the path, with a flat face (not an edge) facing -Y
    so painted fronts and backs project cleanly.
    """
    points = [Vector(p) for p in points]

    def build(bm):
        rings = []
        for i, (point, radius) in enumerate(zip(points, radii)):
            rx, ry = radius if isinstance(radius, tuple) else (radius, radius)
            tangent = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
            u = Vector((0, 1, 0)).cross(tangent).normalized()
            v = tangent.cross(u)
            ring = []
            for k in range(segments):
                angle = 2 * math.pi * k / segments - math.pi / 2 - math.pi / segments
                ring.append(bm.verts.new(point + u * rx * math.cos(angle) + v * ry * math.sin(angle)))
            rings.append(ring)
        for a, b in zip(rings, rings[1:]):
            for k in range(segments):
                bm.faces.new((a[k], a[(k + 1) % segments], b[(k + 1) % segments], b[k]))
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    return build


def chain_weights(points, ring_weights):
    """Weights interpolated along a polyline: each point has a {bone: weight} dict."""
    points = [Vector(p) for p in points]

    def weights(co):
        best = None
        for i, (a, b) in enumerate(zip(points, points[1:])):
            segment = b - a
            t = clamp((co - a).dot(segment) / segment.length_squared, 0.0, 1.0)
            distance = (a + segment * t - co).length
            if best is None or distance < best[0]:
                best = (distance, i, t)
        _, i, t = best
        result = {}
        for bone, weight in ring_weights[i].items():
            result[bone] = result.get(bone, 0.0) + weight * (1 - t)
        for bone, weight in ring_weights[i + 1].items():
            result[bone] = result.get(bone, 0.0) + weight * t
        return result

    return weights


def blend(a, b, t=0.5):
    return {a: 1 - t, b: t}


def lerp(a, b, t):
    return Vector(a).lerp(Vector(b), t)


def jointed_tube(parts, group, uv, path, radii, ring_weights, segments=6):
    parts.add(group, tube(path, radii, segments), uv, chain_weights(path, ring_weights))


def build_body(parts):
    skin = swatch("Skin")

    # Neck, reaching up into the head so it never shows a gap.
    neck = [(0, 0, 0.84), (0, 0, 0.94), (0, 0, 1.08)]
    jointed_tube(parts, "Body", skin, neck, [0.062, 0.06, 0.058],
                 [{"Spine": 1}, blend("Spine", "Neck"), blend("Neck", "Head", 0.7)])

    for side, suffix in ((1, "L"), (-1, "R")):
        upper, lower, hand = f"UpperArm.{suffix}", f"LowerArm.{suffix}", f"Hand.{suffix}"
        shoulder, elbow, wrist = bone_head(upper), bone_head(lower), bone_head(hand)
        arm = [shoulder - (elbow - shoulder) * 0.15, lerp(shoulder, elbow, 0.7), elbow,
               lerp(elbow, wrist, 0.3), wrist]
        jointed_tube(parts, "Body", skin, arm, [0.05, 0.047, 0.045, 0.043, 0.038],
                     [blend(upper, "Spine", 0.3), {upper: 1}, blend(upper, lower), {lower: 1}, blend(lower, hand)])

        # Mitten hand with a thumb pointing forward.
        middle, rotation, _ = along(wrist, bone_tail(hand))
        parts.add("Body", uv_sphere(0.06, 8, 5), skin, hand, at(middle, (0.55, 0.9, 1.25), rotation))
        spike(parts, "Body", skin, hand, middle + Vector((-0.01 * side, -0.02, 0.02)),
              middle + Vector((-0.01 * side, -0.07, -0.02)), 0.022, 6)

        thigh, shin, foot = f"Thigh.{suffix}", f"Shin.{suffix}", f"Foot.{suffix}"
        hip, knee, ankle = bone_head(thigh), bone_head(shin), bone_head(foot)
        leg = [hip, lerp(hip, knee, 0.7), knee, lerp(knee, ankle, 0.3), ankle]
        jointed_tube(parts, "Body", skin, leg, [0.058, 0.054, 0.05, 0.048, 0.04],
                     [blend(thigh, "Hips", 0.4), {thigh: 1}, blend(thigh, shin), {shin: 1}, blend(shin, foot)])
        parts.add("Body", uv_sphere(0.06, 8, 5), skin, foot, at((0.09 * side, -0.045, 0.04), (0.75, 1.55, 0.6)))


def build_head(parts):
    def head_shape(bm):
        bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=10, radius=1.0)
        for v in bm.verts:
            if v.co.z < 0:
                v.co.x *= 1 - 0.2 * -v.co.z  # narrower jaw and a rounder chin
                v.co.y *= 1 - 0.1 * -v.co.z
            v.co.x *= 1 + 0.06 * math.exp(-((v.co.z + 0.25) / 0.3) ** 2)  # chubby cheeks

    parts.add("Head", head_shape, face_uv, "Head", at((0, 0, 1.30), (0.30, 0.28, 0.31)))
    parts.add("Head", uv_sphere(0.032, 8, 6), face_uv, "Head", at((0, -0.258, 1.215), (1.0, 0.6, 0.8)))
    for side in (1, -1):
        parts.add("Head", uv_sphere(0.06, 8, 6), swatch("Skin"), "Head", at((0.29 * side, 0.02, 1.26), (0.4, 0.75, 1.0)))
        parts.add("Head", uv_sphere(0.03, 6, 4), swatch("SkinShade"), "Head",
                  at((0.305 * side, 0.01, 1.26), (0.3, 0.6, 0.9)))


def build_hair(parts):
    """Big curly hair: a jittered shell, low-poly curls for volume and spiky tufts."""
    center = Vector((0, 0.03, 1.36))
    radii = Vector((0.35, 0.34, 0.33))

    def shell(bm):
        bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)  # 162 verts
        # Open the face up to the hairline, and the sides down to the ears; longer at the nape.
        cut = [v for v in bm.verts
               if (v.co.y < -0.35 and v.co.z < 0.30) or (v.co.y < 0.25 and v.co.z < -0.15) or v.co.z < -0.9]
        bmesh.ops.delete(bm, geom=cut, context="VERTS")
        for v in bm.verts:
            if v.co.y > 0 and v.co.z < 0.2:
                v.co.y *= 1.2  # fuller at the back, so the skull never pokes through

    parts.add("Hair", shell, hair_uv, "Head", at(center, radii), jitter=0.018, seed=7)

    def on_shell(direction, scale=0.95):
        return center + Vector(tuple(d * r * scale for d, r in zip(direction, radii)))

    rng = random.Random(3)
    curls = []
    while len(curls) < 34:
        direction = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.55, 1))).normalized()
        if direction.y < -0.3 and direction.z < 0.5:
            continue  # keep the face clear
        if direction.z < -0.15 and direction.y < 0.3:
            continue  # no curls below the ears except at the back
        curls.append(direction)
    for i, direction in enumerate(curls):
        parts.add("Hair", ico(rng.uniform(0.07, 0.1), 1), hair_uv, "Head", at(on_shell(direction), (1.0, 1.0, 0.85)),
                  jitter=0.012, seed=100 + i)

    # Short tufts sticking out all around, so the silhouette is jagged like the reference.
    for i in range(16):
        angle = 2 * math.pi * i / 16 + rng.uniform(-0.1, 0.1)
        height = rng.uniform(-0.3, 0.7)
        direction = Vector((math.sin(angle), math.cos(angle), height)).normalized()
        if direction.y < -0.2 and direction.z < 0.6:
            continue
        if direction.z < -0.1 and direction.y < 0.3:
            continue
        base = on_shell(direction, 0.92)
        tip = on_shell(direction, 1.18) + Vector((0, 0, rng.uniform(0.0, 0.06)))  # flick upward
        spike(parts, "Hair", hair_uv, "Head", base, tip, rng.uniform(0.06, 0.08), jitter=0.01, seed=200 + i)
    for x, lean in ((-0.06, -0.4), (0.02, 0.1), (0.1, 0.5)):
        base = Vector((x, 0.0, 1.62))
        spike(parts, "Hair", hair_uv, "Head", base, base + Vector((lean * 0.08, 0.02, 0.1)), 0.05, seed=300)

    # Fringe: clumps falling over the forehead, stopping above the eyebrows.
    for i, x in enumerate((-0.2, -0.1, 0.0, 0.1, 0.2)):
        base = Vector((x, -0.2 + abs(x) * 0.3, 1.56))
        tip = Vector((x * 1.15 + rng.uniform(-0.03, 0.03), -0.3 + abs(x) * 0.35, 1.44 + abs(x) * 0.2))
        spike(parts, "Hair", hair_uv, "Head", base, tip, 0.06, jitter=0.006, seed=400 + i)


def build_clothes(parts):
    yellow = swatch("Yellow")

    # T-shirt: torso from the hem up to the collar, then short sleeves.
    torso = [(0, 0, 0.50), (0, 0, 0.62), (0, 0, 0.76), (0, 0, 0.85), (0, 0, 0.91), (0, 0, 0.94)]
    jointed_tube(parts, "Shirt", shirt_uv, torso,
                 [(0.21, 0.155), (0.2, 0.15), (0.2, 0.155), (0.205, 0.15), (0.15, 0.12), (0.085, 0.08)],
                 [blend("Hips", "Spine", 0.4), blend("Spine", "Hips", 0.3), {"Spine": 1}, {"Spine": 1},
                  {"Spine": 1}, blend("Spine", "Neck", 0.3)], segments=10)
    for suffix in ("L", "R"):
        upper = f"UpperArm.{suffix}"
        shoulder, elbow = bone_head(upper), bone_tail(upper)
        sleeve = [shoulder - (elbow - shoulder) * 0.35, shoulder, lerp(shoulder, elbow, 0.5)]
        jointed_tube(parts, "Shirt", yellow, sleeve, [0.075, 0.078, 0.07],
                     [{"Spine": 1}, blend("Spine", upper, 0.6), {upper: 1}], segments=8)

    # Shorts: waist piece plus one tube per leg so the legs can swing freely.
    waist = [(0, 0, 0.44), (0, 0, 0.53), (0, 0, 0.60)]
    jointed_tube(parts, "Shorts", shorts_uv, waist, [(0.19, 0.14), (0.195, 0.145), (0.195, 0.145)],
                 [{"Hips": 1}, {"Hips": 1}, blend("Hips", "Spine", 0.3)], segments=10)
    for suffix in ("L", "R"):
        thigh = f"Thigh.{suffix}"
        hip = bone_head(thigh)
        leg = [hip + Vector((0, 0, 0.05)), hip - Vector((0, 0, 0.05)), hip - Vector((0, 0, 0.15))]
        jointed_tube(parts, "Shorts", shorts_uv, leg, [0.095, 0.098, 0.096],
                     [blend("Hips", thigh), {thigh: 1}, {thigh: 1}], segments=8)

    # Flip-flops: white-topped blue sole plus a blue V-shaped strap.
    for side, suffix in ((1, "L"), (-1, "R")):
        x, foot = 0.09 * side, f"Foot.{suffix}"
        parts.add("Sandals", cube(), sole_uv, foot, at((x, -0.045, 0.011), (0.1, 0.2, 0.022)))
        toe = Vector((x, -0.11, 0.035))
        for strap_side in (1, -1):
            spike(parts, "Sandals", swatch("Blue"), foot, toe, Vector((x + 0.045 * strap_side, -0.02, 0.05)), 0.012, 4)
        parts.add("Sandals", cube(), swatch("Blue"), foot, at(toe, (0.018, 0.018, 0.02)))


# --- Armature -----------------------------------------------------------------------


def build_armature(bones=BONES):
    data = bpy.data.armatures.new("BoyRig")
    data.display_type = "OCTAHEDRAL"
    armature = bpy.data.objects.new("BoyRig", data)
    armature.show_in_front = True
    bpy.context.scene.collection.objects.link(armature)

    bpy.context.view_layer.objects.active = armature
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (head, tail, parent) in bones.items():
        bone = data.edit_bones.new(name)
        bone.head, bone.tail = head, tail
        bone.roll = 0
        if parent:
            bone.parent = data.edit_bones[parent]
            bone.use_connect = Vector(data.edit_bones[parent].tail) == Vector(head)
    bpy.ops.object.mode_set(mode="OBJECT")
    return armature


# --- Animation ----------------------------------------------------------------------
#
# Poses are described as rotations about armature-space axes, which are then
# converted into each bone's local rest frame. Angles use the right-hand rule:
# for a bone pointing down (legs, arms), a negative X rotation swings it forward
# (-Y); for a bone pointing up (spine, head), a positive X rotation leans forward.


def to_local(armature, bone_name, axis, degrees):
    rest = armature.data.bones[bone_name].matrix_local.to_quaternion()
    world = Quaternion(axis, math.radians(degrees))
    return rest.inverted() @ world @ rest


def set_rotation(armature, bone_name, *rotations):
    """Applies (axis, degrees) rotations in order to a pose bone."""
    pose_bone = armature.pose.bones[bone_name]
    result = Quaternion()
    for axis, degrees in rotations:
        result = to_local(armature, bone_name, axis, degrees) @ result
    pose_bone.rotation_quaternion = result


def set_hips_offset(armature, offset):
    rest = armature.data.bones["Hips"].matrix_local.to_3x3()
    armature.pose.bones["Hips"].location = rest.inverted() @ Vector(offset)


def reset_pose(armature):
    for pose_bone in armature.pose.bones:
        pose_bone.rotation_mode = "QUATERNION"
        pose_bone.rotation_quaternion = Quaternion()
        pose_bone.location = Vector()


X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)


def walk_pose(armature, phase):
    """phase in [0, 2π): left leg is fully forward at π/2, right leg at 3π/2."""
    swing = math.sin(phase)
    for suffix, side_phase in (("L", phase), ("R", phase + math.pi)):
        thigh = -32 * math.sin(side_phase)  # negative = forward
        knee = 8 + 45 * max(0.0, math.cos(side_phase)) ** 1.5  # bend while the leg swings forward
        set_rotation(armature, f"Thigh.{suffix}", (X, thigh))
        set_rotation(armature, f"Shin.{suffix}", (X, knee))
        set_rotation(armature, f"Foot.{suffix}", (X, -0.85 * (thigh + knee)))  # keep the sole roughly flat

        # Arms swing opposite to the leg on the same side.
        arm = 28 * math.sin(side_phase)
        set_rotation(armature, f"UpperArm.{suffix}", (X, arm))
        set_rotation(armature, f"LowerArm.{suffix}", (X, -15 - 12 * max(0.0, -math.sin(side_phase))))
        set_rotation(armature, f"Hand.{suffix}", (X, -5))

    set_hips_offset(armature, (0, 0, 0.02 * math.cos(2 * phase)))  # lowest when the legs are apart
    set_rotation(armature, "Hips", (Z, 6 * swing))
    set_rotation(armature, "Spine", (X, 5), (Z, -9 * swing))
    set_rotation(armature, "Head", (X, -3), (Z, 4 * swing))


def run_pose(armature, phase):
    """Like walk_pose (left leg fully forward at π/2) with longer strides, high knees,
    pumping bent arms and a forward lean."""
    swing = math.sin(phase)
    for suffix, side_phase in (("L", phase), ("R", phase + math.pi)):
        thigh = -50 * math.sin(side_phase) - 10  # negative = forward; biased forward for high knees
        knee = 12 + 95 * max(0.0, math.cos(side_phase)) ** 1.2  # tuck the heel up as the leg recovers
        set_rotation(armature, f"Thigh.{suffix}", (X, thigh))
        set_rotation(armature, f"Shin.{suffix}", (X, knee))
        set_rotation(armature, f"Foot.{suffix}", (X, -0.7 * (thigh + knee)))

        arm = 45 * math.sin(side_phase)
        set_rotation(armature, f"UpperArm.{suffix}", (X, arm))
        set_rotation(armature, f"LowerArm.{suffix}", (X, -75 - 15 * max(0.0, -math.sin(side_phase))))
        set_rotation(armature, f"Hand.{suffix}", (X, -10))

    set_hips_offset(armature, (0, 0, 0.035 * math.cos(2 * phase) - 0.03))  # bounce, a little crouched
    set_rotation(armature, "Hips", (Z, 9 * swing))
    set_rotation(armature, "Spine", (X, 14), (Z, -12 * swing))
    set_rotation(armature, "Head", (X, -10), (Z, 5 * swing))


def idle_pose(armature, phase):
    breath = math.sin(phase)
    set_hips_offset(armature, (0, 0, 0.004 * breath))
    set_rotation(armature, "Spine", (X, 1.5 * breath))
    set_rotation(armature, "Head", (X, -1.0 * breath), (Y, 2 * math.sin(phase / 2)))
    for suffix, side in (("L", 1), ("R", -1)):
        set_rotation(armature, f"UpperArm.{suffix}", (Y, -3 * side * breath))
        set_rotation(armature, f"LowerArm.{suffix}", (X, -8))
        set_rotation(armature, f"Thigh.{suffix}", (X, 0))


def ease(t):
    t = clamp(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


def pickup_pose(armature, phase):
    """Squats down, reaches the ground in front with the right hand (grabbing at about
    45% of the clip), then stands up holding the find in front of the chest. The squat
    keeps the feet planted: the shin bends back twice as far as the thigh swings forward."""
    t = phase / (2 * math.pi)
    down = ease(t / 0.4) * (1 - ease((t - 0.5) / 0.3))  # 0 standing, 1 crouched at the ground
    show = ease((t - 0.55) / 0.35)  # bring the hand up to look at it

    squat = 80 * down
    for suffix in ("L", "R"):
        set_rotation(armature, f"Thigh.{suffix}", (X, -squat))
        set_rotation(armature, f"Shin.{suffix}", (X, 2 * squat))
        set_rotation(armature, f"Foot.{suffix}", (X, -squat))
    set_hips_offset(armature, (0, 0, -0.31 * down))
    set_rotation(armature, "Spine", (X, 68 * down + 4 * show))
    set_rotation(armature, "Head", (X, -10 * down + 12 * show))

    # Right arm: hanging, then reaching down past the knees, then raised in front of the chest.
    set_rotation(armature, "UpperArm.R", (X, -78 * down - 50 * show), (Y, -10 * down + 16 * show))
    set_rotation(armature, "LowerArm.R", (X, -2 * down - 85 * show))
    set_rotation(armature, "Hand.R", (X, -10 * down - 20 * show))
    # Left arm rests on the knee while crouched.
    set_rotation(armature, "UpperArm.L", (X, -45 * down))
    set_rotation(armature, "LowerArm.L", (X, -8 - 35 * down))


# Action name -> (frames per cycle, pose function, keyframe step).
ANIMATIONS = {
    "Walk": (WALK_FRAMES, walk_pose, 2),
    "Idle": (IDLE_FRAMES, idle_pose, 4),
    "Run": (RUN_FRAMES, run_pose, 2),
    "PickUp": (PICKUP_FRAMES, pickup_pose, 2),
}


def bake_action(armature, name, frames, pose_fn, step=2):
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    armature.animation_data.action = action

    for frame in range(0, frames + 1, step):
        reset_pose(armature)
        pose_fn(armature, 2 * math.pi * frame / frames)
        for pose_bone in armature.pose.bones:
            pose_bone.keyframe_insert("rotation_quaternion", frame=frame + 1, group=pose_bone.name)
        armature.pose.bones["Hips"].keyframe_insert("location", frame=frame + 1, group="Hips")

    # Store each action on its own NLA track so the glTF exporter picks it up
    # as a separate clip, and so it is easy to find in Blender's NLA editor.
    track = armature.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, 1, action)
    track.mute = True
    armature.animation_data.action = None
    return action


def check_walk_direction(armature):
    """Guards the sign conventions: with the left leg forward, its foot must be in front (-Y)."""
    reset_pose(armature)
    walk_pose(armature, math.pi / 2)
    bpy.context.view_layer.update()
    left_foot = (armature.matrix_world @ armature.pose.bones["Foot.L"].head).y
    right_foot = (armature.matrix_world @ armature.pose.bones["Foot.R"].head).y
    reset_pose(armature)
    if not left_foot < 0 < right_foot:
        raise RuntimeError(f"Walk pose swings the wrong way (left foot y={left_foot:.3f}, right foot y={right_foot:.3f})")


def build_animations(armature):
    armature.animation_data_create()
    bpy.context.view_layer.objects.active = armature
    bpy.ops.object.mode_set(mode="POSE")
    check_walk_direction(armature)
    for name, (frames, pose_fn, step) in ANIMATIONS.items():
        bake_action(armature, name, frames, pose_fn, step)
    reset_pose(armature)
    bpy.ops.object.mode_set(mode="OBJECT")

    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = 1, WALK_FRAMES + 1


# --- Reference image ------------------------------------------------------------------


def add_reference_image():
    """Shows the concept sheet behind the model, in its own collection, to guide refining."""
    if not os.path.exists(REFERENCE_PATH):
        return
    collection = bpy.data.collections.new("Reference")
    bpy.context.scene.collection.children.link(collection)

    image = bpy.data.images.load(REFERENCE_PATH)
    image.filepath = bpy.path.relpath(REFERENCE_PATH, start=CHARACTER_DIR)
    empty = bpy.data.objects.new("ReferenceSheet", None)
    empty.empty_display_type = "IMAGE"
    empty.data = image
    empty.empty_display_size = 4.0
    empty.location = (0, 1.5, 1.0)
    empty.rotation_euler = (math.radians(90), 0, 0)
    empty.hide_select = True
    empty.hide_render = True
    collection.objects.link(empty)


# --- Main ---------------------------------------------------------------------------------


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.unit_settings.system = "METRIC"
    return scene


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if os.path.exists(BLEND_PATH) and "--force" not in args:
        print(f"{BLEND_PATH} already exists. It may contain manual edits, so it was not overwritten.\n"
              "Use `npm run model:export` to re-export it, or pass --force to rebuild from scratch.")
        sys.exit(1)

    reset_scene()
    texture = build_texture()
    texture.filepath = bpy.path.relpath(TEXTURE_PATH, start=CHARACTER_DIR)

    parts = Parts(make_material(texture))
    build_body(parts)
    build_head(parts)
    build_hair(parts)
    build_clothes(parts)

    armature = build_armature()
    parts.join(armature)
    build_animations(armature)
    add_reference_image()

    os.makedirs(CHARACTER_DIR, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH, relative_remap=True)
    print(f"Saved {BLEND_PATH}")

    export_glb()


if __name__ == "__main__":
    main()
