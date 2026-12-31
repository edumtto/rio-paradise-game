import * as THREE from "three";

// Fading for things that come between the camera and the character, like
// palm crowns and buildings, so the player is never hidden.

/** Opacity of something hiding the character, and how fast things fade (per second). */
const FADED_OPACITY = 0.25;
const FADE_SPEED = 6;

/** Something that fades out while it hides the character from the camera. */
export interface Occluder {
  /** Materials of this object alone, so it can fade without the others. */
  materials: readonly THREE.Material[];
  /** Whether it blocks the line of sight from the camera to the character. */
  blocks(sight: THREE.Line3): boolean;
}

// Alpha test runs after opacity, so it is scaled from each material's own value.
const baseAlphaTests = new WeakMap<THREE.Material, number>();

/** Eases blocking occluders toward faded and the rest back to opaque. */
export function fadeOccluders(
  occluders: Iterable<Occluder>,
  eye: THREE.Vector3,
  target: THREE.Vector3,
  delta: number
): void {
  const sight = new THREE.Line3(eye, target);
  const step = Math.min(1, FADE_SPEED * delta);

  for (const occluder of occluders) {
    const goal = occluder.blocks(sight) ? FADED_OPACITY : 1;

    for (const material of occluder.materials) {
      if (!baseAlphaTests.has(material)) baseAlphaTests.set(material, material.alphaTest);

      material.opacity += (goal - material.opacity) * step;
      if (Math.abs(goal - material.opacity) < 0.01) material.opacity = goal;
      // Without scaling, faded texels fall under the alpha test and vanish.
      material.alphaTest = baseAlphaTests.get(material)! * material.opacity;

      const transparent = material.opacity < 1;
      if (material.transparent !== transparent) {
        material.transparent = transparent;
        material.needsUpdate = true;
      }
    }
  }
}

/** Blocks when the sight line passes within `radius` of `center`. */
export function sphereBlocks(center: THREE.Vector3, radius: number): Occluder["blocks"] {
  const closest = new THREE.Vector3();
  return (sight) => sight.closestPointToPoint(center, true, closest).distanceTo(center) < radius;
}

/** Blocks when the sight line crosses the box before reaching the character. */
export function boxBlocks(box: THREE.Box3): Occluder["blocks"] {
  const ray = new THREE.Ray();
  const hit = new THREE.Vector3();
  return (sight) => {
    ray.set(sight.start, sight.delta(ray.direction).normalize());
    return ray.intersectBox(box, hit) !== null && hit.distanceTo(sight.start) <= sight.distance();
  };
}
