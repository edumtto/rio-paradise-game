import * as THREE from "three";
import { boxAround, overlaps, type AABB } from "./collision.ts";
import type { MoveVector } from "./InputController.ts";

const MOVE_SPEED = 4; // units per second
const RUN_SPEED = 7.5;
const HALF_SIZE = 0.5;

/** The exported boy is ~1.75 units tall; this scales him to fit the world. */
const MODEL_SCALE = 1.25;
/** Distance one Walk cycle covers at normal speed (two steps), in world units. */
const WALK_STRIDE = 1.0 * MODEL_SCALE;
/** Caps the walk playback rate so fast movement looks brisk rather than frantic. */
const MAX_WALK_TIME_SCALE = 2.2;
/** Distance one Run cycle covers at normal speed (two strides), in world units. */
const RUN_STRIDE = 3.0 * MODEL_SCALE;
const TURN_SPEED = 12; // how quickly the model turns to face the movement direction
const FADE_SECONDS = 0.15;
/** Length of the PickUp clip, used for the placeholder that has no clips. */
const PICKUP_SECONDS = 4 / 3;
/** Share of the PickUp clip at which the hand reaches the ground. */
const GRAB_AT = 0.45;
/** Share of the PickUp clip spent stepping up to the object while crouching. */
const APPROACH_UNTIL = 0.35;
/** How far in front of the character the hand reaches the ground while crouched. */
export const PICKUP_REACH = 0.4;
/** Distance from the wrist to the middle of the palm along the hand bone, in model units. */
const PALM_OFFSET = 0.07;

type AnimationName = "Walk" | "Run" | "Idle" | "PickUp";

interface PickUp {
  x: number;
  z: number;
  elapsed: number;
  duration: number;
  grabbed: boolean;
  onGrab: () => void;
  onDone: () => void;
}

/** Height of the walkable ground at a point on the XZ plane. */
export type GroundHeight = (x: number, z: number) => number;

export class Character {
  /** Ground-level anchor used for movement, collision and the camera. */
  readonly root = new THREE.Group();

  #model: THREE.Object3D;
  #mixer: THREE.AnimationMixer | null = null;
  #actions = new Map<AnimationName, THREE.AnimationAction>();
  #current: AnimationName | null = null;
  #hand: THREE.Object3D | null = null;
  #pickUp: PickUp | null = null;

  constructor(scene: THREE.Scene, spawn: { x: number; z: number } = { x: 0, z: 0 }) {
    this.root.position.set(spawn.x, 0, spawn.z);
    this.#model = this.#createPlaceholder();
    this.root.add(this.#model);
    scene.add(this.root);
  }

  /** Name of the animation playing now, or null before a model is set. */
  get currentAnimation(): AnimationName | null {
    return this.#current;
  }

  /** Whether the character is busy picking something up, and ignores movement. */
  get isBusy(): boolean {
    return this.#pickUp !== null;
  }

  /** Direction the model faces, as a rotation around Y (0 faces +Z). */
  get facing(): number {
    return this.#model.rotation.y;
  }

  /** Replaces the placeholder with a loaded model and its "Walk"/"Run"/"Idle"/"PickUp" clips. */
  setModel(model: THREE.Object3D, clips: readonly THREE.AnimationClip[]): void {
    model.scale.setScalar(MODEL_SCALE);
    model.rotation.y = this.#model.rotation.y;
    model.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) child.castShadow = true;
    });

    this.root.remove(this.#model);
    this.root.add(model);
    this.#model = model;

    this.#mixer = new THREE.AnimationMixer(model);
    this.#actions.clear();
    for (const name of ["Walk", "Run", "Idle", "PickUp"] as const) {
      const clip = THREE.AnimationClip.findByName(clips as THREE.AnimationClip[], name);
      if (clip) this.#actions.set(name, this.#mixer.clipAction(clip));
    }
    const pickUp = this.#actions.get("PickUp");
    if (pickUp) {
      pickUp.setLoop(THREE.LoopOnce, 1);
      pickUp.clampWhenFinished = true;
    }
    // three.js strips the dot from bone names: "Hand.R" becomes "HandR".
    this.#hand = model.getObjectByName("HandR") ?? null;

    this.#current = null;
    this.#play("Idle");
  }

  /**
   * Crouches to pick up whatever lies at `target`: turns to it, steps up to it,
   * calls `onGrab` when the hand reaches the ground and `onDone` once standing
   * again. Returns false, doing nothing, while already picking something up.
   */
  pickUp(
    target: { x: number; z: number },
    { onGrab = () => {}, onDone = () => {} }: { onGrab?: () => void; onDone?: () => void } = {}
  ): boolean {
    if (this.#pickUp) return false;
    const clip = this.#actions.get("PickUp")?.getClip();
    this.#pickUp = {
      x: target.x,
      z: target.z,
      elapsed: 0,
      duration: clip?.duration ?? PICKUP_SECONDS,
      grabbed: false,
      onGrab,
      onDone,
    };
    this.#play("PickUp");
    return true;
  }

  /** World position of the right palm, where held objects go; in front of the chest without a model. */
  handPosition(target: THREE.Vector3): THREE.Vector3 {
    if (this.#hand) {
      this.#hand.updateWorldMatrix(true, false);
      return this.#hand.localToWorld(target.set(0, PALM_OFFSET, 0));
    }
    const facing = this.facing;
    const { x, y, z } = this.root.position;
    return target.set(x + Math.sin(facing) * PICKUP_REACH, y + 1, z + Math.cos(facing) * PICKUP_REACH);
  }

  update(
    delta: number,
    moveVector: MoveVector,
    bounds: AABB,
    colliders: readonly AABB[] = [],
    groundHeight: GroundHeight = () => 0,
    running = false
  ): void {
    if (this.#pickUp) {
      this.#updatePickUp(this.#pickUp, delta, bounds, colliders);
    } else {
      const isMoving = moveVector.x !== 0 || moveVector.z !== 0;
      const speed = running ? RUN_SPEED : MOVE_SPEED;

      if (isMoving) {
        this.#move(delta, moveVector, speed, bounds, colliders);
        this.#turnTowards(Math.atan2(moveVector.x, moveVector.z), delta);
      }

      // Fall back to Walk for models exported before the Run clip existed.
      const gait = running && this.#actions.has("Run") ? "Run" : "Walk";
      this.#play(isMoving ? gait : "Idle");
    }

    // Curbs are low, so the character simply steps up and down them.
    this.root.position.y = groundHeight(this.root.position.x, this.root.position.z);
    this.#mixer?.update(delta);
  }

  #updatePickUp(pickUp: PickUp, delta: number, bounds: AABB, colliders: readonly AABB[]): void {
    pickUp.elapsed += delta;
    const progress = pickUp.elapsed / pickUp.duration;
    const toX = pickUp.x - this.root.position.x;
    const toZ = pickUp.z - this.root.position.z;
    const distance = Math.hypot(toX, toZ);

    if (distance > 1e-3) this.#turnTowards(Math.atan2(toX, toZ), delta);

    // Shuffle closer (or back) while crouching, so the hand lands on the object.
    const gap = distance - PICKUP_REACH;
    if (progress < APPROACH_UNTIL && Math.abs(gap) > 0.01 && distance > 1e-3) {
      const step = Math.sign(gap) * Math.min(Math.abs(gap), MOVE_SPEED * delta);
      this.#move(1, { x: (toX / distance) * step, z: (toZ / distance) * step }, 1, bounds, colliders);
    }

    if (!pickUp.grabbed && progress >= GRAB_AT) {
      pickUp.grabbed = true;
      pickUp.onGrab();
    }
    if (progress >= 1) {
      this.#pickUp = null;
      pickUp.onDone();
    }
  }

  #move(delta: number, moveVector: MoveVector, speed: number, bounds: AABB, colliders: readonly AABB[]): void {
    const { x, z } = this.root.position;

    // Resolve each axis separately so the character slides along a
    // building's wall instead of getting stuck when moving diagonally.
    const nextX = THREE.MathUtils.clamp(
      x + moveVector.x * speed * delta,
      bounds.minX + HALF_SIZE,
      bounds.maxX - HALF_SIZE
    );
    if (!this.#collidesWithAny(nextX, z, colliders)) {
      this.root.position.x = nextX;
    }

    const nextZ = THREE.MathUtils.clamp(
      z + moveVector.z * speed * delta,
      bounds.minZ + HALF_SIZE,
      bounds.maxZ - HALF_SIZE
    );
    if (!this.#collidesWithAny(this.root.position.x, nextZ, colliders)) {
      this.root.position.z = nextZ;
    }
  }

  /** Eases the model's rotation toward a target angle along the shortest arc. */
  #turnTowards(target: number, delta: number): void {
    const current = this.#model.rotation.y;
    const difference = THREE.MathUtils.euclideanModulo(target - current + Math.PI, Math.PI * 2) - Math.PI;
    const step = Math.min(1, TURN_SPEED * delta);
    this.#model.rotation.y = current + difference * step;
  }

  #play(name: AnimationName): void {
    if (this.#current === name) return;
    const next = this.#actions.get(name);
    if (!next) return;

    if (name === "Walk") {
      next.timeScale = Math.min(MOVE_SPEED / WALK_STRIDE, MAX_WALK_TIME_SCALE);
    } else if (name === "Run") {
      next.timeScale = RUN_SPEED / RUN_STRIDE;
    }

    const previous = this.#current ? this.#actions.get(this.#current) : undefined;
    next.reset().play();
    if (previous && isGait(this.#current) && isGait(name)) {
      // Walk and Run both start with the left leg passing, so carry the cycle's
      // phase over and the legs don't scissor during the cross-fade.
      const phase = previous.time / previous.getClip().duration;
      next.time = phase * next.getClip().duration;
    }
    if (previous) next.crossFadeFrom(previous, FADE_SECONDS, false);

    this.#current = name;
  }

  /** Shown until the real model finishes loading (and in tests, which never load it). */
  #createPlaceholder(): THREE.Mesh {
    const height = 2.2;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(HALF_SIZE * 2, height, HALF_SIZE * 2),
      new THREE.MeshStandardMaterial({ color: 0xdb5f34 })
    );
    mesh.position.y = height / 2;
    mesh.castShadow = true;
    return mesh;
  }

  #collidesWithAny(x: number, z: number, colliders: readonly AABB[]): boolean {
    const footprint = boxAround(x, z, HALF_SIZE * 2, HALF_SIZE * 2);
    return colliders.some((box) => overlaps(footprint, box));
  }
}

function isGait(name: AnimationName | null): boolean {
  return name === "Walk" || name === "Run";
}
