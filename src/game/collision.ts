/** Axis-aligned bounding box on the XZ plane, used for collision. */
export interface AABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Box of the given size centered on (x, z). */
export function boxAround(x: number, z: number, width: number, depth: number): AABB {
  return {
    minX: x - width / 2,
    maxX: x + width / 2,
    minZ: z - depth / 2,
    maxZ: z + depth / 2,
  };
}

/** True when the boxes share any area; touching edges do not count. */
export function overlaps(a: AABB, b: AABB): boolean {
  return a.maxX > b.minX && a.minX < b.maxX && a.maxZ > b.minZ && a.minZ < b.maxZ;
}
