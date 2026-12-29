"""Builds the boy character in Blender: low-poly mesh, armature and animations.

Run with:  npm run model:build            (refuses to overwrite an existing .blend)
           npm run model:build -- --force (regenerates it from scratch)

The result is saved to assets/character/boy.blend, which is the source for
manual refining in Blender, and exported to public/models/boy.glb for the game.
After editing the .blend by hand, re-export with `npm run model:export` instead
of rebuilding, or the manual changes are lost.

Conventions (Blender space): Z is up, the character faces -Y, so its left side
is +X. Units are meters; the boy is about 1.75 tall.
"""

import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Quaternion, Vector

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from export_character import export_glb  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BLEND_PATH = os.path.join(ROOT, "assets", "character", "boy.blend")
REFERENCE_PATH = os.path.join(ROOT, "assets", "character", "reference.jpg")

COLORS = {
    "Skin": (0.94, 0.70, 0.54),
    "Hair": (0.36, 0.22, 0.13),
    "Shirt": (0.96, 0.82, 0.25),
    "Shorts": (0.25, 0.55, 0.32),
    "Sandals": (0.24, 0.39, 0.72),
    "EyeWhite": (0.97, 0.97, 0.97),
    "Iris": (0.30, 0.18, 0.10),
    "Pupil": (0.03, 0.03, 0.03),
    "Mouth": (0.55, 0.17, 0.17),
    "Teeth": (0.98, 0.98, 0.95),
    "Cheek": (0.95, 0.55, 0.50),
    "ToucanBlack": (0.06, 0.06, 0.07),
    "ToucanBeak": (0.98, 0.55, 0.10),
}

# Bone name -> (head, tail, parent). Names use Blender's .L/.R convention so
# X-mirror editing and pose flipping work when refining the rig.
BONES = {
    "Hips": ((0, 0, 0.56), (0, 0, 0.68), None),
    "Spine": ((0, 0, 0.68), (0, 0, 0.96), "Hips"),
    "Neck": ((0, 0, 0.96), (0, 0, 1.04), "Spine"),
    "Head": ((0, 0, 1.04), (0, 0, 1.60), "Neck"),
    "UpperArm.L": ((0.20, 0, 0.93), (0.31, 0, 0.75), "Spine"),
    "LowerArm.L": ((0.31, 0, 0.75), (0.39, 0, 0.58), "UpperArm.L"),
    "Hand.L": ((0.39, 0, 0.58), (0.43, 0, 0.49), "LowerArm.L"),
    "Thigh.L": ((0.10, 0, 0.54), (0.10, 0, 0.30), "Hips"),
    "Shin.L": ((0.10, 0, 0.30), (0.10, 0, 0.07), "Thigh.L"),
    "Foot.L": ((0.10, 0, 0.07), (0.10, -0.13, 0.02), "Shin.L"),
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
IDLE_FRAMES = 48


# --- Scene setup ---------------------------------------------------------------


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.unit_settings.system = "METRIC"
    return scene


def make_materials():
    materials = {}
    for name, rgb in COLORS.items():
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.85
        mat.diffuse_color = (*rgb, 1.0)  # viewport solid-mode color
        materials[name] = mat
    return materials


# --- Mesh building ----------------------------------------------------------------
#
# Every part is a small primitive rigidly bound to one bone (weight 1.0). Parts
# are later joined into a handful of objects (Body, Hair, Face, Shirt, Shorts,
# Sandals) so they stay easy to select and refine separately in Blender.


class Parts:
    def __init__(self, materials):
        self.materials = materials
        self.objects = {}  # group name -> list of objects to join

    def add(self, group, material, bone, build, matrix=Matrix.Identity(4), jitter=0.0, seed=0):
        bm = bmesh.new()
        build(bm)
        bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts)
        if jitter:
            rng = random.Random(seed)
            for v in bm.verts:
                v.co += Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))) * jitter

        mesh = bpy.data.meshes.new(f"{group}_{material}_{bone}")
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(self.materials[material])

        obj = bpy.data.objects.new(mesh.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        vgroup = obj.vertex_groups.new(name=bone)
        vgroup.add(list(range(len(mesh.vertices))), 1.0, "REPLACE")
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


def limb(parts, group, material, bone, start, end, radius_start, radius_end, segments=6):
    middle, rotation, length = along(start, end)
    # create_cone puts radius1 at -Z, which `along` maps to the start point.
    parts.add(group, material, bone, cone(radius_start, radius_end, length, segments), at(middle, rotation=rotation))


def build_body(parts):
    # Head and neck.
    parts.add("Body", "Skin", "Head", ico(0.30, 2), at((0, 0, 1.32), (1.0, 0.95, 1.0)))
    for side in (1, -1):
        parts.add("Body", "Skin", "Head", uv_sphere(0.06, 6, 5), at((0.295 * side, 0.01, 1.30), (0.45, 0.8, 1.0)))
    parts.add("Body", "Skin", "Head", uv_sphere(0.032, 6, 4), at((0, -0.295, 1.27), (1.0, 0.8, 0.9)))
    parts.add("Body", "Skin", "Neck", cone(0.085, 0.08, 0.14, 6), at((0, 0, 1.01)))

    for side, suffix in ((1, "L"), (-1, "R")):
        shoulder, elbow, wrist, hand_end = (Vector(BONES[f"{b}.{suffix}"][i]) for b, i in
                                            (("UpperArm", 0), ("LowerArm", 0), ("Hand", 0), ("Hand", 1)))
        limb(parts, "Body", "Skin", f"UpperArm.{suffix}", shoulder, elbow, 0.058, 0.052)
        parts.add("Body", "Skin", f"LowerArm.{suffix}", uv_sphere(0.053, 6, 4), at(elbow))
        limb(parts, "Body", "Skin", f"LowerArm.{suffix}", elbow, wrist, 0.052, 0.046)
        middle, rotation, _ = along(wrist, hand_end)
        parts.add("Body", "Skin", f"Hand.{suffix}", uv_sphere(0.065, 6, 5), at(middle, (0.6, 0.9, 1.25), rotation))

        hip, knee, ankle = (Vector(BONES[f"{b}.{suffix}"][0]) for b in ("Thigh", "Shin", "Foot"))
        limb(parts, "Body", "Skin", f"Thigh.{suffix}", hip, knee, 0.068, 0.062)
        parts.add("Body", "Skin", f"Shin.{suffix}", uv_sphere(0.062, 6, 4), at(knee))
        limb(parts, "Body", "Skin", f"Shin.{suffix}", knee, ankle, 0.062, 0.052)
        parts.add("Body", "Skin", f"Foot.{suffix}", cube(), at((0.10 * side, -0.035, 0.045), (0.09, 0.17, 0.055)))


def build_face(parts):
    for side in (1, -1):
        x = 0.11 * side
        # Eyes are shallow discs pressed onto the face so they don't bulge out in profile.
        parts.add("Face", "EyeWhite", "Head", uv_sphere(0.075, 10, 8), at((x, -0.25, 1.34), (1.0, 0.35, 1.1)))
        parts.add("Face", "Iris", "Head", uv_sphere(0.048, 10, 6), at((x, -0.272, 1.335), (1.0, 0.25, 1.1)))
        parts.add("Face", "Pupil", "Head", uv_sphere(0.026, 8, 5), at((x, -0.282, 1.335), (1.0, 0.25, 1.1)))
        parts.add("Face", "EyeWhite", "Head", uv_sphere(0.012, 6, 4), at((x + 0.016, -0.288, 1.355), (1, 0.4, 1)))
        brow_tilt = Quaternion((0, 1, 0), math.radians(-12 * side))
        parts.add("Face", "Iris", "Head", cube(), at((x, -0.272, 1.435), (0.10, 0.025, 0.022), brow_tilt))
        parts.add("Face", "Cheek", "Head", uv_sphere(0.045, 8, 5), at((0.19 * side, -0.205, 1.235), (1, 0.3, 0.75)))

    # Big open smile with a gap-toothed top row, like the reference.
    parts.add("Face", "Mouth", "Head", uv_sphere(0.075, 10, 6), at((0, -0.255, 1.185), (1.0, 0.3, 0.55)))
    for side in (1, -1):
        parts.add("Face", "Teeth", "Head", cube(), at((0.022 * side, -0.274, 1.212), (0.035, 0.01, 0.022)))


def build_hair(parts):
    """Curly, voluminous hair: a jittered shell plus clusters of low-poly curls."""
    center = Vector((0, 0.025, 1.36))

    def shell(bm):
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.335)
        # Cut away the face, and the lower sides more at the front than at the nape.
        cut = [v for v in bm.verts
               if (v.co.y < -0.10 and v.co.z < 0.03) or v.co.z < (-0.16 if v.co.y < 0.1 else -0.26)]
        bmesh.ops.delete(bm, geom=cut, context="VERTS")

    parts.add("Hair", "Hair", "Head", shell, at(center, (1.08, 1.02, 0.98)), jitter=0.02, seed=7)

    rng = random.Random(3)
    curls = []
    while len(curls) < 38:
        direction = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.45, 1))).normalized()
        if direction.y < -0.3 and direction.z < 0.45:
            continue  # keep the face clear
        if direction.z < -0.1 and direction.y < 0.2:
            continue  # no curls below the ears except at the back
        curls.append(direction)

    # Bangs falling over the top of the forehead.
    for x in (-0.45, -0.22, 0.0, 0.22, 0.45):
        curls.append(Vector((x, -0.8, 0.55)).normalized())

    for i, direction in enumerate(curls):
        radius = rng.uniform(0.07, 0.10)
        parts.add("Hair", "Hair", "Head", ico(radius, 1), at(center + direction * 0.31, (1.0, 1.0, 0.85)),
                  jitter=0.012, seed=100 + i)


def build_clothes(parts):
    front_face = Quaternion((0, 0, 1), math.radians(22.5))  # put a flat face, not an edge, at the front

    # T-shirt with short sleeves.
    parts.add("Shirt", "Shirt", "Spine", cone(0.20, 0.175, 0.36, 8), at((0, 0, 0.80), (1, 0.75, 1), front_face))
    parts.add("Shirt", "Shirt", "Spine", uv_sphere(0.17, 8, 6), at((0, 0, 0.95), (1.15, 0.8, 0.45)))
    for suffix in ("L", "R"):
        shoulder, elbow = Vector(BONES[f"UpperArm.{suffix}"][0]), Vector(BONES[f"UpperArm.{suffix}"][1])
        limb(parts, "Shirt", "Shirt", f"UpperArm.{suffix}", shoulder - (elbow - shoulder) * 0.15,
             shoulder + (elbow - shoulder) * 0.55, 0.08, 0.072, 8)

    # Toucan print on the chest.
    parts.add("Shirt", "ToucanBlack", "Spine", uv_sphere(0.05, 8, 6), at((0.02, -0.132, 0.80), (0.75, 0.15, 1.2)))
    parts.add("Shirt", "Teeth", "Spine", uv_sphere(0.025, 8, 5), at((0.005, -0.139, 0.83), (1, 0.15, 1.1)))
    beak = Quaternion((0, 1, 0), math.radians(-100))
    parts.add("Shirt", "ToucanBeak", "Spine", cone(0.022, 0.004, 0.08, 6), at((-0.035, -0.138, 0.865), (1, 0.35, 1), beak))
    parts.add("Shirt", "ToucanBlack", "Spine", cube(), at((0.045, -0.134, 0.73), (0.03, 0.01, 0.07)))

    # Shorts: waist piece plus one tube per leg so the legs can swing freely.
    parts.add("Shorts", "Shorts", "Hips", cone(0.20, 0.19, 0.16, 8), at((0, 0, 0.60), (1, 0.75, 1), front_face))
    for suffix in ("L", "R"):
        hip = Vector(BONES[f"Thigh.{suffix}"][0])
        limb(parts, "Shorts", "Shorts", f"Thigh.{suffix}", hip + Vector((0, 0, 0.04)), hip - Vector((0, 0, 0.14)),
             0.098, 0.092, 8)

    # Flip-flops: sole plus a V-shaped strap.
    for side, suffix in ((1, "L"), (-1, "R")):
        x = 0.10 * side
        parts.add("Sandals", "Sandals", f"Foot.{suffix}", cube(), at((x, -0.04, 0.012), (0.10, 0.21, 0.022)))
        for strap_side in (1, -1):
            tilt = Quaternion((0, 0, 1), math.radians(35 * strap_side))
            parts.add("Sandals", "Sandals", f"Foot.{suffix}", cube(),
                      at((x + 0.025 * strap_side, -0.07, 0.07), (0.012, 0.07, 0.012), tilt))


# --- Armature -----------------------------------------------------------------------


def build_armature():
    data = bpy.data.armatures.new("BoyRig")
    data.display_type = "OCTAHEDRAL"
    armature = bpy.data.objects.new("BoyRig", data)
    armature.show_in_front = True
    bpy.context.scene.collection.objects.link(armature)

    bpy.context.view_layer.objects.active = armature
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (head, tail, parent) in BONES.items():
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

    set_hips_offset(armature, (0, 0, 0.025 * math.cos(2 * phase)))  # lowest when the legs are apart
    set_rotation(armature, "Hips", (Z, 6 * swing))
    set_rotation(armature, "Spine", (X, 5), (Z, -9 * swing))
    set_rotation(armature, "Head", (X, -3), (Z, 4 * swing))


def idle_pose(armature, phase):
    breath = math.sin(phase)
    set_hips_offset(armature, (0, 0, 0.004 * breath))
    set_rotation(armature, "Spine", (X, 1.5 * breath))
    set_rotation(armature, "Head", (X, -1.0 * breath), (Y, 2 * math.sin(phase / 2)))
    for suffix, side in (("L", 1), ("R", -1)):
        set_rotation(armature, f"UpperArm.{suffix}", (Y, -3 * side * breath))
        set_rotation(armature, f"LowerArm.{suffix}", (X, -8))
        set_rotation(armature, f"Thigh.{suffix}", (X, 0))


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
    bake_action(armature, "Walk", WALK_FRAMES, walk_pose)
    bake_action(armature, "Idle", IDLE_FRAMES, idle_pose, step=4)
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
    image.filepath = bpy.path.relpath(REFERENCE_PATH, start=os.path.dirname(BLEND_PATH))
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


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if os.path.exists(BLEND_PATH) and "--force" not in args:
        print(f"{BLEND_PATH} already exists. It may contain manual edits, so it was not overwritten.\n"
              "Use `npm run model:export` to re-export it, or pass --force to rebuild from scratch.")
        sys.exit(1)

    reset_scene()
    materials = make_materials()

    parts = Parts(materials)
    build_body(parts)
    build_face(parts)
    build_hair(parts)
    build_clothes(parts)

    armature = build_armature()
    parts.join(armature)
    build_animations(armature)
    add_reference_image()

    os.makedirs(os.path.dirname(BLEND_PATH), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH, relative_remap=True)
    print(f"Saved {BLEND_PATH}")

    export_glb()


main()
