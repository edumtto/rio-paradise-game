import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Character } from "./Character.ts";
import type { AABB } from "./collision.ts";

const BOUNDS: AABB = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };

function createCharacter(): Character {
  return new Character(new THREE.Scene());
}

describe("Character", () => {
  it("starts at the spawn point", () => {
    const character = new Character(new THREE.Scene(), { x: 3, z: -2 });

    expect(character.mesh.position.x).toBe(3);
    expect(character.mesh.position.z).toBe(-2);
  });

  it("does not move without input", () => {
    const character = createCharacter();
    character.update(1, { x: 0, z: 0 }, BOUNDS);

    expect(character.mesh.position.x).toBe(0);
    expect(character.mesh.position.z).toBe(0);
  });

  it("moves 4 units per second along the move vector", () => {
    const character = createCharacter();
    character.update(0.5, { x: 1, z: 0 }, BOUNDS);

    expect(character.mesh.position.x).toBeCloseTo(2);
    expect(character.mesh.position.z).toBe(0);
  });

  it("stays inside the world bounds", () => {
    const character = createCharacter();
    character.update(100, { x: 1, z: -1 }, BOUNDS);

    expect(character.mesh.position.x).toBeCloseTo(BOUNDS.maxX - 0.5);
    expect(character.mesh.position.z).toBeCloseTo(BOUNDS.minZ + 0.5);
  });

  it("is blocked by a building in its path", () => {
    const character = createCharacter();
    const wall: AABB = { minX: 1, maxX: 2, minZ: -5, maxZ: 5 };

    character.update(0.25, { x: 1, z: 0 }, BOUNDS, [wall]);

    expect(character.mesh.position.x).toBe(0);
  });

  it("slides along a wall when moving diagonally into it", () => {
    const character = createCharacter();
    const wall: AABB = { minX: 0.6, maxX: 2, minZ: -5, maxZ: 5 };

    character.update(0.25, { x: Math.SQRT1_2, z: Math.SQRT1_2 }, BOUNDS, [wall]);

    expect(character.mesh.position.x).toBe(0);
    expect(character.mesh.position.z).toBeCloseTo(Math.SQRT1_2);
  });
});
