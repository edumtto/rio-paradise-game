/// <reference types="node" />
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";

// Checks the exported model the game loads, so a bad Blender export is caught
// by `npm run check` instead of in the browser.

let gltf: GLTF;

beforeAll(async () => {
  const file = readFileSync(new URL("../../public/models/boy.glb", import.meta.url));
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  // Node can't decode images, so textures load as empty placeholders.
  const loader = new GLTFLoader().register(() => ({
    name: "stub_textures",
    loadTexture: () => Promise.resolve(new THREE.Texture()),
  }));
  gltf = await loader.parseAsync(buffer, "");
});

describe("boy.glb", () => {
  it("has the Walk, Run and Idle animations the game plays", () => {
    const names = gltf.animations.map((clip) => clip.name);

    expect(names).toContain("Walk");
    expect(names).toContain("Run");
    expect(names).toContain("Idle");
  });

  it("is skinned to a skeleton with arm and leg bones on both sides", () => {
    const skinned = gltf.scene.getObjectsByProperty("isSkinnedMesh", true) as THREE.SkinnedMesh[];
    expect(skinned.length).toBeGreaterThan(0);

    const boneNames = skinned[0]!.skeleton.bones.map((bone) => bone.name);
    for (const name of ["Hips", "Spine", "Head", "Thigh.L", "Thigh.R", "UpperArm.L", "UpperArm.R"]) {
      // three.js strips "." from node names, so "Thigh.L" becomes "ThighL".
      expect(boneNames).toContain(THREE.PropertyBinding.sanitizeNodeName(name));
    }
  });

  it("stands on the ground at about 1.75 units tall", () => {
    const box = new THREE.Box3().setFromObject(gltf.scene);

    expect(box.min.y).toBeCloseTo(0, 1);
    expect(box.max.y).toBeGreaterThan(1.6);
    expect(box.max.y).toBeLessThan(1.9);
  });

  it("embeds the painted texture used by its material", () => {
    const meshes = gltf.scene.getObjectsByProperty("isMesh", true) as THREE.Mesh[];
    const textured = meshes.filter((mesh) => (mesh.material as THREE.MeshStandardMaterial).map);

    expect(gltf.parser.json.images).toHaveLength(1);
    expect(textured.length).toBe(meshes.length);
  });

  it.each(["Walk", "Run"])("animates the legs in the %s clip", (clipName) => {
    const clip = THREE.AnimationClip.findByName(gltf.animations, clipName)!;
    const animated = clip.tracks.map((track) => track.name);

    expect(animated.some((name) => name.startsWith("ThighL"))).toBe(true);
    expect(animated.some((name) => name.startsWith("ThighR"))).toBe(true);
  });

  it("has a PickUp clip that reaches down with the right arm", () => {
    const clip = THREE.AnimationClip.findByName(gltf.animations, "PickUp")!;

    expect(clip).toBeDefined();
    expect(clip.duration).toBeGreaterThan(1);
    expect(clip.duration).toBeLessThan(2);
    expect(clip.tracks.some((track) => track.name.startsWith("UpperArmR"))).toBe(true);
    expect(clip.tracks.some((track) => track.name.startsWith("Hips") && track.name.endsWith(".position"))).toBe(true);
  });
});
