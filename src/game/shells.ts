import * as THREE from "three";
import type { ShellKind, ShellSpec } from "./scenario.ts";
import type { InventoryItem } from "./Inventory.ts";

// Seashells washed up near the water, like the ones covering Rio's beaches
// after the tide: ribbed cockles, smooth clams with growth lines, fan-shaped
// scallops with little ears at the hinge, and long blue-black mussels. Each
// valve lies on the sand with its outside up, built as a dome fanning out from
// the hinge (the umbo), with its bands and rays painted in vertex colors.

export type RGB = readonly [number, number, number];

interface ShellShape {
  /** Half-width across and half-length from the hinge out, before scaling. */
  halfWidth: number;
  halfLength: number;
  /** How far toward the back edge the hinge sits: 0 at the center, 1 on the edge. */
  umbo: number;
  /** Height of the dome, as a share of the width. */
  height: number;
  /** Number of ribs fanning out from the hinge, and how deep they are. */
  ribs: number;
  ribDepth: number;
  /** Growth lines across the shell, and how strongly they show in its color. */
  bands: number;
  bandStrength: number;
  /** How strongly rays of the accent color fan out from the hinge. */
  rays: number;
  /** Ears sticking out on both sides of the hinge, as a share of the length. */
  ears: number;
}

const SHAPES: Record<ShellKind, ShellShape> = {
  cockle: { halfWidth: 1, halfLength: 0.95, umbo: 0.8, height: 0.3, ribs: 22, ribDepth: 0.05, bands: 5, bandStrength: 0.4, rays: 0.15, ears: 0 },
  clam: { halfWidth: 1, halfLength: 0.8, umbo: 0.75, height: 0.22, ribs: 0, ribDepth: 0, bands: 11, bandStrength: 0.55, rays: 0.25, ears: 0 },
  scallop: { halfWidth: 1, halfLength: 0.95, umbo: 0.97, height: 0.17, ribs: 16, ribDepth: 0.07, bands: 4, bandStrength: 0.3, rays: 0.4, ears: 0.38 },
  mussel: { halfWidth: 0.48, halfLength: 1, umbo: 0.95, height: 0.3, ribs: 0, ribDepth: 0, bands: 7, bandStrength: 0.35, rays: 0, ears: 0 },
};

/** Vertices around the hinge and from the hinge out to the rim. */
const SEGMENTS = 40;
const RINGS = 7;
/** Keeps the rim just above the sand so they don't flicker into each other. */
const LIFT = 0.004;

function toRGB(color: number): RGB {
  return [((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255];
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * Color (0-1 sRGB) of a shell at `growth` (0 at the hinge, 1 at the rim) and
 * `angle` around the hinge: growth bands and rays of its accent color, the
 * accent at the hinge, darker grooves between ribs, and a pale, worn rim.
 */
export function shellColorAt(spec: Pick<ShellSpec, "kind" | "base" | "accent">, growth: number, angle: number): RGB {
  const shape = SHAPES[spec.kind];
  const base = toRGB(spec.base);
  const accent = toRGB(spec.accent);

  // Growth bands are uneven, as the shell grew faster some seasons than others.
  const g = growth * shape.bands + 0.4 * Math.sin(growth * 9.1);
  const band = Math.pow(0.5 + 0.5 * Math.sin(g * Math.PI * 2), 3);
  const ray = Math.pow(0.5 + 0.5 * Math.sin(angle * 7 + Math.sin(angle * 3)), 4);

  let color = mix(base, accent, band * shape.bandStrength + ray * shape.rays * growth);
  if (shape.ribs > 0) {
    // Shade the grooves so the ribs still read from the game's camera.
    const groove = 0.5 - 0.5 * Math.cos(angle * shape.ribs);
    color = mix(color, mix(accent, [0, 0, 0], 0.3), groove * 0.3 * growth);
  }
  color = mix(color, accent, Math.max(0, 1 - growth / 0.22) * 0.75);
  return mix(color, [1, 0.98, 0.94], Math.max(0, (growth - 0.9) / 0.1) * 0.35);
}

/** Distance from the hinge to the shell's outline along a direction, before scaling. */
function outlineDistance(shape: ShellShape, angle: number): number {
  const a = shape.halfWidth;
  const b = shape.halfLength;
  const umboZ = -b * shape.umbo;
  const dx = Math.sin(angle);
  const dz = Math.cos(angle);

  // Where a ray from the hinge leaves the ellipse x²/a² + z²/b² = 1.
  const A = (dx * dx) / (a * a) + (dz * dz) / (b * b);
  const B = (2 * umboZ * dz) / (b * b);
  const C = (umboZ * umboZ) / (b * b) - 1;
  const distance = (-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A);

  // Ears: flat wings to either side of the hinge, as on a scallop.
  const sideways = Math.abs(Math.abs(angle) - Math.PI / 2);
  const ear = sideways < 0.45 ? shape.ears * 2 * b * (1 - (sideways / 0.45) ** 4) : 0;
  return Math.max(distance, ear);
}

/**
 * A shell's valve lying outside up, its rim on y = 0 and centered on the
 * origin, `size` across its longest side. Colors come from `shellColorAt`.
 */
export function createShellGeometry(spec: Pick<ShellSpec, "kind" | "size" | "base" | "accent">): THREE.BufferGeometry {
  const shape = SHAPES[spec.kind];
  const scale = spec.size / (2 * Math.max(shape.halfWidth, shape.halfLength));
  const umboZ = -shape.halfLength * shape.umbo;
  const positions: number[] = [];
  const colors: number[] = [];
  const color = new THREE.Color();
  const indices: number[] = [];

  for (let ring = 0; ring <= RINGS; ring++) {
    const growth = ring / RINGS;
    for (let segment = 0; segment <= SEGMENTS; segment++) {
      const angle = (segment / SEGMENTS) * Math.PI * 2 - Math.PI;
      const distance = outlineDistance(shape, angle) * growth;
      // A dome highest by the hinge, ridged by the ribs toward the rim.
      const rib = shape.ribs > 0 ? shape.ribDepth * (0.5 + 0.5 * Math.cos(angle * shape.ribs)) * growth : 0;
      const dome = shape.height * Math.pow(1 - growth * growth, 0.6) + rib * (1 - growth * 0.5);
      positions.push(Math.sin(angle) * distance * scale, (dome * 2 * shape.halfWidth + LIFT) * scale, (umboZ + Math.cos(angle) * distance) * scale);
      // Shell colors are sRGB; vertex colors are blended in linear space.
      const [r, g, b] = shellColorAt(spec, growth, angle);
      color.setRGB(r, g, b, THREE.SRGBColorSpace);
      colors.push(color.r, color.g, color.b);
    }
  }

  const width = SEGMENTS + 1;
  for (let ring = 0; ring < RINGS; ring++) {
    for (let segment = 0; segment < SEGMENTS; segment++) {
      const a = ring * width + segment;
      indices.push(a, a + width, a + 1, a + 1, a + width, a + width + 1);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  // Center the valve over its footprint, so it's held by its middle too.
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  geometry.translate(-(box.min.x + box.max.x) / 2, 0, -(box.min.z + box.max.z) / 2);
  return geometry;
}

/** Index of the closest shell still on the ground within `reach` of a point, or null. */
export function findNearestShell(
  shells: readonly Pick<ShellSpec, "x" | "z">[],
  available: (index: number) => boolean,
  x: number,
  z: number,
  reach: number
): number | null {
  let nearest: number | null = null;
  let best = reach;
  shells.forEach((shell, index) => {
    const distance = Math.hypot(shell.x - x, shell.z - z);
    if (available(index) && distance <= best) {
      nearest = index;
      best = distance;
    }
  });
  return nearest;
}

const SHELL_NAMES: Record<ShellKind, string> = {
  cockle: "Cockle",
  clam: "Clam",
  scallop: "Scallop",
  mussel: "Mussel",
};

/** The inventory item for a kind of shell; shells of one kind stack together. */
export function shellItem(kind: ShellKind): InventoryItem {
  return { id: kind, name: SHELL_NAMES[kind] };
}

/** Height of the ground at a point on the XZ plane. */
type GroundHeight = (x: number, z: number) => number;

/** The shells on the beach; picking one up takes it off the ground. */
export class Shells {
  readonly group = new THREE.Group();
  readonly specs: readonly ShellSpec[];

  readonly #meshes: THREE.Mesh[];
  readonly #taken = new Set<number>();

  constructor(specs: readonly ShellSpec[], groundHeight: GroundHeight) {
    this.specs = specs;
    // Shells are glossy inside the wet zone; one material serves them all.
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, side: THREE.DoubleSide });

    this.#meshes = specs.map((spec) => {
      const mesh = new THREE.Mesh(createShellGeometry(spec), material);
      // Tilt with the sand's slope across the beach so the rim lies on it.
      const step = 0.2;
      const slope = (groundHeight(spec.x, spec.z + step) - groundHeight(spec.x, spec.z - step)) / (2 * step);
      mesh.position.set(spec.x, groundHeight(spec.x, spec.z), spec.z);
      mesh.rotation.set(-Math.atan(slope), spec.rotation, 0, "XYZ");
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    });
  }

  /** How many shells are still on the ground. */
  get remaining(): number {
    return this.specs.length - this.#taken.size;
  }

  isOnGround(index: number): boolean {
    return index >= 0 && index < this.specs.length && !this.#taken.has(index);
  }

  /** Index of the closest shell on the ground within `reach`, or null. */
  nearest(x: number, z: number, reach: number): number | null {
    return findNearestShell(this.specs, (index) => this.isOnGround(index), x, z, reach);
  }

  /** Takes a shell off the ground and returns its mesh, for the character to hold. */
  take(index: number): THREE.Mesh | null {
    if (!this.isOnGround(index)) return null;
    this.#taken.add(index);
    const mesh = this.#meshes[index]!;
    mesh.rotation.set(0, mesh.rotation.y, 0);
    return mesh;
  }

  /** Puts a taken shell away for good (into the character's pocket). */
  stow(mesh: THREE.Mesh): void {
    this.group.remove(mesh);
    mesh.geometry.dispose();
  }
}
