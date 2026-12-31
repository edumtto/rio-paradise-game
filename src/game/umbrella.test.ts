import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createCanopyGeometry, Umbrellas, umbrellaDesign } from "./umbrella.ts";

const specs = [
  { x: 0, z: -30, color: 0x3a86ff },
  { x: 6, z: -32, color: 0xe94f37 },
  { x: 12, z: -28, color: 0xf6c445 },
];

describe("createCanopyGeometry", () => {
  const canopy = createCanopyGeometry();
  const position = canopy.getAttribute("position");
  const normal = canopy.getAttribute("normal");
  const flap = canopy.getAttribute("flap");
  const isCanopy = (i: number) => flap.getX(i) === 0 && position.getY(i) > -0.08 && Math.hypot(position.getX(i), position.getZ(i)) < 1.29;

  it("rises to a peak in the middle, with flaps hanging below the rim", () => {
    canopy.computeBoundingBox();
    const { min, max } = canopy.boundingBox!;

    expect(position.getY(0)).toBeCloseTo(max.y);
    expect(max.y).toBeGreaterThan(0.3);
    expect(min.y).toBeLessThan(-0.2);
    expect(max.x - min.x).toBeGreaterThan(2.4);
  });

  it("faces the top up, so it's lit from the sun above", () => {
    for (let i = 0; i < position.count; i++) if (isCanopy(i)) expect(normal.getY(i)).toBeGreaterThan(0);
  });

  it("faces the flaps outward", () => {
    for (let i = 0; i < position.count; i++) {
      if (flap.getX(i) > 0) expect(normal.getX(i) * position.getX(i) + normal.getZ(i) * position.getZ(i)).toBeGreaterThan(0);
    }
  });

  it("cuts one flap per panel, apart at the ribs, with rounded corners", () => {
    // Bottom edge of every flap: flap = 1.
    const bottoms: { angle: number; y: number }[] = [];
    for (let i = 0; i < position.count; i++) {
      if (flap.getX(i) === 1) bottoms.push({ angle: Math.atan2(position.getZ(i), position.getX(i)), y: position.getY(i) });
    }
    expect(bottoms.length).toBe(8 * 9);

    // No flap hangs over a rib (at multiples of 45°).
    for (const { angle } of bottoms) {
      const toRib = Math.abs(((angle / (Math.PI / 4)) % 1 + 1) % 1 - 0.5);
      expect(toRib).toBeLessThan(0.49);
    }
    // Corners hang shorter than the middle.
    const first = bottoms.slice(0, 9);
    expect(first[0]!.y).toBeGreaterThan(first[4]!.y + 0.05);
  });

  it("swings flaps from their bottom edge, each in its own time, and keeps the canopy still", () => {
    const phase = canopy.getAttribute("flapPhase");
    const phases = new Set<number>();
    for (let i = 0; i < flap.count; i++) {
      expect(flap.getX(i)).toBeGreaterThanOrEqual(0);
      expect(flap.getX(i)).toBeLessThanOrEqual(1);
      if (flap.getX(i) > 0) phases.add(phase.getX(i));
    }
    expect(phases.size).toBe(8);
    expect(Array.from({ length: 7 * 33 }, (_, i) => flap.getX(i)).every((f) => f === 0)).toBe(true);
  });
});

describe("umbrellaDesign", () => {
  it("prints different patterns on neighboring umbrellas", () => {
    const patterns = new Set(Array.from({ length: 7 }, (_, i) => umbrellaDesign(i, 0x3a86ff).pattern));
    expect(patterns).toEqual(new Set(["rings", "panels", "stars", "dots"]));
  });

  it("builds most designs around the umbrella's own color", () => {
    expect(umbrellaDesign(0, 0x3a86ff).colors[0]).toEqual([0x3a, 0x86, 0xff]);
    expect(umbrellaDesign(1, 0xe94f37).colors[0]).toEqual([0xe9, 0x4f, 0x37]);
  });
});

describe("Umbrellas", () => {
  it("stands each umbrella on the ground at its spot", () => {
    const umbrellas = new Umbrellas(specs, (x) => -x * 0.1);

    specs.forEach(({ x, z }, i) => {
      const root = umbrellas.group.children[i]!;
      expect(root.position.x).toBe(x);
      expect(root.position.z).toBe(z);
      expect(root.position.y).toBeCloseTo(-x * 0.1);
    });
  });

  it("textures the canopies and shares a material between umbrellas of the same design", () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ x: i * 3, z: 0, color: 0x3a86ff }));
    const umbrellas = new Umbrellas(many, () => 0);
    const canopies = umbrellas.group.children.map((root) => root.children[1] as THREE.Mesh);
    const materials = new Set(canopies.map((c) => c.material as THREE.MeshStandardMaterial));

    expect([...materials].every((m) => m.map instanceof THREE.DataTexture)).toBe(true);
    expect(materials.size).toBe(5); // rings, panels, stars, dots, Brazil
  });

  it("keeps the poles and canopies still and flutters only the flaps, in their shader", () => {
    const umbrellas = new Umbrellas(specs, () => 0);
    umbrellas.update(1.2);
    umbrellas.update(0.5);
    expect(umbrellas.time).toBeCloseTo(1.7);

    for (const root of umbrellas.group.children) {
      const canopy = root.children[1] as THREE.Mesh;
      expect(root.quaternion.equals(new THREE.Quaternion())).toBe(true);
      expect(canopy.rotation.x).toBe(0);
      expect(canopy.rotation.z).toBe(0);
      expect((canopy.material as THREE.Material).onBeforeCompile.toString()).toContain("uFlapTime");
      expect(canopy.customDepthMaterial?.onBeforeCompile.toString()).toContain("uFlapTime");
    }
  });
});
