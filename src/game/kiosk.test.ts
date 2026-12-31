import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { fadeOccluders } from "./occlusion.ts";
import { createKioskParts, EAVE_HEIGHT, KIOSK_RADIUS, Kiosks, ROOF_HALF_WIDTH } from "./kiosk.ts";
import { createScenario } from "./scenario.ts";

function bounds(geometry: THREE.BufferGeometry): THREE.Box3 {
  geometry.computeBoundingBox();
  return geometry.boundingBox!;
}

describe("createKioskParts", () => {
  const parts = createKioskParts();

  it("stands a round counter on the ground", () => {
    const counter = bounds(parts.counter);

    expect(counter.min.y).toBeGreaterThanOrEqual(0);
    expect(counter.max.y).toBeCloseTo(1.04, 2);
    expect(counter.max.x).toBeCloseTo(KIOSK_RADIUS, 2);
    expect(counter.max.z).toBeCloseTo(KIOSK_RADIUS, 2);
  });

  it("covers it with a wide square roof, peaking in a raised lantern", () => {
    const roof = bounds(parts.roof);
    const lantern = bounds(parts.lantern);

    // Square: corners reach the full half width along both X and Z.
    expect(roof.max.x).toBeCloseTo(ROOF_HALF_WIDTH, 2);
    expect(roof.max.z).toBeCloseTo(ROOF_HALF_WIDTH, 2);
    expect(roof.min.x).toBeCloseTo(-ROOF_HALF_WIDTH, 2);
    expect(roof.min.y).toBeCloseTo(EAVE_HEIGHT, 2);
    expect(ROOF_HALF_WIDTH).toBeGreaterThan(KIOSK_RADIUS * 1.5);
    expect(lantern.min.y).toBeGreaterThan(roof.max.y);
  });

  it("leaves the inside open: nothing stands within the counter, and the glass top is only a rim", () => {
    expect(Object.keys(parts)).not.toContain("core");
    const position = parts.countertop.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      expect(Math.hypot(position.getX(i), position.getZ(i))).toBeGreaterThan(0.8);
    }
  });

  it("lines the inside of the counter with cabinets, just within its outer face", () => {
    const cabinets = bounds(parts.cabinets);
    const counter = bounds(parts.counter);

    expect(cabinets.max.x).toBeLessThan(KIOSK_RADIUS);
    expect(cabinets.max.x).toBeGreaterThan(KIOSK_RADIUS - 0.15);
    expect(cabinets.min.y).toBeCloseTo(counter.min.y);
    expect(cabinets.max.y).toBeCloseTo(counter.max.y);
  });

  it("holds the sign band and roof above head height", () => {
    expect(bounds(parts.sign).min.y).toBeGreaterThan(2);
    expect(bounds(parts.trim).min.y).toBeGreaterThan(2.5);
  });
});

describe("Kiosks", () => {
  const scenario = createScenario();

  it("stands every kiosk at its spot on the sidewalk, inside its collider", () => {
    const kiosks = new Kiosks(scenario.kiosks, () => 0.15);

    scenario.kiosks.forEach(({ x, z }, i) => {
      const root = kiosks.group.children[i]!;
      expect(root.position.toArray()).toEqual([x, 0.15, z]);

      // The counter fits inside the scenario's collider for it.
      const collider = scenario.colliders.find((c) => c.minX < x && c.maxX > x && c.minZ < z && c.maxZ > z)!;
      expect(collider.maxX - x).toBeGreaterThanOrEqual(KIOSK_RADIUS);
      expect(z - collider.minZ).toBeGreaterThanOrEqual(KIOSK_RADIUS);
    });
  });

  it("shows the cabinets from inside, and tops the counter with solid glass", () => {
    const kiosks = new Kiosks(scenario.kiosks.slice(0, 1), () => 0);
    const materials = kiosks.group.children[0]!.children.map((m) => (m as THREE.Mesh).material as THREE.MeshStandardMaterial);
    const parts = createKioskParts();
    const meshes = kiosks.group.children[0]!.children as THREE.Mesh[];
    const cabinets = meshes.find((m) => m.geometry.getAttribute("position").count === parts.cabinets.getAttribute("position").count && (m.material as THREE.Material).side === THREE.BackSide);
    const countertop = meshes.find((m) => m.geometry.type === "RingGeometry")!;

    expect(cabinets).toBeDefined();
    expect((cabinets!.material as THREE.MeshStandardMaterial).map).toBeInstanceOf(THREE.DataTexture);
    expect((countertop.material as THREE.Material).transparent).toBe(false);
    expect(materials.filter((m) => m.transparent)).toHaveLength(0);
  });

  it("colors each roof's trim with its spec's color", () => {
    const kiosks = new Kiosks(scenario.kiosks, () => 0);

    scenario.kiosks.forEach(({ roofColor }, i) => {
      const colors = kiosks.group.children[i]!.children.map(
        (mesh) => ((mesh as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHex()
      );
      expect(colors).toContain(roofColor);
    });
  });

  it("fades a roof that hides the character beneath it, and brings it back", () => {
    const [spec] = scenario.kiosks;
    const kiosks = new Kiosks([spec!], () => 0);
    const opacities = () => kiosks.occluders[0]!.materials.map((m) => m.opacity);
    // On the far side from the camera (which follows from +Z, as in Game.ts), under the eave.
    const under = new THREE.Vector3(spec!.x, 1, spec!.z - 1.8);
    const above = under.clone().add(new THREE.Vector3(0, 9, 7.5));

    for (let i = 0; i < 60; i++) fadeOccluders(kiosks.occluders, above, under, 1 / 60);
    expect(Math.max(...opacities())).toBeLessThan(0.5);

    const clear = new THREE.Vector3(spec!.x + 20, 1, spec!.z + 10);
    for (let i = 0; i < 60; i++) fadeOccluders(kiosks.occluders, clear.clone().setY(10), clear, 1 / 60);
    expect(Math.min(...opacities())).toBe(1);
  });
});
