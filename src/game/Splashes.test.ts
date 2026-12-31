import type * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Splashes, type Wader } from "./Splashes.ts";

/** A repeatable stand-in for Math.random. */
function seeded(seed = 1): () => number {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/** Moves the wader along -Z at a steady speed for a while, one frame at a time. */
function wade(splashes: Splashes, from: Partial<Wader>, speed: number, seconds: number, dt = 1 / 60): Wader {
  const wader: Wader = { x: 0, z: 0, surfaceY: -1.8, inWater: true, running: false, ...from };
  for (let t = 0; t < seconds; t += dt) {
    wader.z -= speed * dt;
    splashes.update(dt, wader);
  }
  return wader;
}

describe("Splashes", () => {
  it("splashes as soon as the character steps into the water", () => {
    const splashes = new Splashes(seeded());
    splashes.update(1 / 60, { x: 0, z: 0, surfaceY: -1.8, inWater: false, running: false });
    splashes.update(1 / 60, { x: 0, z: -0.07, surfaceY: -1.8, inWater: true, running: false });

    expect(splashes.dropletCount).toBeGreaterThan(0);
    expect(splashes.ringCount).toBe(1);
  });

  it("does not splash on dry sand or while standing still in the water", () => {
    const splashes = new Splashes(seeded());
    wade(splashes, { inWater: false }, 4, 2);
    expect(splashes.dropletCount).toBe(0);

    wade(splashes, {}, 4, 0.2);
    wade(splashes, {}, 0, 2);
    expect(splashes.dropletCount).toBe(0);
    expect(splashes.ringCount).toBe(0);
  });

  it("splashes at every footfall: walking often, running in bigger, rarer bursts", () => {
    const countRings = (running: boolean, speed: number) => {
      const splashes = new Splashes(seeded());
      let rings = 0;
      const wader: Wader = { x: 0, z: 0, surfaceY: -1.8, inWater: true, running };
      for (let frame = 0; frame < 120; frame++) {
        const before = splashes.ringCount;
        wader.z -= speed / 60;
        splashes.update(1 / 60, wader);
        // A ring appears at each footfall (missed if another expires in the same frame).
        if (splashes.ringCount > before) rings++;
      }
      return rings;
    };

    // 2 seconds: 8 m walking (one step every 0.625 m), 15 m running (every 1.875 m).
    expect(countRings(false, 4)).toBeGreaterThanOrEqual(10);
    expect(countRings(true, 7.5)).toBeLessThanOrEqual(9);

    const walking = new Splashes(seeded());
    walking.update(1 / 60, { x: 0, z: 0, surfaceY: 0, inWater: false, running: false });
    walking.update(1 / 60, { x: 0, z: -0.1, surfaceY: 0, inWater: true, running: false });
    const running = new Splashes(seeded());
    running.update(1 / 60, { x: 0, z: 0, surfaceY: 0, inWater: false, running: true });
    running.update(1 / 60, { x: 0, z: -0.1, surfaceY: 0, inWater: true, running: true });
    expect(running.dropletCount).toBeGreaterThan(walking.dropletCount);
  });

  it("throws droplets up from the water surface, and they fall back and vanish", () => {
    const splashes = new Splashes(seeded());
    wade(splashes, { surfaceY: -1.8 }, 4, 0.05);
    const positions = (splashes.group.children.at(-1) as THREE.Points).geometry.getAttribute("position");

    wade(splashes, { inWater: false }, 0, 0.1);
    for (let i = 0; i < splashes.dropletCount; i++) expect(positions.getY(i)).toBeGreaterThan(-1.8);

    wade(splashes, { inWater: false }, 0, 1.5);
    expect(splashes.dropletCount).toBe(0);
    expect(splashes.ringCount).toBe(0);
  });
});
