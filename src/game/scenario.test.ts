import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Character } from "./Character.ts";
import { boxAround, overlaps, type AABB } from "./collision.ts";
import { COLORS, createScenario, groundHeightAt } from "./scenario.ts";

const scenario = createScenario();
const buildingBoxes = scenario.buildings.map((b) => boxAround(b.x, b.z, b.width, b.depth));

function isInside(box: AABB, bounds: AABB): boolean {
  return box.minX >= bounds.minX && box.maxX <= bounds.maxX && box.minZ >= bounds.minZ && box.maxZ <= bounds.maxZ;
}

/** Walks the character in one direction in small, frame-sized steps. */
function walk(character: Character, direction: { x: number; z: number }, seconds: number): void {
  const step = 1 / 60;
  const groundHeight = (x: number, z: number) => groundHeightAt(scenario.platforms, x, z);
  for (let t = 0; t < seconds; t += step) {
    character.update(step, direction, scenario.bounds, scenario.colliders, groundHeight);
  }
}

const height = (z: number) => groundHeightAt(scenario.platforms, 0, z);

describe("createScenario", () => {
  it("is the same for the same seed and different for another", () => {
    expect(createScenario(7)).toEqual(createScenario(7));
    expect(createScenario(7).buildings).not.toEqual(createScenario(8).buildings);
  });

  it("fills the city blocks with buildings", () => {
    expect(scenario.buildings.length).toBeGreaterThan(30);
  });

  it("keeps every collider inside the walkable area", () => {
    for (const box of scenario.colliders) {
      expect(isInside(box, scenario.bounds)).toBe(true);
    }
  });

  it("never places a building on a road", () => {
    for (const building of buildingBoxes) {
      expect(scenario.roads.some((road) => overlaps(road, building))).toBe(false);
    }
  });

  it("never places buildings on top of each other", () => {
    buildingBoxes.forEach((a, i) => {
      buildingBoxes.slice(i + 1).forEach((b) => expect(overlaps(a, b)).toBe(false));
    });
  });

  it("puts the spawn point on a free spot inside the walkable area", () => {
    const footprint = boxAround(scenario.spawn.x, scenario.spawn.z, 1, 1);

    expect(isInside(footprint, scenario.bounds)).toBe(true);
    expect(scenario.colliders.some((box) => overlaps(box, footprint))).toBe(false);
  });

  it("lets the character walk from the beach sidewalk up the central street", () => {
    const character = new Character(new THREE.Scene(), scenario.spawn);

    walk(character, { x: 0, z: 1 }, 10);

    expect(character.root.position.z).toBeGreaterThan(scenario.spawn.z + 35);
  });

  it("lets the character walk along the beach sidewalk", () => {
    const character = new Character(new THREE.Scene(), scenario.spawn);

    walk(character, { x: 1, z: 0 }, 8);

    expect(character.root.position.x).toBeGreaterThan(scenario.spawn.x + 30);
  });

  it("raises the beach sidewalk and the median around a bike lane at street level", () => {
    const bikeLane = scenario.roads[0]!;
    const sidewalkHeight = height(scenario.spawn.z);

    expect(sidewalkHeight).toBeGreaterThan(0);
    expect(height(bikeLane.minZ - 0.5)).toBe(sidewalkHeight); // sidewalk edge
    expect(height((bikeLane.minZ + bikeLane.maxZ) / 2)).toBe(0); // bike lane
    expect(height(bikeLane.maxZ + 0.5)).toBe(sidewalkHeight); // median
    expect(height(bikeLane.maxZ + 3)).toBe(0); // avenue
    expect(height(scenario.spawn.z - 15)).toBe(0); // sand
  });

  it("puts the character back at street level after crossing the curbs", () => {
    const character = new Character(new THREE.Scene(), scenario.spawn);

    walk(character, { x: 0, z: 1 }, 0.1);
    expect(character.root.position.y).toBe(height(scenario.spawn.z));

    walk(character, { x: 0, z: 1 }, 5);
    expect(character.root.position.y).toBe(0);
  });

  it("edges the raised sidewalk and median with curbs on both sides", () => {
    for (const { rect } of scenario.platforms) {
      for (const edgeZ of [rect.minZ, rect.maxZ]) {
        const curb = scenario.surfaces.find(
          (s) => s.color === COLORS.curb && s.rect.minZ <= edgeZ && s.rect.maxZ >= edgeZ
        );
        expect(curb).toBeDefined();
      }
    }
  });

  it("draws a dark seam where each curb meets the paving it frames", () => {
    const seams = scenario.surfaces.filter((s) => s.color === COLORS.curbSeam);
    const curbs = scenario.surfaces.filter((s) => s.color === COLORS.curb);

    expect(seams.length).toBe(curbs.length);
    for (const seam of seams) {
      const z = (seam.rect.minZ + seam.rect.maxZ) / 2;
      const onCurbEdge = curbs.some((c) => Math.abs(c.rect.minZ - z) < 1e-9 || Math.abs(c.rect.maxZ - z) < 1e-9);
      expect(onCurbEdge).toBe(true);
      expect(groundHeightAt(scenario.platforms, 0, z)).toBeGreaterThan(0);
    }
  });
});
