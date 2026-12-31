import * as THREE from "three";
import { CANOPY_HEM_V, createCanopyPixels, type CanopyDesign, type RGBColor } from "./proceduralTextures.ts";
import type { UmbrellaSpec } from "./scenario.ts";
import { createProceduralTexture } from "./textures.ts";
import { WIND_DIRECTION } from "./wind.ts";

// Beach umbrellas like the ones crowding Copacabana and Ipanema: a fabric
// canopy sagging between its ribs, printed in stripes, panels, stars or dots,
// with a flap cut hanging from the rim under each panel. The pole and canopy
// stay still; the flaps flutter in the wind, out of step with each other.

const RADIUS = 1.3;
/** How far the canopy's top rises above its rim. */
const RISE = 0.45;
/** How far the fabric sags between two ribs at the rim. */
const SAG = 0.07;
const PANELS = 8;
const SEGMENTS_PER_PANEL = 4;
const RINGS = 6;
/** Depth of a flap at its middle; its rounded corners are shallower. */
const FLAP_DEPTH = 0.2;
/** Share of a panel's width left open at each rib, between neighboring flaps. */
const FLAP_SLIT = 0.03;
const FLAP_COLUMNS = 8;
const FLAP_ROWS = 3;
/** Height of the canopy's rim above the sand; the pole runs up to its top. */
const RIM_HEIGHT = 2.1;
export const POLE_HEIGHT = RIM_HEIGHT + RISE;

const WHITE: RGBColor = [246, 243, 234];
const BRAZIL: CanopyDesign = {
  pattern: "rings",
  colors: [
    [244, 200, 40],
    WHITE,
    [30, 150, 80],
    WHITE,
  ],
};
const DOT_COLORS: readonly RGBColor[] = [
  [233, 79, 55],
  [246, 196, 69],
  [58, 134, 255],
  [46, 196, 182],
  [255, 126, 182],
];

function toRGB(color: number): RGBColor {
  return [(color >> 16) & 255, (color >> 8) & 255, color & 255];
}

/** The design printed on umbrella number `index`, mostly built around its spec color. */
export function umbrellaDesign(index: number, color: number): CanopyDesign {
  const main = toRGB(color);
  switch (index % 7) {
    case 0:
    case 3:
      return { pattern: "rings", colors: [main, WHITE] };
    case 1:
    case 5:
      return { pattern: "panels", colors: [main, WHITE] };
    case 2:
      return { pattern: "stars", colors: [main, WHITE] };
    case 4:
      return { pattern: "dots", colors: [WHITE, ...DOT_COLORS] };
    default:
      return BRAZIL;
  }
}

/** Height of the canopy's rim at an angle around it: lowest midway between two ribs. */
function rimHeight(angle: number): number {
  return -SAG * Math.sin((angle * PANELS) / 2) ** 2;
}

/**
 * The canopy with its rim at y = 0: a shallow dome that sags between the ribs,
 * and a flap hanging from the rim under each panel, cut apart at the ribs with
 * rounded corners. U runs around it, V from the top down (flaps below
 * `CANOPY_HEM_V`). `flap` is 0 on the canopy and runs from 0 at the rim to 1
 * at a flap's bottom edge; `flapPhase` gives each flap its own timing.
 */
export function createCanopyGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const flap: number[] = [];
  const flapPhase: number[] = [];
  const indices: number[] = [];

  /** Adds a grid of vertices (rows by columns) and the triangles between them. */
  const addGrid = (rows: number, columns: number, vertex: (row: number, column: number) => void) => {
    const first = positions.length / 3;
    for (let row = 0; row <= rows; row++) {
      for (let column = 0; column <= columns; column++) vertex(row, column);
    }
    const width = columns + 1;
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const a = first + row * width + column;
        // Rows run down and out, columns counterclockwise seen from above, so faces point out.
        indices.push(a, a + 1, a + width, a + 1, a + width + 1, a + width);
      }
    }
  };

  const columns = PANELS * SEGMENTS_PER_PANEL;
  addGrid(RINGS, columns, (row, column) => {
    const t = row / RINGS;
    const angle = (column / columns) * Math.PI * 2;
    const radius = RADIUS * t;
    positions.push(Math.cos(angle) * radius, RISE * (1 - t ** 1.4) + t * rimHeight(angle), Math.sin(angle) * radius);
    uvs.push(column / columns, t * CANOPY_HEM_V);
    flap.push(0);
    flapPhase.push(0);
  });

  for (let panel = 0; panel < PANELS; panel++) {
    addGrid(FLAP_ROWS, FLAP_COLUMNS, (row, column) => {
      const across = FLAP_SLIT + (1 - 2 * FLAP_SLIT) * (column / FLAP_COLUMNS);
      const angle = ((panel + across) / PANELS) * Math.PI * 2;
      // Full depth in the middle, rounding up into the corners.
      const edge = Math.abs(2 * across - 1);
      const depth = FLAP_DEPTH * (0.55 + 0.45 * Math.sqrt(Math.max(0, 1 - edge ** 4)));
      const down = row / FLAP_ROWS;
      positions.push(Math.cos(angle) * RADIUS, rimHeight(angle) - depth * down, Math.sin(angle) * RADIUS);
      uvs.push((panel + across) / PANELS, CANOPY_HEM_V + (1 - CANOPY_HEM_V) * down);
      flap.push(down);
      flapPhase.push(panel * 2.39996);
    });
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("flap", new THREE.Float32BufferAttribute(flap, 1));
  geometry.setAttribute("flapPhase", new THREE.Float32BufferAttribute(flapPhase, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const normal = geometry.getAttribute("normal");
  const width = columns + 1;
  // The peak's vertices only touch zero-area triangles, so they get no normal of their own.
  for (let column = 0; column <= columns; column++) normal.setXYZ(column, 0, 1, 0);
  // The canopy's first and last columns are the same place (where U wraps); smooth across that seam.
  const sum = new THREE.Vector3();
  for (let row = 1; row <= RINGS; row++) {
    const first = row * width;
    const last = first + columns;
    sum.set(normal.getX(first) + normal.getX(last), normal.getY(first) + normal.getY(last), normal.getZ(first) + normal.getZ(last));
    sum.normalize();
    normal.setXYZ(first, sum.x, sum.y, sum.z);
    normal.setXYZ(last, sum.x, sum.y, sum.z);
  }
  return geometry;
}

/**
 * Flutters the flaps in a canopy material's shader, by the `flap` attribute:
 * gusts push them the way the wind blows (tucking the windward ones under, lifting
 * the leeward ones out), and each flaps in and out at its own pace. Umbrellas
 * flutter out of step, by where they stand.
 */
function addFlutter<T extends THREE.Material>(material: T, time: { value: number }): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFlapTime = time;
    shader.uniforms.uWindDirection = { value: WIND_DIRECTION };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${FLUTTER_HEADER}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${FLUTTER_VERTEX}`);
  };
  return material;
}

const FLUTTER_HEADER = /* glsl */ `
attribute float flap;
attribute float flapPhase;
uniform float uFlapTime;
uniform vec3 uWindDirection;
`;

const FLUTTER_VERTEX = /* glsl */ `
if (flap > 0.0) {
  vec3 origin = modelMatrix[3].xyz;
  // Out of step with neighbors, by where it stands (see wind.ts).
  float phase = origin.x * 0.37 + origin.z * 0.21;
  float t = uFlapTime;
  float gust = 0.55 + 0.45 * sin(t * 0.31 + phase * 0.5);
  float push = gust * (0.6 + 0.4 * sin(t * 1.7 + phase + flapPhase));
  float flutter = 0.6 * sin(t * 6.1 + flapPhase * 1.3 + phase) + 0.4 * sin(t * 9.7 + flapPhase * 2.1);
  vec3 outward = normalize(mat3(modelMatrix) * vec3(transformed.x, 0.0, transformed.z));
  // The bottom edge swings the most; the top stays sewn to the rim.
  float swing = flap * flap;
  vec3 offset = uWindDirection * 0.14 * push + outward * 0.06 * gust * flutter;
  // Pushed out sideways, a flap also lifts a little.
  offset.y += 0.06 * push * max(0.0, dot(outward, uWindDirection));
  transformed += inverse(mat3(modelMatrix)) * offset * swing;
}
`;

/** Every umbrella on the beach, standing on the sand; `update` flutters their flaps in the wind. */
export class Umbrellas {
  readonly group = new THREE.Group();
  /** Seconds of wind so far, shared by every canopy material's shader. */
  readonly #time = { value: 0 };

  constructor(specs: readonly UmbrellaSpec[], groundHeight: (x: number, z: number) => number) {
    const canopyGeometry = createCanopyGeometry();
    const poleGeometry = new THREE.CylinderGeometry(0.035, 0.045, POLE_HEIGHT, 6).translate(0, POLE_HEIGHT / 2, 0);
    const poleMaterial = new THREE.MeshStandardMaterial({ color: 0xd8d8d0, metalness: 0.4, roughness: 0.5 });
    const tipGeometry = new THREE.SphereGeometry(0.05, 6, 4).translate(0, RISE + 0.03, 0);
    // So the flaps' shadows flutter along with them.
    const depthMaterial = addFlutter(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), this.#time);
    // Umbrellas with the same design share one material and texture.
    const materials = new Map<string, THREE.MeshStandardMaterial>();

    specs.forEach(({ x, z, color }, index) => {
      const design = umbrellaDesign(index, color);
      const key = JSON.stringify(design);
      let material = materials.get(key);
      if (!material) {
        const map = createProceduralTexture((options) => createCanopyPixels({ ...options, design }));
        material = addFlutter(new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.9 }), this.#time);
        materials.set(key, material);
      }

      const pole = new THREE.Mesh(poleGeometry, poleMaterial);
      pole.castShadow = true;
      const canopy = new THREE.Mesh(canopyGeometry, material);
      canopy.customDepthMaterial = depthMaterial;
      canopy.add(new THREE.Mesh(tipGeometry, poleMaterial));
      canopy.position.y = RIM_HEIGHT;
      // Turn each one so their panels and prints don't all line up.
      canopy.rotation.y = index * 2.39996;
      canopy.castShadow = true;
      canopy.receiveShadow = true;

      const root = new THREE.Group();
      root.position.set(x, groundHeight(x, z), z);
      root.add(pole, canopy);
      this.group.add(root);
    });
  }

  /** Seconds of wind so far. */
  get time(): number {
    return this.#time.value;
  }

  /** Blows the wind on: the canopies' shaders flutter their flaps by this time. */
  update(delta: number): void {
    this.#time.value += delta;
  }
}
