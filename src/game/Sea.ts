import * as THREE from "three";
import { beachHeightAt, waterLevel, type Beach } from "./beach.ts";
import { SURF_WIDTH, maxReachZ, surfAt } from "./surf.ts";

/** Rows of the water mesh far from the shore, as distances out to sea; it is flat there. */
const OFFSHORE_ROWS = [200, 100, 50, 30, 20];
/** Water starts following the sand's rows this far out, a little before the break. */
const NEAR_SHORE = SURF_WIDTH + 3;
/** Keeps the water just above the sand it covers, so they never cut into each other. */
const LIFT = 0.03;
/** Spacing along the beach of the surf samples sent to the shader every frame. */
const SAMPLE_STEP = 1;

export interface SeaGrid {
  /** Where the sand mesh's columns start and how far apart they are, so the water lines up. */
  minX: number;
  stepX: number;
  columns: number;
  /** Row spacing of the sand mesh, whose rows start at the back of the beach. */
  stepZ: number;
}

const COLORS = {
  deep: 0x17646f,
  shallow: 0x3fb0a0,
  foam: 0xf4f9f8,
  // Darkens the sand a wave just left behind.
  sheen: 0x8a7350,
} as const;

/**
 * The sea and the surf on the sand. Every frame `update` samples the surf along
 * the beach into a small texture (front, sheen, breaker, strength per column),
 * and the water's shader draws foam and the wash on the sand from it.
 */
export class Sea {
  readonly mesh: THREE.Mesh;
  /** One texel per sample along the beach: RGBA = front, sheen, breaker, breaker strength. */
  readonly surfTexture: THREE.DataTexture;

  readonly #beach: Beach;
  readonly #samples: Uint8Array;
  readonly #sampleMinX: number;
  readonly #reach: number;
  readonly #time = { value: 0 };
  #elapsed = 0;

  constructor(beach: Beach, grid: SeaGrid) {
    this.#beach = beach;
    this.#reach = maxReachZ(beach) - beach.shorelineZ;

    const span = grid.columns * grid.stepX;
    const samples = Math.ceil(span / SAMPLE_STEP) + 1;
    this.#sampleMinX = grid.minX;
    this.#samples = new Uint8Array(samples * 4);
    this.surfTexture = new THREE.DataTexture(this.#samples, samples, 1);
    this.surfTexture.magFilter = THREE.LinearFilter;
    this.surfTexture.minFilter = THREE.LinearFilter;

    this.mesh = new THREE.Mesh(this.#createGeometry(grid), this.#createMaterial(span));
    this.mesh.receiveShadow = true;
    this.update(0);
  }

  /** Seconds since the sea was created. */
  get time(): number {
    return this.#elapsed;
  }

  /** Advances the waves and resamples the surf along the beach. */
  update(delta: number): void {
    this.#elapsed += delta;
    this.#time.value = this.#elapsed;

    const beach = this.#beach;
    const data = this.#samples;
    const toByte = (share: number) => Math.round(THREE.MathUtils.clamp(share, 0, 1) * 255);

    for (let i = 0; i < data.length / 4; i++) {
      const surf = surfAt(beach, this.#sampleMinX + i * SAMPLE_STEP, this.#elapsed);
      data[i * 4] = toByte((surf.front - beach.shorelineZ) / this.#reach);
      data[i * 4 + 1] = toByte((surf.sheen - beach.shorelineZ) / this.#reach);
      data[i * 4 + 2] = toByte(1 - (beach.shorelineZ - surf.breaker) / SURF_WIDTH);
      data[i * 4 + 3] = toByte(surf.breakerStrength);
    }
    this.surfTexture.needsUpdate = true;
  }

  /** Flat out at sea, then lying on the sand up to where the highest wave reaches. */
  #createGeometry(grid: SeaGrid): THREE.BufferGeometry {
    const beach = this.#beach;
    const rowsZ = OFFSHORE_ROWS.map((distance) => beach.shorelineZ - distance);
    // Same rows as the sand mesh, so the water lies on it exactly.
    const firstRow = Math.ceil((beach.backZ - beach.shorelineZ + NEAR_SHORE) / grid.stepZ);
    for (let row = firstRow; beach.backZ - row * grid.stepZ <= maxReachZ(beach) + grid.stepZ; row--) {
      rowsZ.push(beach.backZ - row * grid.stepZ);
    }

    const positions: number[] = [];
    for (const z of rowsZ) {
      const height = Math.max(waterLevel(beach), beachHeightAt(beach, z)) + LIFT;
      for (let column = 0; column <= grid.columns; column++) {
        positions.push(grid.minX + column * grid.stepX, height, z);
      }
    }

    const indices: number[] = [];
    const width = grid.columns + 1;
    for (let row = 0; row < rowsZ.length - 1; row++) {
      for (let column = 0; column < grid.columns; column++) {
        const a = row * width + column;
        // Rows run toward the shore (+Z), so this winding faces up.
        indices.push(a, a + width, a + 1, a + 1, a + width, a + width + 1);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  }

  #createMaterial(span: number): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ color: COLORS.deep, roughness: 0.35, transparent: true });
    const uniforms = {
      uTime: this.#time,
      uSurf: { value: this.surfTexture },
      uSurfMinX: { value: this.#sampleMinX },
      uSurfSpan: { value: span },
      uShoreZ: { value: this.#beach.shorelineZ },
      uReach: { value: this.#reach },
      uSurfWidth: { value: SURF_WIDTH },
      uDeep: { value: new THREE.Color(COLORS.deep) },
      uShallow: { value: new THREE.Color(COLORS.shallow) },
      uFoam: { value: new THREE.Color(COLORS.foam) },
      uSheen: { value: new THREE.Color(COLORS.sheen) },
    };

    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vSea;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSea = (modelMatrix * vec4(transformed, 1.0)).xz;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${FRAGMENT_HEADER}`)
        .replace("#include <color_fragment>", FRAGMENT_COLOR)
        .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>\n${FRAGMENT_RIPPLES}`);
    };
    return material;
  }
}

const FRAGMENT_HEADER = /* glsl */ `
varying vec2 vSea;
uniform float uTime;
uniform sampler2D uSurf;
uniform float uSurfMinX;
uniform float uSurfSpan;
uniform float uShoreZ;
uniform float uReach;
uniform float uSurfWidth;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uSheen;

float seaHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float seaNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(seaHash(i), seaHash(i + vec2(1.0, 0.0)), f.x),
    mix(seaHash(i + vec2(0.0, 1.0)), seaHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

// Lacy foam pattern, drifting slowly.
float seaLace(vec2 p) {
  return 0.6 * seaNoise(p * vec2(0.9, 1.8) + vec2(uTime * 0.15, 0.0))
       + 0.4 * seaNoise(p * vec2(2.3, 4.1) - vec2(0.0, uTime * 0.3));
}
`;

const FRAGMENT_COLOR = /* glsl */ `
vec4 surf = texture2D(uSurf, vec2((vSea.x - uSurfMinX) / uSurfSpan, 0.5));
float front = uShoreZ + surf.r * uReach;
float sheen = uShoreZ + surf.g * uReach;
float breaker = uShoreZ - uSurfWidth * (1.0 - surf.b);
float z = vSea.y;
float lace = seaLace(vSea);
// The wash front is ragged, not a straight line.
front += (lace - 0.5) * 0.35 * smoothstep(0.0, 0.1, surf.r);

if (z > front) {
  // Bare sand: only darkened where a wave just slid back from.
  if (z > sheen) discard;
  diffuseColor = vec4(uSheen, 0.35 * smoothstep(0.0, 0.6, sheen - z));
} else {
  float offshore = uShoreZ - z;
  vec3 water = mix(uShallow, uDeep, smoothstep(-2.0, 25.0, offshore));
  // Thin at the shore and on the sand, so the sand shows through.
  float alpha = mix(0.55, 1.0, smoothstep(0.0, 6.0, offshore));

  // Foam along the wash front, thickest while the wave rushes up.
  float toFront = front - z;
  float frontFoam = (1.0 - smoothstep(0.1, 0.5 + 1.2 * lace, toFront)) * mix(0.6, 1.0, surf.r);
  // The band rolling in from the break, with a lacy trail behind it.
  float band = 1.0 - smoothstep(0.3, 1.0 + 1.5 * lace, abs(z - breaker));
  float trail = (1.0 - smoothstep(0.0, 4.0, breaker - z)) * step(z, breaker) * smoothstep(0.45, 0.75, lace);
  float rolling = max(band, 0.7 * trail) * surf.a;
  // Streaks of old foam all over the surf zone.
  float streakLace = seaNoise(vSea * vec2(0.8, 2.6) + vec2(uTime * 0.2, -uTime * 0.25));
  float streaks = smoothstep(0.72, 0.92, streakLace) * (1.0 - smoothstep(1.0, uSurfWidth + 1.0, offshore)) * 0.5;

  float foam = clamp(max(max(frontFoam, rolling), streaks), 0.0, 1.0);
  diffuseColor = vec4(mix(water, uFoam, foam), max(alpha, foam * 0.95));
}
`;

// Gentle moving ripples, so the sun glints on the water.
const FRAGMENT_RIPPLES = /* glsl */ `
vec2 ripple = vec2(
  0.06 * sin(vSea.x * 0.7 + vSea.y * 0.3 + uTime * 1.3) + 0.04 * sin(vSea.x * 1.9 - vSea.y * 1.1 - uTime * 2.1),
  0.06 * cos(vSea.y * 0.9 - vSea.x * 0.2 + uTime * 1.1) + 0.04 * cos(vSea.y * 2.3 + vSea.x * 0.8 + uTime * 1.7)
);
normal = normalize(normal + (viewMatrix * vec4(ripple.x, 0.0, ripple.y, 0.0)).xyz);
`;
