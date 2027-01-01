"""Builds the boy character from a generated mesh: rig, plain colors, face and toucan.

Run with:  npm run model:import            (refuses to overwrite an existing .blend)
           npm run model:import -- --force (rebuilds assets/character/boy.blend)

The source, assets/character/boy-new.blend, holds a single textured mesh made by
an AI tool from the reference renders (reference_front.png, reference_side.png).
Its shape is good, but it isn't ready for the game: it faces +X, is one unit
tall, its vertices are split along UV seams, and its texture is a fragmented
atlas with a garbled toucan. This script:

  - welds the seams, turns it to face -Y and scales it to 1.75 m with the feet at z = 0;
  - classifies each face by the color under it in the AI texture (skin, hair,
    shirt, shorts, sandals) and splits the mesh into Body, Head, Hair, Shirt,
    Shorts and Sandals objects;
  - paints plain colors: every face samples a flat swatch of a new, small
    texture, except the front of the face (eyes, brows, mouth), which is baked
    from the AI texture, and the toucan on the shirt, taken from texture_sheet.jpg;
  - fits the armature to the mesh's proportions, skins it with automatic weights
    (the head and hair follow the Head bone rigidly) and bakes the animations
    defined in build_character.py.

The result is saved to assets/character/boy.blend, the source for manual
refining, and exported to public/models/boy.glb.
"""

import colorsys
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from build_character import (  # noqa: E402
    BLEND_PATH, CHARACTER_DIR, FPS, TEXTURE_PATH, build_animations, build_armature, load_sheet, make_material,
)
from export_character import export_glb  # noqa: E402

SOURCE_PATH = os.path.join(CHARACTER_DIR, "boy-new.blend")
REFERENCES = (("ReferenceFront", "reference_front.png", (0, 1.2, 0.875), 0),
              ("ReferenceSide", "reference_side.png", (-1.2, 0, 0.875), -90))
HEIGHT = 1.75

# Joints measured on the scaled mesh (Blender space: Z up, facing -Y, left is +X).
# Same names, parents and rest directions as build_character.BONES, so its poses apply.
BONES = {
    "Hips": ((0, 0, 0.48), (0, 0, 0.60), None),
    "Spine": ((0, 0, 0.60), (0, 0, 0.95), "Hips"),
    "Neck": ((0, 0, 0.95), (0, 0, 1.05), "Spine"),
    "Head": ((0, 0, 1.05), (0, 0, 1.70), "Neck"),
    "UpperArm.L": ((0.19, 0, 0.92), (0.30, 0, 0.75), "Spine"),
    "LowerArm.L": ((0.30, 0, 0.75), (0.375, 0, 0.645), "UpperArm.L"),
    "Hand.L": ((0.375, 0, 0.645), (0.45, 0, 0.52), "LowerArm.L"),
    "Thigh.L": ((0.105, 0, 0.46), (0.105, 0, 0.26), "Hips"),
    "Shin.L": ((0.105, 0, 0.26), (0.105, 0, 0.08), "Thigh.L"),
    "Foot.L": ((0.105, 0, 0.08), (0.105, -0.12, 0.02), "Shin.L"),
}
for _name in [n for n in BONES if n.endswith(".L")]:
    _head, _tail, _parent = BONES[_name]
    BONES[_name[:-2] + ".R"] = ((-_head[0], _head[1], _head[2]), (-_tail[0], _tail[1], _tail[2]),
                                _parent[:-2] + ".R" if _parent.endswith(".L") else _parent)

NECK_TOP = 1.02  # above this everything is head: it follows the Head bone rigidly
CHIN = 1.0  # skin above it belongs to the Head object, below it to Body
SOLE_STRIPE = (0.008, 0.03)  # height range of the white stripe around the flip-flop soles
HAIR_VALUE = 0.62  # on the head, darker faces are hair (even its highlights); lit skin is brighter
EAR_HAIR_VALUE = 0.42  # the ears are shaded, so only really dark faces there are hair
EARS = (0.26, 1.08, 1.36, -0.1, 0.14)  # min |x|, z range and y range around the ears
# Eyes, nose and mouth: always head skin with the baked face texture, whatever their color.
FACE_FEATURES = (-0.21, 0.21, 1.08, 1.43)  # x and z range of front-facing faces
JAW = 1.05  # the neck below it has plain skin, the face texture has bits of the collar there
FACE_TOP = 1.5  # front-facing faces below this (fringe included) show the baked face texture
NOSE_BOTTOM = 1.19  # below it, brown in the face texture is a smudge, not eyebrows or hair
MOUTH = ((0.04, 1.12), (0.175, 0.058))  # center and radii (x, z) of the open mouth, kept as painted

# --- Texture layout ----------------------------------------------------------------
#
# 1024x1024, in pixels from the top-left corner: the face on the left, the
# toucan on the right, flat swatches along the bottom.

TEXTURE_SIZE = 1024
FACE_RECT = (0, 0, 512, 512)
FACE_SCALE = 760  # pixels per meter, front projection centered on FACE_CENTER
FACE_CENTER = (0.0, 1.33)

# Toucan from texture_sheet.jpg's shirt front: the sheet region, where it goes in
# the texture (scaled up), and where the bird sits on the chest.
TOUCAN_SHEET_RECT = (376, 72, 500, 204)
TOUCAN_SHEET_BIRD = (388, 490)  # x range of the bird; the rest of the rect is painted plain yellow
TOUCAN_SHEET_CENTER = (437, 140)
TOUCAN_PLACE = (540, 40)
TOUCAN_UPSCALE = 3
TOUCAN_METERS_PER_PIXEL = 0.23 / 91  # the bird, 91 pixels wide on the sheet, is 23 cm wide on the shirt
TOUCAN_CHEST_CENTER = (0.0, 0.795)
TOUCAN_ZONE = (-0.17, 0.17, 0.64, 0.95)  # x and z range of shirt faces that show it

SWATCH_SIZE = 96
# sRGB colors matched to the reference renders.
PALETTE = {
    "Skin": (236, 160, 112),
    "SkinShade": (208, 128, 88),
    "Hair": (104, 60, 32),
    "Yellow": (244, 209, 70),
    "Green": (78, 146, 84),
    "Blue": (38, 86, 186),
    "White": (238, 238, 236),
    "Dark": (48, 28, 18),
}
SWATCHES = {name: (32 + 120 * i, 880) for i, name in enumerate(PALETTE)}

# Class of each face -> (object it goes into, swatch it's painted with).
CLASSES = {
    "hair": ("Hair", "Hair"),
    "head": ("Head", "Skin"),
    "skin": ("Body", "Skin"),
    "shirt": ("Shirt", "Yellow"),
    "shorts": ("Shorts", "Green"),
    "sole": ("Sandals", "White"),
    "strap": ("Sandals", "Blue"),
}


# --- Import -----------------------------------------------------------------------


def import_source():
    """Appends the generated mesh and its texture, welded and placed in game space."""
    with bpy.data.libraries.load(SOURCE_PATH) as (data_from, data_to):
        data_to.objects = [name for name in data_from.objects]
    source = next(obj for obj in data_to.objects if obj is not None and obj.type == "MESH")
    image = next(node.image for node in source.active_material.node_tree.nodes if node.type == "TEX_IMAGE")

    mesh = source.data.copy()
    mesh.transform(source.matrix_world)
    mesh.uv_layers.active.name = "AI"  # kept for baking the face; the game gets a new UVMap
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bpy.data.meshes.remove(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)  # vertices were split along UV seams

    # Face -Y instead of +X, 1.75 m tall, feet on the ground, hips over the origin.
    bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(-math.pi / 2, 3, "Z"))
    low = min(v.co.z for v in bm.verts)
    scale = HEIGHT / (max(v.co.z for v in bm.verts) - low)
    bmesh.ops.transform(bm, verts=bm.verts, matrix=Matrix.Diagonal((scale,) * 3 + (1,)) @ Matrix.Translation((0, 0, -low)))
    hips = [v.co for v in bm.verts if 0.45 < v.co.z < 0.6]
    center = sum(hips, Vector()) / len(hips)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(-center.x, -center.y, 0))

    for obj in data_to.objects:
        if obj is not None:
            bpy.data.objects.remove(obj)
    return bm, image


def image_pixels(image):
    width, height = image.size
    px = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    return px.reshape(height, width, 4)


# --- Classification -----------------------------------------------------------------


def face_color(face, uv_layer, px):
    """Median sRGB color of the AI texture over a face, sampled at a few inner points."""
    height, width = px.shape[:2]
    uvs = [loop[uv_layer].uv for loop in face.loops]
    samples = []
    for weights in ((1 / 3, 1 / 3, 1 / 3), (0.6, 0.2, 0.2), (0.2, 0.6, 0.2), (0.2, 0.2, 0.6)):
        u = sum(uv.x * w for uv, w in zip(uvs, weights))
        v = sum(uv.y * w for uv, w in zip(uvs, weights))
        samples.append(px[min(height - 1, int(v * height)), min(width - 1, int(u * width)), :3])
    return np.median(samples, axis=0)


def color_class(color, center):
    """Class from the color and the position; None when the color doesn't fit there."""
    z = center.z
    hue, saturation, value = colorsys.rgb_to_hsv(*color)
    hue *= 360
    if z < 0.12:
        if 180 < hue < 260 and saturation > 0.3:
            return "strap"
        if saturation < 0.25 and value > 0.6:
            return "sole"
    if 40 < hue < 75 and saturation > 0.45 and value > 0.5:
        return "shirt"
    if 80 < hue < 175 and saturation > 0.2:
        return "shorts"
    if (hue < 45 or hue > 330) and saturation > 0.25:
        if z > CHIN:
            return "hair" if value < hair_value(center) and can_have_hair(center) else "head"
        return "skin" if value >= 0.42 else None
    return None  # white, black or gray: eyes, teeth and the toucan are settled by neighbors


def hair_value(center):
    min_x, z0, z1, y0, y1 = EARS
    near_ear = abs(center.x) > min_x and z0 < center.z < z1 and y0 < center.y < y1
    return EAR_HAIR_VALUE if near_ear else HAIR_VALUE


def can_have_hair(center):
    """Hair covers the top and the back; dark faces low on the front are shaded skin (chin, jaw)."""
    return center.z > 1.2 or center.y > 0.08


def classify(bm, px):
    uv_layer = bm.loops.layers.uv.active
    classes = {face: color_class(face_color(face, uv_layer, px), face.calc_center_median()) for face in bm.faces}

    def neighbors(face):
        return [other for edge in face.edges for other in edge.link_faces if other is not face]

    # Fill in faces without a class from their neighbors, then clear out specks
    # (single faces unlike their surroundings, such as eyebrows among the skin).
    for _ in range(50):
        missing = [face for face in bm.faces if classes[face] is None]
        if not missing:
            break
        for face in missing:
            known = [classes[n] for n in neighbors(face) if classes[n] is not None]
            if known:
                classes[face] = max(set(known), key=known.count)
    for _ in range(2):
        updates = {}
        for face in bm.faces:
            around = [classes[n] for n in neighbors(face)]
            best = max(set(around), key=around.count)
            if best != classes[face] and around.count(best) >= 2:
                updates[face] = best
        classes.update(updates)
    for face in bm.faces:
        if is_face_feature(face) or (classes[face] == "hair" and not can_have_hair(face.calc_center_median())):
            classes[face] = "head"
    # Whatever is still unknown (an isolated pocket) is skin.
    return {face: cls or ("head" if face.calc_center_median().z > CHIN else "skin") for face, cls in classes.items()}


def is_face_feature(face):
    center = face.calc_center_median()
    x0, x1, z0, z1 = FACE_FEATURES
    return face.normal.y < -0.1 and x0 < center.x < x1 and z0 < center.z < z1  # lenient: inside the mouth


# --- UVs and texture ----------------------------------------------------------------


def swatch_uv(name, co):
    """A point inside a swatch, spread a little so faces aren't degenerate in the UV editor."""
    x, y = SWATCHES[name]
    cx, cy = x + SWATCH_SIZE / 2, y + SWATCH_SIZE / 2
    spread = 0.3 * SWATCH_SIZE
    return cx + spread * math.sin(co.x * 13 + co.y * 7), cy + spread * math.sin(co.z * 11 + co.y * 5)


def face_uv(co):
    x0, y0, x1, y1 = FACE_RECT
    return ((x0 + x1) / 2 + (co.x - FACE_CENTER[0]) * FACE_SCALE,
            (y0 + y1) / 2 - (co.z - FACE_CENTER[1]) * FACE_SCALE)


def toucan_uv(co):
    x0, y0, x1, y1 = TOUCAN_SHEET_RECT
    sx = TOUCAN_SHEET_CENTER[0] + (co.x - TOUCAN_CHEST_CENTER[0]) / TOUCAN_METERS_PER_PIXEL
    sy = TOUCAN_SHEET_CENTER[1] - (co.z - TOUCAN_CHEST_CENTER[1]) / TOUCAN_METERS_PER_PIXEL
    # Faces reaching past the sheet region are clamped onto its plain yellow border.
    sx, sy = min(max(sx, x0 + 2), x1 - 2), min(max(sy, y0 + 2), y1 - 2)
    return TOUCAN_PLACE[0] + (sx - x0) * TOUCAN_UPSCALE, TOUCAN_PLACE[1] + (sy - y0) * TOUCAN_UPSCALE


def is_face_front(face, cls):
    center, normal = face.calc_center_median(), face.normal
    return (cls in ("head", "hair") and normal.y < -0.3 and abs(center.x) < 0.25 and JAW < center.z < FACE_TOP
            or is_face_feature(face))


def shows_toucan(face, cls):
    center = face.calc_center_median()
    x0, x1, z0, z1 = TOUCAN_ZONE
    return cls == "shirt" and face.normal.y < -0.4 and x0 < center.x < x1 and z0 < center.z < z1


def assign_uvs(bm, classes):
    """Adds the game's UVMap (the AI's UVs stay as "AI" for baking the face); returns the
    faces showing the baked face texture."""
    uv_layer = bm.loops.layers.uv.new("UVMap")
    face_faces = []
    for face in bm.faces:
        cls = classes[face]
        if is_face_front(face, cls):
            uv = face_uv
            face_faces.append(face)
        elif shows_toucan(face, cls):
            uv = toucan_uv
        else:
            name = CLASSES[cls][1]
            center = face.calc_center_median()
            if cls == "head" and abs(center.x) > 0.27 and abs(face.normal.x) > 0.5:
                name = "SkinShade" if face.normal.y > 0.2 else "Skin"  # inner ears
            if cls in ("sole", "strap") and abs(face.normal.z) < 0.6 and SOLE_STRIPE[0] < center.z < SOLE_STRIPE[1]:
                name = "White"  # the stripe around the flip-flop's sole
            uv = (lambda n: lambda co: swatch_uv(n, co))(name)
        for loop in face.loops:
            x, y = uv(loop.vert.co)
            loop[uv_layer].uv = (x / TEXTURE_SIZE, 1 - y / TEXTURE_SIZE)
    return face_faces


def bake_face(bm, face_faces, ai_image):
    """Bakes the AI texture of the face's front onto its projected UVs, with Cycles."""
    copy = bm.copy()
    keep = {face.index for face in face_faces}
    bmesh.ops.delete(copy, geom=[f for f in copy.faces if f.index not in keep], context="FACES")
    mesh = bpy.data.meshes.new("FaceBake")
    copy.to_mesh(mesh)
    copy.free()
    mesh.uv_layers.active = mesh.uv_layers["UVMap"]
    obj = bpy.data.objects.new("FaceBake", mesh)
    bpy.context.scene.collection.objects.link(obj)

    target = bpy.data.images.new("FaceBake", TEXTURE_SIZE, TEXTURE_SIZE)
    mat = bpy.data.materials.new("FaceBake")
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    uv_node = nodes.new("ShaderNodeUVMap")
    uv_node.uv_map = "AI"
    source = nodes.new("ShaderNodeTexImage")
    source.image = ai_image
    emission = nodes.new("ShaderNodeEmission")
    output = nodes.new("ShaderNodeOutputMaterial")
    links.new(uv_node.outputs["UV"], source.inputs["Vector"])
    links.new(source.outputs["Color"], emission.inputs["Color"])
    links.new(emission.outputs["Emission"], output.inputs["Surface"])
    bake_target = nodes.new("ShaderNodeTexImage")
    bake_target.image = target
    nodes.active = bake_target
    mesh.materials.append(mat)

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 1
    scene.cycles.device = "CPU"
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.bake(type="EMIT", margin=24, use_clear=True)

    pixels = image_pixels(target)[::-1].copy()  # top row first
    bpy.data.objects.remove(obj)
    bpy.data.meshes.remove(mesh)
    bpy.data.materials.remove(mat)
    bpy.data.images.remove(target)
    return pixels


def clean_face(face):
    """Repaints the hair-brown smudges the AI texture has around the mouth and jaw, and the
    shirt's yellow under the chin, with the average skin around them. Brows and the fringe,
    above the nose, are kept. Texels the bake didn't reach (black) become skin too, since
    faces seen edge-on sample right next to them."""
    face = face.copy()
    unbaked = face.max(axis=2) < 0.01
    top = int((FACE_RECT[1] + FACE_RECT[3]) / 2 - (NOSE_BOTTOM - FACE_CENTER[1]) * FACE_SCALE)
    lower = face[top:]
    high, low = lower.max(axis=2), lower.min(axis=2)
    saturation = (high - low) / np.maximum(high, 1e-6)
    r, g, b = lower[:, :, 0], lower[:, :, 1], lower[:, :, 2]
    # Brown: red over green over blue (orange hue), fairly dark; the mouth's reds have g close to b.
    brown = (r > g) & (g > b) & (g - b > 0.35 * (r - b)) & (high < 0.6) & (saturation > 0.35)
    yellow = (g > 0.75 * r) & (b < 0.6 * g) & (high > 0.5)
    skin = (high > 0.75) & (saturation > 0.3) & (saturation < 0.6) & (r > g) & (g > b)
    skin_color = np.median(lower[skin], axis=0)
    for _ in range(2):  # grow over the smudges' soft edges
        grown = brown.copy()
        grown[1:] |= brown[:-1]
        grown[:-1] |= brown[1:]
        grown[:, 1:] |= brown[:, :-1]
        grown[:, :-1] |= brown[:, 1:]
        brown = grown
    (mx, mz), (rx, rz) = MOUTH
    u0, v0 = face_uv(Vector((mx, 0, mz)))
    vs, us = np.mgrid[top:face.shape[0], 0:face.shape[1]]
    in_mouth = ((us - u0) / (rx * FACE_SCALE)) ** 2 + ((vs - v0) / (rz * FACE_SCALE)) ** 2 < 1
    lower[(brown | yellow) & ~in_mouth] = skin_color
    face[unbaked] = skin_color
    return face


def build_texture(face_pixels):
    px = np.ones((TEXTURE_SIZE, TEXTURE_SIZE, 4), dtype=np.float32)
    yellow = np.array(PALETTE["Yellow"]) / 255
    px[:, :, :3] = np.array(PALETTE["Skin"]) / 255

    x0, y0, x1, y1 = FACE_RECT
    px[y0:y1, x0:x1, :3] = clean_face(face_pixels[y0:y1, x0:x1, :3])

    # Toucan: recolor the sheet's shirt yellow to the swatch yellow, then scale it up.
    sheet = load_sheet()
    sx0, sy0, sx1, sy1 = TOUCAN_SHEET_RECT
    bird = sheet[sy0:sy1, sx0:sx1, :3].copy()
    is_yellow = (bird[:, :, 0] > 0.75) & (bird[:, :, 1] > 0.6) & (bird[:, :, 2] < 0.6)
    bird[is_yellow] = yellow
    bird[:, :TOUCAN_SHEET_BIRD[0] - sx0] = yellow  # bits of the shirt's outline
    bird[:, TOUCAN_SHEET_BIRD[1] - sx0:] = yellow
    bird = np.repeat(np.repeat(bird, TOUCAN_UPSCALE, axis=0), TOUCAN_UPSCALE, axis=1)
    tx, ty = TOUCAN_PLACE
    px[ty:ty + bird.shape[0], tx:tx + bird.shape[1], :3] = bird

    for name, (x, y) in SWATCHES.items():
        px[y:y + SWATCH_SIZE, x:x + SWATCH_SIZE, :3] = np.array(PALETTE[name]) / 255

    image = bpy.data.images.new("BoyTexture", TEXTURE_SIZE, TEXTURE_SIZE)
    image.pixels.foreach_set(px[::-1].ravel())
    image.filepath_raw = TEXTURE_PATH
    image.file_format = "PNG"
    image.save()
    image.filepath = bpy.path.relpath(TEXTURE_PATH, start=CHARACTER_DIR)
    return image


# --- Objects and rig --------------------------------------------------------------


def build_objects(bm, classes, material):
    """Splits the mesh by class into named objects, all sharing one material."""
    groups = {}
    for face in bm.faces:
        groups.setdefault(CLASSES[classes[face]][0], set()).add(face.index)
    objects = []
    for name in ("Body", "Head", "Hair", "Shirt", "Shorts", "Sandals"):
        part = bm.copy()
        bmesh.ops.delete(part, geom=[f for f in part.faces if f.index not in groups.get(name, ())], context="FACES")
        bmesh.ops.delete(part, geom=[v for v in part.verts if not v.link_faces], context="VERTS")
        part.loops.layers.uv.remove(part.loops.layers.uv["AI"])
        for face in part.faces:
            face.smooth = False  # faceted low-poly look
        mesh = bpy.data.meshes.new(name)
        part.to_mesh(mesh)
        part.free()
        mesh.materials.append(material)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        objects.append(obj)
    return objects


def skin(objects, armature):
    """Automatic weights, then the head (and hair) made rigid on the Head bone."""
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    armature.select_set(True)
    bpy.context.view_layer.objects.active = armature
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")

    for obj in objects:
        groups = {group.index: group for group in obj.vertex_groups}
        head = obj.vertex_groups.get("Head") or obj.vertex_groups.new(name="Head")
        neck = obj.vertex_groups.get("Neck") or obj.vertex_groups.new(name="Neck")
        for vertex in obj.data.vertices:
            z = vertex.co.z
            if z < CHIN - 0.08:
                continue
            for element in list(vertex.groups):
                groups[element.group].remove([vertex.index])
            t = min(max((z - (CHIN - 0.08)) / (NECK_TOP - (CHIN - 0.08)), 0.0), 1.0)
            head.add([vertex.index], t, "REPLACE")
            if t < 1:
                neck.add([vertex.index], 1 - t, "REPLACE")
        for group in list(obj.vertex_groups):
            if not any(group.index == e.group for v in obj.data.vertices for e in v.groups):
                obj.vertex_groups.remove(group)


def add_references():
    """Shows the reference renders around the model, in a collection the export skips."""
    collection = bpy.data.collections.new("Reference")
    bpy.context.scene.collection.children.link(collection)
    for name, filename, location, turn in REFERENCES:
        path = os.path.join(CHARACTER_DIR, filename)
        if not os.path.exists(path):
            continue
        image = bpy.data.images.load(path)
        image.filepath = bpy.path.relpath(path, start=CHARACTER_DIR)
        empty = bpy.data.objects.new(name, None)
        empty.empty_display_type = "IMAGE"
        empty.data = image
        empty.empty_display_size = 2.35  # the boy fills about three quarters of the image height
        empty.location = location
        empty.rotation_euler = (math.radians(90), 0, math.radians(turn))
        empty.hide_select = True
        empty.hide_render = True
        collection.objects.link(empty)


# --- Main ---------------------------------------------------------------------------------


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if os.path.exists(BLEND_PATH) and "--force" not in args:
        print(f"{BLEND_PATH} already exists. It may contain manual edits, so it was not overwritten.\n"
              "Use `npm run model:export` to re-export it, or pass --force to rebuild it from the generated mesh.")
        sys.exit(1)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.unit_settings.system = "METRIC"

    bm, ai_image = import_source()
    bm.normal_update()
    classes = classify(bm, image_pixels(ai_image))
    bm.faces.ensure_lookup_table()
    face_faces = assign_uvs(bm, classes)
    texture = build_texture(bake_face(bm, face_faces, ai_image))

    objects = build_objects(bm, classes, make_material(texture))
    bm.free()
    bpy.data.images.remove(ai_image)

    armature = build_armature(BONES)
    skin(objects, armature)
    build_animations(armature)
    add_references()

    bpy.data.orphans_purge(do_recursive=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH, relative_remap=True)
    print(f"Saved {BLEND_PATH}")
    export_glb()


if __name__ == "__main__":
    main()
