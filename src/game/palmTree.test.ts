import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { fadeOccluders } from "./occlusion.ts";
import { createPalmGeometry, PALM_TRUNK_HEIGHT, PalmTrees } from "./palmTree.ts";

function bounds(geometry: THREE.BufferGeometry): THREE.Box3 {
  geometry.computeBoundingBox();
  return geometry.boundingBox!;
}

describe("createPalmGeometry", () => {
  const palm = createPalmGeometry(1);

  it("is the same for the same seed and different for another", () => {
    const again = createPalmGeometry(1);
    const other = createPalmGeometry(2);
    const positions = (g: THREE.BufferGeometry) => Array.from(g.getAttribute("position").array);

    expect(positions(again.fronds)).toEqual(positions(palm.fronds));
    expect(positions(other.fronds)).not.toEqual(positions(palm.fronds));
  });

  it("grows a trunk from the ground to its full height", () => {
    const trunk = bounds(palm.trunk);

    expect(trunk.min.y).toBeCloseTo(0, 1);
    expect(trunk.max.y).toBeGreaterThan(PALM_TRUNK_HEIGHT);
    expect(trunk.max.y).toBeLessThan(PALM_TRUNK_HEIGHT + 0.5);
  });

  it("faces the trunk outward so its front isn't culled", () => {
    // The first ring sits on the ground around the origin.
    const position = palm.trunk.getAttribute("position");
    const normal = palm.trunk.getAttribute("normal");
    const index = palm.trunk.getIndex()!;

    for (let i = 0; i < 9; i++) {
      expect(normal.getX(i) * position.getX(i) + normal.getZ(i) * position.getZ(i)).toBeGreaterThan(0);
    }

    // The winding of the first triangle agrees with its outward normal.
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position, index.getX(k)));
    const faceNormal = new THREE.Vector3().crossVectors(b!.clone().sub(a!), c!.clone().sub(a!));
    const center = a!.clone().add(b!).add(c!).divideScalar(3);
    expect(faceNormal.x * center.x + faceNormal.z * center.z).toBeGreaterThan(0);
  });

  it("spreads a crown of fronds wide around the top of the trunk", () => {
    const crown = bounds(palm.fronds);

    expect(crown.max.x - crown.min.x).toBeGreaterThan(5);
    expect(crown.max.z - crown.min.z).toBeGreaterThan(5);
    // The oldest fronds hang down, but stay well clear of the ground.
    expect(crown.min.y).toBeGreaterThan(PALM_TRUNK_HEIGHT * 0.4);
  });

  it("closes the top of the crown with fronds rising well above the trunk", () => {
    expect(bounds(palm.fronds).max.y).toBeGreaterThan(bounds(palm.trunk).max.y + 1.5);
  });

  it("hangs dry fronds down along the trunk under the crown", () => {
    const dead = bounds(palm.deadFronds);

    expect(dead.max.y).toBeLessThan(PALM_TRUNK_HEIGHT + 0.5);
    expect(dead.min.y).toBeLessThan(PALM_TRUNK_HEIGHT - 1.5);
  });

  it("maps the frond texture once across and along every frond", () => {
    const uv = palm.fronds.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) {
      expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
      expect(uv.getX(i)).toBeLessThanOrEqual(1);
      expect(uv.getY(i)).toBeGreaterThanOrEqual(0);
      expect(uv.getY(i)).toBeLessThanOrEqual(1);
    }
  });

  it("sways fronds in the wind from the tip, keeping each stem's base still", () => {
    const uv = palm.fronds.getAttribute("uv");
    const sway = palm.fronds.getAttribute("sway");
    for (let i = 0; i < sway.count; i++) {
      // uv.y runs from the base (0) to the tip (1) of each frond.
      expect(sway.getX(i)).toBeCloseTo(uv.getY(i) ** 2);
    }

    const deadSway = palm.deadFronds.getAttribute("sway");
    const maxDead = Math.max(...Array.from(deadSway.array));
    expect(maxDead).toBeGreaterThan(0);
    expect(maxDead).toBeLessThan(1);
  });

  it("gives each frond its own timing in the wind", () => {
    const phase = palm.fronds.getAttribute("swayPhase");
    const verticesPerFrond = 3 * 13;
    const phases = new Set<number>();

    for (let frond = 0; frond < phase.count / verticesPerFrond; frond++) {
      const first = frond * verticesPerFrond;
      for (let i = first; i < first + verticesPerFrond; i++) expect(phase.getX(i)).toBe(phase.getX(first));
      phases.add(phase.getX(first));
    }
    expect(phases.size).toBe(phase.count / verticesPerFrond);
  });

  it("hangs coconuts just under the crown", () => {
    const coconuts = bounds(palm.coconuts);

    expect(coconuts.max.y).toBeLessThan(PALM_TRUNK_HEIGHT);
    expect(coconuts.min.y).toBeGreaterThan(PALM_TRUNK_HEIGHT - 0.7);
  });
});

describe("PalmTrees", () => {
  const specs = [
    { x: 2, z: -5, height: 3.5 },
    { x: 10, z: -5, height: 5 },
  ];
  const { group } = new PalmTrees(specs, (x) => (x > 5 ? 0.15 : 0));

  it("stands each palm on the ground at its spot, scaled to its height", () => {
    expect(group.children.length).toBe(specs.length);

    specs.forEach(({ x, z, height }, i) => {
      const palm = group.children[i]!;
      expect(palm.position.x).toBe(x);
      expect(palm.position.z).toBe(z);
      expect(palm.scale.y).toBeCloseTo(height / PALM_TRUNK_HEIGHT);
    });
    expect(group.children[0]!.position.y).toBe(0);
    expect(group.children[1]!.position.y).toBe(0.15);
  });

  it("faces the palms different ways and shares their textures", () => {
    const [first, second] = group.children as [THREE.Object3D, THREE.Object3D];
    const fronds = (palm: THREE.Object3D) => (palm.children[1] as THREE.Mesh).material as THREE.MeshStandardMaterial;

    expect(first.rotation.y).not.toBeCloseTo(second.rotation.y);
    expect(fronds(first).map).toBe(fronds(second).map);
  });

  it("cuts the fronds out of their texture and lets every part cast shadows", () => {
    const meshes = group.getObjectsByProperty("type", "Mesh") as THREE.Mesh[];
    const frondMaterial = (group.children[0]!.children[1] as THREE.Mesh).material as THREE.MeshStandardMaterial;

    expect(frondMaterial.alphaTest).toBeGreaterThan(0);
    expect(frondMaterial.side).toBe(THREE.DoubleSide);
    expect(meshes.every((mesh) => mesh.castShadow)).toBe(true);
  });

  it("bends the fronds in the wind, shadows included, as time passes", () => {
    const palms = new PalmTrees(specs, () => 0);
    const fronds = palms.group.children[0]!.children[1] as THREE.Mesh;

    expect(fronds.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
    expect(fronds.customDepthMaterial!.alphaTest).toBeGreaterThan(0);
    expect((fronds.material as THREE.Material).onBeforeCompile.toString()).toContain("uWindTime");

    palms.update(0.5);
    palms.update(0.25);
    expect(palms.windTime).toBe(0.75);
  });

  it("fades a crown between the camera and the character, and brings it back once clear", () => {
    const palms = new PalmTrees(specs, () => 0);
    const opacity = (i: number) => ((palms.group.children[i]!.children[1] as THREE.Mesh).material as THREE.MeshStandardMaterial).opacity;
    // Camera high behind the first palm's crown, looking down at a character in front of it.
    const crownTop = new THREE.Box3().setFromObject(palms.group.children[0]!).max.y;
    const eye = new THREE.Vector3(specs[0]!.x, crownTop + 1, specs[0]!.z + 6);
    const target = new THREE.Vector3(specs[0]!.x, 1, specs[0]!.z - 6);

    for (let i = 0; i < 60; i++) fadeOccluders(palms.occluders, eye, target, 1 / 60);
    expect(opacity(0)).toBeLessThan(0.5);
    expect(opacity(1)).toBe(1);
    // Faded leaflets must still pass the alpha test (texture alpha 1 times opacity).
    const faded = (palms.group.children[0]!.children[1] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    expect(faded.alphaTest).toBeLessThan(faded.opacity);

    const clearView = new THREE.Vector3(-30, 1, 20);
    for (let i = 0; i < 60; i++) fadeOccluders(palms.occluders, clearView, target.clone().setX(-30), 1 / 60);
    expect(opacity(0)).toBe(1);
  });
});
