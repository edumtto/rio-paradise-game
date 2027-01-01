import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Character, PICKUP_REACH } from "./Character.ts";
import type { AABB } from "./collision.ts";

const BOUNDS: AABB = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };

function createCharacter(): Character {
  return new Character(new THREE.Scene());
}

describe("Character", () => {
  it("starts at the spawn point", () => {
    const character = new Character(new THREE.Scene(), { x: 3, z: -2 });

    expect(character.root.position.x).toBe(3);
    expect(character.root.position.z).toBe(-2);
  });

  it("does not move without input", () => {
    const character = createCharacter();
    character.update(1, { x: 0, z: 0 }, BOUNDS);

    expect(character.root.position.x).toBe(0);
    expect(character.root.position.z).toBe(0);
  });

  it("moves 4 units per second along the move vector", () => {
    const character = createCharacter();
    character.update(0.5, { x: 1, z: 0 }, BOUNDS);

    expect(character.root.position.x).toBeCloseTo(2);
    expect(character.root.position.z).toBe(0);
  });

  it("moves 7.5 units per second when running", () => {
    const character = createCharacter();
    character.update(0.5, { x: 0, z: -1 }, BOUNDS, [], () => 0, true);

    expect(character.root.position.x).toBe(0);
    expect(character.root.position.z).toBeCloseTo(-3.75);
  });

  it("stays inside the world bounds", () => {
    const character = createCharacter();
    character.update(100, { x: 1, z: -1 }, BOUNDS);

    expect(character.root.position.x).toBeCloseTo(BOUNDS.maxX - 0.5);
    expect(character.root.position.z).toBeCloseTo(BOUNDS.minZ + 0.5);
  });

  it("is blocked by a building in its path", () => {
    const character = createCharacter();
    const wall: AABB = { minX: 1, maxX: 2, minZ: -5, maxZ: 5 };

    character.update(0.25, { x: 1, z: 0 }, BOUNDS, [wall]);

    expect(character.root.position.x).toBe(0);
  });

  it("slides along a wall when moving diagonally into it", () => {
    const character = createCharacter();
    const wall: AABB = { minX: 0.6, maxX: 2, minZ: -5, maxZ: 5 };

    character.update(0.25, { x: Math.SQRT1_2, z: Math.SQRT1_2 }, BOUNDS, [wall]);

    expect(character.root.position.x).toBe(0);
    expect(character.root.position.z).toBeCloseTo(Math.SQRT1_2);
  });

  it("stands on the ground height under it, stepping up and down curbs", () => {
    const character = createCharacter();
    const curbAtX1 = (x: number) => (x >= 1 ? 0.15 : 0);

    character.update(0.5, { x: 1, z: 0 }, BOUNDS, [], curbAtX1);
    expect(character.root.position.y).toBe(0.15);

    character.update(0.5, { x: -1, z: 0 }, BOUNDS, [], curbAtX1);
    expect(character.root.position.y).toBe(0);
  });

    it("turns to face the direction it moves in", () => {
    const character = createCharacter();

    for (let i = 0; i < 60; i++) character.update(1 / 60, { x: 1, z: 0 }, BOUNDS);
    expect(character.facing).toBeCloseTo(Math.PI / 2, 2);

    for (let i = 0; i < 60; i++) character.update(1 / 60, { x: 0, z: -1 }, BOUNDS);
    expect(Math.abs(character.facing) % (2 * Math.PI)).toBeCloseTo(Math.PI, 2);
  });

  it("has no animation until a model is set", () => {
    const character = createCharacter();
    character.update(1 / 60, { x: 1, z: 0 }, BOUNDS);

    expect(character.currentAnimation).toBeNull();
  });

  it("plays Walk while moving and Idle while standing", () => {
    const character = createCharacter();
    const model = new THREE.Group();
    const track = new THREE.NumberKeyframeTrack(".position[y]", [0, 1], [0, 0]);
    character.setModel(model, [
      new THREE.AnimationClip("Walk", 1, [track]),
      new THREE.AnimationClip("Idle", 1, [track]),
    ]);

    expect(character.currentAnimation).toBe("Idle");

    character.update(1 / 60, { x: 1, z: 0 }, BOUNDS);
    expect(character.currentAnimation).toBe("Walk");

    character.update(1 / 60, { x: 0, z: 0 }, BOUNDS);
    expect(character.currentAnimation).toBe("Idle");
  });

  it("plays Run while moving with running on, and Idle when it stops", () => {
    const character = createCharacter();
    const track = new THREE.NumberKeyframeTrack(".position[y]", [0, 1], [0, 0]);
    character.setModel(new THREE.Group(), [
      new THREE.AnimationClip("Walk", 1, [track]),
      new THREE.AnimationClip("Run", 1, [track]),
      new THREE.AnimationClip("Idle", 1, [track]),
    ]);

    character.update(1 / 60, { x: 1, z: 0 }, BOUNDS, [], () => 0, true);
    expect(character.currentAnimation).toBe("Run");

    character.update(1 / 60, { x: 1, z: 0 }, BOUNDS);
    expect(character.currentAnimation).toBe("Walk");

    character.update(1 / 60, { x: 0, z: 0 }, BOUNDS, [], () => 0, true);
    expect(character.currentAnimation).toBe("Idle");
  });

  it("walks when running if the model has no Run clip", () => {
    const character = createCharacter();
    const track = new THREE.NumberKeyframeTrack(".position[y]", [0, 1], [0, 0]);
    character.setModel(new THREE.Group(), [
      new THREE.AnimationClip("Walk", 1, [track]),
      new THREE.AnimationClip("Idle", 1, [track]),
    ]);

    character.update(1 / 60, { x: 1, z: 0 }, BOUNDS, [], () => 0, true);
    expect(character.currentAnimation).toBe("Walk");
  });

  it("replaces the placeholder with the model and keeps its facing", () => {
    const character = createCharacter();
    for (let i = 0; i < 60; i++) character.update(1 / 60, { x: 1, z: 0 }, BOUNDS);

    const model = new THREE.Group();
    character.setModel(model, []);

    expect(character.root.children).toEqual([model]);
    expect(character.facing).toBeCloseTo(Math.PI / 2, 2);
  });

  it("picks up an object: steps up to it, grabs it partway, then stands up", () => {
    const character = createCharacter();
    const events: string[] = [];

    const started = character.pickUp({ x: 0, z: 1.2 }, {
      onGrab: () => events.push("grab"),
      onDone: () => events.push("done"),
    });
    expect(started).toBe(true);
    expect(character.isBusy).toBe(true);

    for (let t = 0; t < 0.5; t += 1 / 60) character.update(1 / 60, { x: 0, z: 0 }, BOUNDS);
    expect(character.root.position.z).toBeCloseTo(1.2 - PICKUP_REACH, 2);
    expect(events).toEqual([]);

    for (let t = 0; t < 0.2; t += 1 / 60) character.update(1 / 60, { x: 0, z: 0 }, BOUNDS);
    expect(events).toEqual(["grab"]);

    for (let t = 0; t < 1; t += 1 / 60) character.update(1 / 60, { x: 0, z: 0 }, BOUNDS);
    expect(events).toEqual(["grab", "done"]);
    expect(character.isBusy).toBe(false);
  });

  it("ignores movement and new pickups while picking something up", () => {
    const character = createCharacter();
    character.pickUp({ x: 0, z: PICKUP_REACH });

    expect(character.pickUp({ x: 3, z: 3 })).toBe(false);
    character.update(0.3, { x: 1, z: 0 }, BOUNDS);
    expect(character.root.position.x).toBe(0);
  });

  it("turns to face what it picks up", () => {
    const character = createCharacter();
    character.pickUp({ x: PICKUP_REACH, z: 0 });

    for (let t = 0; t < 0.5; t += 1 / 60) character.update(1 / 60, { x: 0, z: 0 }, BOUNDS);
    expect(character.facing).toBeCloseTo(Math.PI / 2, 2);
  });

  it("holds things in front of its chest without a model", () => {
    const character = createCharacter();
    const hand = character.handPosition(new THREE.Vector3());

    expect(hand.z).toBeCloseTo(PICKUP_REACH);
    expect(hand.y).toBeCloseTo(1);
  });
});
