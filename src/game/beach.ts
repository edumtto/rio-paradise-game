// The sand between the sidewalk and the sea: its slope and its color zones,
// like Copacabana's: trampled sand by the sidewalk, a wide band of pale dry
// sand, then damp and darker wet sand down to the water. Pure functions of
// position, so they are easy to test; World.ts builds the mesh from them.

export interface Beach {
  /** Z where the sand meets the sidewalk, at height 0. */
  backZ: number;
  /** Z where the sand meets the water. */
  shorelineZ: number;
  /** How far the sand drops from the sidewalk to the water. */
  drop: number;
}

export type RGB = readonly [number, number, number];

/** Slope at the waterline, in drops per beach depth (see `profile`). */
const SHORE_SLOPE = 2.4;

const TRAMPLED: RGB = [226, 204, 166];
const DRY: RGB = [244, 228, 194];
const DAMP: RGB = [228, 200, 148];
const WET: RGB = [206, 176, 124];
const WATERLINE: RGB = [188, 158, 110];

/** Height of the water surface. */
export function waterLevel(beach: Beach): number {
  return -beach.drop;
}

/** 0 at the sidewalk edge, 1 at the waterline, beyond 1 under the water. */
function depthAcross(beach: Beach, z: number): number {
  return (beach.backZ - z) / (beach.backZ - beach.shorelineZ);
}

/**
 * Share of the drop at a point across the beach: nearly flat by the
 * sidewalk, steeper toward the water, and on at the same slope underwater.
 */
function profile(t: number): number {
  if (t <= 1) return 0.3 * t + 0.7 * t * t * t;
  return 1 + SHORE_SLOPE * (t - 1);
}

/** Height of the sand; 0 behind the beach. */
export function beachHeightAt(beach: Beach, z: number): number {
  const t = depthAcross(beach, z);
  return t <= 0 ? 0 : -beach.drop * profile(t);
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function smoothstep(min: number, max: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
}

/** Sand color (0-255 sRGB) by zone; the wet edge wanders along the beach with the waves. */
export function sandColorAt(beach: Beach, x: number, z: number): RGB {
  const t = depthAcross(beach, z);
  const wander = 0.025 * Math.sin(x * 0.13) + 0.015 * Math.sin(x * 0.41 + 1.3);
  // Faint, wide blotches where the dry sand is more or less trodden.
  const blotch = 0.5 + 0.25 * Math.sin(x * 0.07 + Math.sin(z * 0.2) * 2) + 0.25 * Math.sin(z * 0.31 - x * 0.05);

  let color = mix(TRAMPLED, DRY, smoothstep(0.02, 0.12, t));
  color = mix(color, TRAMPLED, (1 - smoothstep(0.02, 0.6, t)) * blotch * 0.35);
  color = mix(color, DAMP, smoothstep(0.66, 0.78, t + wander));
  color = mix(color, WET, smoothstep(0.82, 0.88, t + wander));
  return mix(color, WATERLINE, smoothstep(0.94, 1, t));
}
