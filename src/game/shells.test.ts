import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ShellKind, ShellSpec } from "./scenario.ts";
import { Shells, createShellGeometry, findNearestShell, shellColorAt, shellItem } from "./shells.ts";

function spec(overrides: Partial<ShellSpec> = {}): ShellSpec {
  return { x: 0, z: 0, kind: "cockle", rotation: 0, size: 0.3, base: 0xf3e4c8, accent: 0xd98a4a, ...overrides };
}

const KINDS: ShellKind[] = ["cockle", "clam", "scallop", "mussel"];

describe("createShellGeometry", () => {
  it.each(KINDS)("builds a %s centered on the origin, its size across and resting on the ground", (kind) => {
    const geometry = createShellGeometry(spec({ kind, size: 0.3 }));
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;

    expect(Math.max(box.max.x - box.min.x, box.max.z - box.min.z)).toBeCloseTo(0.3, 1);
    expect((box.min.x + box.max.x) / 2).toBeCloseTo(0);
    expect((box.min.z + box.max.z) / 2).toBeCloseTo(0);
    expect(box.min.y).toBeGreaterThanOrEqual(0);
    expect(box.min.y).toBeLessThan(0.01);
    // A low dome, not a ball.
    expect(box.max.y).toBeGreaterThan(0.02);
    expect(box.max.y).toBeLessThan(0.15);
  });

  it("makes mussels long and narrow", () => {
    const geometry = createShellGeometry(spec({ kind: "mussel" }));
    geometry.computeBoundingBox();
    const size = geometry.boundingBox!.getSize(new THREE.Vector3());

    expect(size.z).toBeGreaterThan(size.x * 1.6);
  });

  it("paints every vertex", () => {
    const geometry = createShellGeometry(spec());

    expect(geometry.getAttribute("color").count).toBe(geometry.getAttribute("position").count);
  });
});

describe("shellColorAt", () => {
  it("stays between the shell's colors and a pale rim", () => {
    for (let growth = 0; growth <= 1; growth += 0.05) {
      for (let angle = -Math.PI; angle <= Math.PI; angle += 0.3) {
        for (const channel of shellColorAt(spec(), growth, angle)) {
          expect(channel).toBeGreaterThanOrEqual(0);
          expect(channel).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("tints the hinge with the accent color", () => {
    const [r, g, b] = shellColorAt(spec({ base: 0xffffff, accent: 0x000000 }), 0, 0);

    expect(r + g + b).toBeLessThan(1.5);
  });
});

describe("findNearestShell", () => {
  const shells = [
    { x: 0, z: 0 },
    { x: 1, z: 0 },
    { x: 5, z: 0 },
  ];

  it("finds the closest shell within reach", () => {
    expect(findNearestShell(shells, () => true, 0.8, 0, 1)).toBe(1);
    expect(findNearestShell(shells, () => true, 3, 0, 1)).toBeNull();
  });

  it("skips shells that were already picked up", () => {
    expect(findNearestShell(shells, (i) => i !== 1, 0.8, 0, 1)).toBe(0);
  });
});

describe("Shells", () => {
  it("takes a picked-up shell off the ground, once", () => {
    const shells = new Shells([spec(), spec({ x: 2 })], () => 0);

    const mesh = shells.take(0);
    expect(mesh).toBeInstanceOf(THREE.Mesh);
    expect(shells.take(0)).toBeNull();
    expect(shells.remaining).toBe(1);
    expect(shells.nearest(0, 0, 1)).toBeNull();

    shells.stow(mesh!);
    expect(shells.group.children).toHaveLength(1);
  });

  it("tilts shells with the slope of the sand", () => {
    const shells = new Shells([spec({ z: 1 })], (_x, z) => 0.1 * z);
    const mesh = shells.group.children[0]!;

    expect(mesh.position.y).toBeCloseTo(0.1);
    expect(mesh.rotation.x).toBeCloseTo(-Math.atan(0.1));
  });
});

describe("shellItem", () => {
  it("names each kind, with the kind as the id so shells of a kind stack", () => {
    expect(shellItem("scallop")).toEqual({ id: "scallop", name: "Scallop" });
    expect(new Set(KINDS.map((kind) => shellItem(kind).name)).size).toBe(KINDS.length);
  });
});
