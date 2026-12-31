import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { boxBlocks, fadeOccluders, sphereBlocks } from "./occlusion.ts";

const box = new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 4, 1));
const sight = (from: [number, number, number], to: [number, number, number]) =>
  new THREE.Line3(new THREE.Vector3(...from), new THREE.Vector3(...to));

describe("boxBlocks", () => {
  const blocks = boxBlocks(box);

  it("blocks when the sight line crosses the box", () => {
    expect(blocks(sight([0, 5, 5], [0, 1, -3]))).toBe(true);
  });

  it("does not block when the box is past the target or beside the line", () => {
    expect(blocks(sight([0, 5, 8], [0, 1, 3]))).toBe(false);
    expect(blocks(sight([4, 5, 5], [4, 1, -3]))).toBe(false);
  });
});

describe("sphereBlocks", () => {
  const blocks = sphereBlocks(new THREE.Vector3(0, 5, 0), 1);

  it("blocks only when the sight line passes within the radius", () => {
    expect(blocks(sight([0, 6, 5], [0, 4, -5]))).toBe(true);
    expect(blocks(sight([3, 6, 5], [3, 4, -5]))).toBe(false);
  });
});

describe("fadeOccluders", () => {
  it("eases a blocking occluder to faded, keeping its alpha test below its opacity", () => {
    const material = new THREE.MeshStandardMaterial({ alphaTest: 0.5 });
    const occluder = { materials: [material], blocks: () => true };

    fadeOccluders([occluder], new THREE.Vector3(), new THREE.Vector3(), 1 / 60);
    expect(material.opacity).toBeLessThan(1);
    expect(material.opacity).toBeGreaterThan(0.5);

    for (let i = 0; i < 60; i++) fadeOccluders([occluder], new THREE.Vector3(), new THREE.Vector3(), 1 / 60);
    expect(material.opacity).toBe(0.25);
    expect(material.alphaTest).toBeCloseTo(0.125);
    expect(material.transparent).toBe(true);
  });

  it("restores a cleared occluder to opaque with its original alpha test", () => {
    const material = new THREE.MeshStandardMaterial({ alphaTest: 0.5 });
    let blocking = true;
    const occluder = { materials: [material], blocks: () => blocking };

    for (let i = 0; i < 60; i++) fadeOccluders([occluder], new THREE.Vector3(), new THREE.Vector3(), 1 / 60);
    blocking = false;
    for (let i = 0; i < 60; i++) fadeOccluders([occluder], new THREE.Vector3(), new THREE.Vector3(), 1 / 60);

    expect(material.opacity).toBe(1);
    expect(material.alphaTest).toBe(0.5);
    expect(material.transparent).toBe(false);
  });
});
