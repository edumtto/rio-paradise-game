import * as THREE from "three";
import { boxAround, overlaps, type AABB } from "./collision.ts";
import type { MoveVector } from "./InputController.ts";

const MOVE_SPEED = 4; // units per second
const HALF_SIZE = 0.5;

export class Character {
  readonly mesh: THREE.Mesh;

  constructor(scene: THREE.Scene, spawn: { x: number; z: number } = { x: 0, z: 0 }) {
    const geometry = new THREE.BoxGeometry(1, 3, 1);
    const material = new THREE.MeshStandardMaterial({ color: 0xdb5f34 });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.position.set(spawn.x, HALF_SIZE, spawn.z);
    this.mesh.castShadow = true;

    scene.add(this.mesh);
  }

  update(delta: number, moveVector: MoveVector, bounds: AABB, colliders: readonly AABB[] = []): void {
    if (moveVector.x === 0 && moveVector.z === 0) return;

    const { x, z } = this.mesh.position;

    // Resolve each axis separately so the character slides along a
    // building's wall instead of getting stuck when moving diagonally.
    const nextX = THREE.MathUtils.clamp(
      x + moveVector.x * MOVE_SPEED * delta,
      bounds.minX + HALF_SIZE,
      bounds.maxX - HALF_SIZE
    );
    if (!this.#collidesWithAny(nextX, z, colliders)) {
      this.mesh.position.x = nextX;
    }

    const nextZ = THREE.MathUtils.clamp(
      z + moveVector.z * MOVE_SPEED * delta,
      bounds.minZ + HALF_SIZE,
      bounds.maxZ - HALF_SIZE
    );
    if (!this.#collidesWithAny(this.mesh.position.x, nextZ, colliders)) {
      this.mesh.position.z = nextZ;
    }
  }

  #collidesWithAny(x: number, z: number, colliders: readonly AABB[]): boolean {
    const footprint = boxAround(x, z, HALF_SIZE * 2, HALF_SIZE * 2);
    return colliders.some((box) => overlaps(footprint, box));
  }
}
