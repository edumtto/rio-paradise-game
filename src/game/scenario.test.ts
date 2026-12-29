import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Character } from "./Character.ts";
import { boxAround, overlaps, type AABB } from "./collision.ts";
import { createScenario } from "./scenario.ts";

const scenario = createScenario();
const buildingBoxes = scenario.buildings.map((b) => boxAround(b.x, b.z, b.width, b.depth));

function isInside(box: AABB, bounds: AABB): boolean {
  return box.minX >= bounds.minX && box.maxX <= bounds.maxX && box.minZ >= bounds.minZ && box.maxZ <= bounds.maxZ;
}

/** Walks the character in one direction in small, frame-sized steps. */
function walk(character: Character, direction: { x: number; z: number }, seconds: number): void {
  const step = 1 / 60;
  for (let t = 0; t < seconds; t += step) {
    character.update(step, direction, scenario.bounds, scenario.colliders);
  }
}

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
});
