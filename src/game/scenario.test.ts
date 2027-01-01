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
  const groundHeight = (x: number, z: number) => groundHeightAt(scenario, x, z);
  for (let t = 0; t < seconds; t += step) {
    character.update(step, direction, scenario.bounds, scenario.colliders, groundHeight);
  }
}

const height = (z: number) => groundHeightAt(scenario, 0, z);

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
    expect(height(scenario.spawn.z - 15)).toBeLessThan(0); // sand, sloping down to the sea
  });

  it("puts the character back at street level after crossing the curbs", () => {
    const character = new Character(new THREE.Scene(), scenario.spawn);

    walk(character, { x: 0, z: 1 }, 0.1);
    expect(character.root.position.y).toBe(height(scenario.spawn.z));

    walk(character, { x: 0, z: 1 }, 5);
    expect(character.root.position.y).toBe(0);
  });

  it("edges every raised area with curbs, except where it runs out of the walkable area", () => {
    const curbs = scenario.surfaces.filter((s) => s.color === COLORS.curb);
    const curbAt = (x: number, z: number) =>
      curbs.some(({ rect }) => x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ);

    for (const { rect } of scenario.platforms) {
      const centerX = (rect.minX + rect.maxX) / 2;
      const centerZ = (rect.minZ + rect.maxZ) / 2;

      expect(curbAt(centerX, rect.minZ)).toBe(true);
      expect(curbAt(centerX, rect.maxZ)).toBe(true);
      if (rect.minX >= scenario.bounds.minX) {
        expect(curbAt(rect.minX, centerZ)).toBe(true);
        expect(curbAt(rect.maxX, centerZ)).toBe(true);
      }
      expect(curbAt(centerX, centerZ)).toBe(false);
    }
  });

  it("draws a dark seam on the inner edge of every curb, on top of the raised ground", () => {
    const seams = scenario.surfaces.filter((s) => s.color === COLORS.curbSeam);
    const curbs = scenario.surfaces.filter((s) => s.color === COLORS.curb);
    const touches = (a: AABB, b: AABB) => a.maxX >= b.minX && a.minX <= b.maxX && a.maxZ >= b.minZ && a.minZ <= b.maxZ;

    expect(seams.length).toBe(curbs.length);
    for (const { rect } of seams) {
      expect(curbs.some((curb) => touches(curb.rect, rect))).toBe(true);
      const x = Math.max(rect.minX, scenario.bounds.minX + 1);
      expect(groundHeightAt(scenario, x, (rect.minZ + rect.maxZ) / 2)).toBeGreaterThan(0);
    }
  });

  it("raises the city block sidewalks but not the streets between them", () => {
    const block = scenario.platforms.find((p) => p.rect.minZ >= 0)!;
    const sidewalk = { x: block.rect.minX + 0.5, z: block.rect.minZ + 0.5 };

    expect(groundHeightAt(scenario, sidewalk.x, sidewalk.z)).toBeGreaterThan(0);
    expect(groundHeightAt(scenario, block.rect.minX - 1, sidewalk.z)).toBe(0);
  });

  it("leaves a 3 m sidewalk between each block's curb and its buildings", () => {
    for (const building of buildingBoxes) {
      const block = scenario.platforms.find(({ rect }) => overlaps(rect, building))!.rect;

      expect(building.minX - block.minX).toBeGreaterThanOrEqual(3);
      expect(block.maxX - building.maxX).toBeGreaterThanOrEqual(3);
      expect(building.minZ - block.minZ).toBeGreaterThanOrEqual(3);
      expect(block.maxZ - building.maxZ).toBeGreaterThanOrEqual(3);
    }
  });

  it("slopes 36 m of sand from the sidewalk down to the water", () => {
    const { beach } = scenario;

    expect(beach.backZ - beach.shorelineZ).toBe(36);
    expect(height(beach.backZ + 0.01)).toBeGreaterThanOrEqual(0);
    expect(height(beach.shorelineZ)).toBeCloseTo(-beach.drop);
  });

  it("walks the character down the sand and a few meters into the sea", () => {
    // A lane down the beach clear of palms and umbrellas.
    const laneX = Array.from({ length: 160 }, (_, i) => -40 + i * 0.5).find((x) => {
      const lane = { minX: x - 0.6, maxX: x + 0.6, minZ: scenario.bounds.minZ, maxZ: scenario.spawn.z };
      return !scenario.colliders.some((box) => overlaps(box, lane));
    })!;
    const character = new Character(new THREE.Scene(), { x: laneX, z: scenario.spawn.z });

    walk(character, { x: 0, z: -1 }, 15);

    expect(character.root.position.z).toBeCloseTo(scenario.bounds.minZ + 0.5);
    expect(character.root.position.z).toBeLessThan(scenario.beach.shorelineZ - 2);
    // Wading, but no deeper than the knees.
    expect(character.root.position.y).toBeLessThan(-scenario.beach.drop - 0.2);
    expect(character.root.position.y).toBeGreaterThan(-scenario.beach.drop - 0.5);
  });

  it("scatters shells on the damp and wet sand near the water, clear of everything else", () => {
    const { shells, beach } = scenario;
    expect(shells.length).toBeGreaterThanOrEqual(25);

    for (const shell of shells) {
      expect(shell.z).toBeGreaterThan(beach.shorelineZ);
      expect(shell.z).toBeLessThan(beach.shorelineZ + 8);
      expect(isInside(boxAround(shell.x, shell.z, 0, 0), scenario.bounds)).toBe(true);
      expect(scenario.colliders.some((box) => overlaps(box, boxAround(shell.x, shell.z, shell.size, shell.size)))).toBe(false);
    }
    for (const [i, a] of shells.entries()) {
      for (const b of shells.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.5);
    }
    expect(new Set(shells.map((shell) => shell.kind)).size).toBe(4);
  });

  it("adds the shells without moving anything placed before them", () => {
    expect(scenario.umbrellas[0]).toEqual({ x: expect.any(Number), z: expect.any(Number), color: expect.any(Number) });
    expect(scenario.colliders.length).toBe(
      scenario.buildings.length + scenario.kiosks.length + scenario.palms.length + scenario.umbrellas.length
    );
  });
});
