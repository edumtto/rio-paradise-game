import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { beachHeightAt, waterLevel, type Beach } from "./beach.ts";
import { Sea } from "./Sea.ts";
import { maxReachZ, surfAt } from "./surf.ts";

const beach: Beach = { backZ: 0, shorelineZ: -36, drop: 1.8 };
const grid = { minX: -20, stepX: 2, columns: 20, stepZ: 0.5 };

describe("Sea", () => {
  it("is flat out at sea and lies just above the sand up to the highest wash", () => {
    const sea = new Sea(beach, grid);
    const position = sea.mesh.geometry.getAttribute("position");
    let nearest = -Infinity;

    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      const z = position.getZ(i);
      nearest = Math.max(nearest, z);
      expect(y).toBeGreaterThan(Math.max(waterLevel(beach), beachHeightAt(beach, z)));
      expect(y).toBeLessThan(Math.max(waterLevel(beach), beachHeightAt(beach, z)) + 0.1);
    }
    expect(nearest).toBeGreaterThanOrEqual(maxReachZ(beach));
    expect(new THREE.Box3().setFromBufferAttribute(position as THREE.BufferAttribute).min.z).toBeLessThan(-200);
  });

  it("faces up", () => {
    const normal = new Sea(beach, grid).mesh.geometry.getAttribute("normal");

    for (let i = 0; i < normal.count; i++) expect(normal.getY(i)).toBeGreaterThan(0.9);
  });

  it("samples the surf along the beach into its texture as time passes", () => {
    const sea = new Sea(beach, grid);
    sea.update(2);
    sea.update(1.5);
    expect(sea.time).toBe(3.5);

    const data = sea.surfTexture.image.data as Uint8Array;
    const reach = maxReachZ(beach) - beach.shorelineZ;
    for (const i of [0, 7, 23]) {
      const surf = surfAt(beach, grid.minX + i, 3.5);
      expect(data[i * 4]! / 255).toBeCloseTo((surf.front - beach.shorelineZ) / reach, 1);
      expect(data[i * 4 + 3]! / 255).toBeCloseTo(surf.breakerStrength, 1);
    }
    expect(sea.surfTexture.version).toBeGreaterThan(0);
  });
});
