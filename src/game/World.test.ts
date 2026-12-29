import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { World } from "./World.ts";

describe("World", () => {
  it("creates a collision box for every building", () => {
    const world = new World(new THREE.Scene());

    expect(world.buildings).toHaveLength(6);
    for (const box of world.buildings) {
      expect(box.maxX).toBeGreaterThan(box.minX);
      expect(box.maxZ).toBeGreaterThan(box.minZ);
    }
  });

  it("keeps the spawn point at the center free of buildings", () => {
    const world = new World(new THREE.Scene());
    const overlapsCenter = world.buildings.some(
      (box) => box.minX < 0.5 && box.maxX > -0.5 && box.minZ < 0.5 && box.maxZ > -0.5
    );

    expect(overlapsCenter).toBe(false);
  });

  it("keeps every building inside the ground", () => {
    const world = new World(new THREE.Scene());

    for (const box of world.buildings) {
      expect(box.minX).toBeGreaterThanOrEqual(-World.bounds);
      expect(box.maxX).toBeLessThanOrEqual(World.bounds);
      expect(box.minZ).toBeGreaterThanOrEqual(-World.bounds);
      expect(box.maxZ).toBeLessThanOrEqual(World.bounds);
    }
  });
});
