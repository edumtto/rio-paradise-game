import * as THREE from "three";

/**
 * Direction the wind blows toward, in world space: in off the sea, a little along
 * the beach. Palm fronds and umbrella flaps sway with it, each out of step with
 * its neighbors by a phase taken from where it stands (x * 0.37 + z * 0.21).
 */
export const WIND_DIRECTION = new THREE.Vector3(0.35, 0, 1).normalize();
