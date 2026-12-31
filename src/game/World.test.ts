import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { World } from "./World.ts";

describe("World", () => {
  it("adds a mesh for every building in the scenario", () => {
    const world = new World(new THREE.Scene());
    const meshes = world.group.getObjectsByProperty("type", "Mesh");

    for (const { x, z, height } of world.scenario.buildings) {
      const match = meshes.find(
        (mesh) => mesh.position.x === x && mesh.position.z === z && mesh.position.y === height / 2
      );
      expect(match).toBeDefined();
    }
  });

  it("exposes the scenario's bounds, colliders and spawn", () => {
    const world = new World(new THREE.Scene());

    expect(world.bounds).toBe(world.scenario.bounds);
    expect(world.colliders).toBe(world.scenario.colliders);
    expect(world.spawn).toBe(world.scenario.spawn);
  });

  it("moves the sun along with its target so shadows follow the character", () => {
    const world = new World(new THREE.Scene());
    const target = new THREE.Vector3(20, 0, 15);

    world.followTarget(target);

    expect(world.sun.target.position).toEqual(target);
    expect(world.sun.position.x).toBeGreaterThan(target.x);
    expect(world.sun.position.y).toBeGreaterThan(target.y);
  });

  it("applies the sidewalk texture with UVs tiled in world space", () => {
    const world = new World(new THREE.Scene());
    const surface = world.scenario.surfaces.find((s) => s.texture?.name === "beachSidewalk");
    expect(surface).toBeDefined();
    const { rect, texture: tile } = surface!;

    const texture = new THREE.Texture();
    world.setTexture("beachSidewalk", texture);

    const mesh = world.group
      .getObjectsByProperty("type", "Mesh")
      .find((m): m is THREE.Mesh => m instanceof THREE.Mesh && "map" in m.material && m.material.map === texture);
    expect(mesh).toBeDefined();

    // One tile spans the sidewalk's depth and repeats along its length.
    const uv = mesh!.geometry.getAttribute("uv");
    const position = mesh!.geometry.getAttribute("position");
    for (let i = 0; i < uv.count; i++) {
      expect(uv.getX(i)).toBeCloseTo(position.getX(i) / tile!.tileWidth);
      expect(uv.getY(i)).toBeCloseTo((position.getZ(i) - rect.minZ) / tile!.tileDepth);
    }
    expect(tile!.tileDepth).toBeCloseTo(rect.maxZ - rect.minZ);

    expect((mesh!.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xffffff);
    expect(texture.wrapS).toBe(THREE.RepeatWrapping);
  });
});
