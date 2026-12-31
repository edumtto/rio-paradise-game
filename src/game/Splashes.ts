import * as THREE from "three";

/** Distance between footfalls: half a Walk or Run cycle (see WALK_STRIDE/RUN_STRIDE in Character.ts). */
const WALK_STEP = 0.625;
const RUN_STEP = 1.875;
/** Feet land this far to either side of the character's center. */
const FOOT_OFFSET = 0.15;
const GRAVITY = 9.8;
const MAX_DROPLETS = 300;
const DROPLET_LIFETIME = 1.2;
const MAX_RINGS = 10;
const RING_LIFETIME = 0.7;
const RING_GROWTH = 2.5;

interface Gait {
  droplets: number;
  /** Range of upward speeds, in units per second. */
  rise: readonly [number, number];
  /** Range of outward speeds, in units per second. */
  spread: readonly [number, number];
}

const WALK: Gait = { droplets: 14, rise: [1.4, 2.4], spread: [0.4, 1.2] };
const RUN: Gait = { droplets: 26, rise: [2.2, 3.8], spread: [0.8, 2.0] };

export interface Wader {
  /** Where the character stands, on the XZ plane. */
  x: number;
  z: number;
  /** Height of the water surface (or the wash) at the character's feet. */
  surfaceY: number;
  inWater: boolean;
  running: boolean;
}

interface Droplet {
  velocity: THREE.Vector3;
  age: number;
  floor: number;
}

interface Ring {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  age: number;
}

/**
 * Water kicked up by the character's feet: at every footfall in the water a
 * burst of droplets flies up and falls back, and a ring of foam spreads out.
 */
export class Splashes {
  readonly group = new THREE.Group();

  readonly #random: () => number;
  readonly #positions = new Float32Array(MAX_DROPLETS * 3);
  readonly #droplets: Droplet[] = [];
  readonly #points: THREE.Points;
  readonly #rings: Ring[] = [];
  #last: { x: number; z: number } | null = null;
  /** Distance walked in the water since the last footfall. */
  #sinceStep = 0;
  #leftFoot = true;

  // The random source is injectable so tests get repeatable splashes.
  constructor(random: () => number = Math.random) {
    this.#random = random;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(this.#positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setDrawRange(0, 0);
    this.#points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        color: 0xeef8f8,
        size: 0.15,
        map: createDropletTexture(),
        transparent: true,
        depthWrite: false,
      })
    );
    this.#points.frustumCulled = false; // the droplets move around; the bounds are never recomputed

    const ringGeometry = new THREE.RingGeometry(0.17, 0.21, 24).rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_RINGS; i++) {
      const material = new THREE.MeshBasicMaterial({ color: 0xf4f9f8, transparent: true, depthWrite: false });
      const mesh = new THREE.Mesh(ringGeometry, material);
      mesh.visible = false;
      this.#rings.push({ mesh, age: RING_LIFETIME });
      this.group.add(mesh);
    }
    this.group.add(this.#points);
  }

  get dropletCount(): number {
    return this.#droplets.length;
  }

  get ringCount(): number {
    return this.#rings.filter((ring) => ring.mesh.visible).length;
  }

  /** Splashes at the wader's footfalls while it moves through water, and animates the splashes. */
  update(delta: number, wader: Wader): void {
    this.#stepThroughWater(wader);
    this.#updateDroplets(delta);
    this.#updateRings(delta);
  }

  #stepThroughWater(wader: Wader): void {
    const last = this.#last;
    this.#last = { x: wader.x, z: wader.z };
    if (!wader.inWater) {
      // The first step into the water splashes right away.
      this.#sinceStep = Infinity;
      return;
    }
    if (!last) return;

    const dx = wader.x - last.x;
    const dz = wader.z - last.z;
    const distance = Math.hypot(dx, dz);
    if (distance === 0) return;

    this.#sinceStep += distance;
    const step = wader.running ? RUN_STEP : WALK_STEP;
    if (this.#sinceStep < step) return;
    this.#sinceStep = 0;

    // Alternate feet, either side of the direction of travel.
    const side = this.#leftFoot ? 1 : -1;
    this.#leftFoot = !this.#leftFoot;
    const x = wader.x + (-dz / distance) * FOOT_OFFSET * side;
    const z = wader.z + (dx / distance) * FOOT_OFFSET * side;
    this.#splash(x, wader.surfaceY, z, dx / distance, dz / distance, wader.running ? RUN : WALK);
  }

  #splash(x: number, y: number, z: number, forwardX: number, forwardZ: number, gait: Gait): void {
    const between = ([min, max]: readonly [number, number]) => min + this.#random() * (max - min);

    for (let i = 0; i < gait.droplets && this.#droplets.length < MAX_DROPLETS; i++) {
      const angle = this.#random() * Math.PI * 2;
      const spread = between(gait.spread);
      const index = this.#droplets.length;
      this.#positions.set([x, y, z], index * 3);
      this.#droplets.push({
        // Kicked water flies a little ahead, the way the foot is going.
        velocity: new THREE.Vector3(
          Math.cos(angle) * spread + forwardX * 0.6,
          between(gait.rise),
          Math.sin(angle) * spread + forwardZ * 0.6
        ),
        age: 0,
        floor: y,
      });
    }

    const ring = this.#rings.find((r) => !r.mesh.visible) ?? this.#rings.reduce((a, b) => (a.age > b.age ? a : b));
    ring.age = 0;
    ring.mesh.position.set(x, y + 0.01, z);
    ring.mesh.visible = true;
  }

  #updateDroplets(delta: number): void {
    const positions = this.#positions;

    for (let i = this.#droplets.length - 1; i >= 0; i--) {
      const droplet = this.#droplets[i]!;
      droplet.age += delta;
      droplet.velocity.y -= GRAVITY * delta;
      const x = positions[i * 3]! + droplet.velocity.x * delta;
      const y = positions[i * 3 + 1]! + droplet.velocity.y * delta;
      const z = positions[i * 3 + 2]! + droplet.velocity.z * delta;
      positions.set([x, y, z], i * 3);

      const landed = y < droplet.floor && droplet.velocity.y < 0;
      if (landed || droplet.age > DROPLET_LIFETIME) {
        // Swap the last droplet into this slot so the live ones stay packed at the front.
        const lastIndex = this.#droplets.length - 1;
        this.#droplets[i] = this.#droplets[lastIndex]!;
        positions.copyWithin(i * 3, lastIndex * 3, lastIndex * 3 + 3);
        this.#droplets.pop();
      }
    }

    const geometry = this.#points.geometry;
    geometry.setDrawRange(0, this.#droplets.length);
    geometry.getAttribute("position").needsUpdate = true;
  }

  #updateRings(delta: number): void {
    for (const ring of this.#rings) {
      if (!ring.mesh.visible) continue;
      ring.age += delta;
      const progress = ring.age / RING_LIFETIME;
      if (progress >= 1) {
        ring.mesh.visible = false;
        continue;
      }
      // Spreads quickly at first, then slows as it fades.
      ring.mesh.scale.setScalar(1 + RING_GROWTH * (1 - (1 - progress) ** 2));
      ring.mesh.material.opacity = 0.55 * (1 - progress) ** 1.5;
    }
  }
}

/** A soft round dot, so droplets aren't drawn as squares. */
function createDropletTexture(size = 16): THREE.DataTexture {
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
      const i = (y * size + x) * 4;
      pixels.set([255, 255, 255, Math.round(255 * THREE.MathUtils.clamp(1.4 - 1.4 * distance, 0, 1))], i);
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
