"""Exports the character from the open .blend to public/models/boy.glb.

Run with:  npm run model:export

Use it after refining assets/character/boy.blend by hand. Everything except the
Reference collection is exported, and every action becomes an animation clip
named after it (the game looks for "Walk" and "Idle").
"""

import os

import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
GLB_PATH = os.path.join(ROOT, "public", "models", "boy.glb")


def export_glb():
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")

    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.context.scene.objects:
        in_reference = any(c.name == "Reference" for c in obj.users_collection)
        if obj.type in {"ARMATURE", "MESH"} and not in_reference:
            obj.hide_set(False)
            obj.select_set(True)

    os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,  # keep the armature modifier live so the mesh stays skinned
        export_skins=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
        export_materials="EXPORT",
        export_image_format="JPEG",  # the texture is stored as PNG for editing; JPEG keeps the GLB small
        export_jpeg_quality=90,
    )
    print(f"Exported {GLB_PATH}")


if __name__ == "__main__":
    export_glb()
