"""Bakes any animation from build_character.ANIMATIONS that the open .blend lacks,
then saves the .blend and exports public/models/boy.glb.

Run with:  npm run model:add-animations

Use it after adding a new pose to build_character.py: unlike `model:build -- --force`,
it keeps manual edits, and actions that already exist are left untouched.
"""

import os
import sys

import bpy

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from build_character import ANIMATIONS, bake_action, check_walk_direction, reset_pose  # noqa: E402
from export_character import export_glb  # noqa: E402


def add_missing_animations():
    armature = next(obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE")
    missing = [name for name in ANIMATIONS if name not in bpy.data.actions]
    if not missing:
        print("No missing animations.")
        return

    if armature.animation_data is None:
        armature.animation_data_create()
    bpy.context.view_layer.objects.active = armature
    bpy.ops.object.mode_set(mode="POSE")
    check_walk_direction(armature)
    for name in missing:
        frames, pose_fn, step = ANIMATIONS[name]
        bake_action(armature, name, frames, pose_fn, step)
        print(f"Baked {name}")
    reset_pose(armature)
    bpy.ops.object.mode_set(mode="OBJECT")

    bpy.ops.wm.save_mainfile()
    print(f"Saved {bpy.data.filepath}")
    # Exporting right after baking reads stale, empty UV data from the meshes,
    # so start the export from the freshly saved file.
    bpy.ops.wm.revert_mainfile()


if __name__ == "__main__":
    add_missing_animations()
    export_glb()
