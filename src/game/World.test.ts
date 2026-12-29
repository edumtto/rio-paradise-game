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
});
