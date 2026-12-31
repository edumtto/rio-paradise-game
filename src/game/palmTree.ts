import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createBarkPixels, createFrondPixels } from "./proceduralTextures.ts";
import { sphereBlocks, type Occluder } from "./occlusion.ts";
import { createRandom } from "./random.ts";
import type { PalmSpec } from "./scenario.ts";
import { createProceduralTexture } from "./textures.ts";

// Procedural coconut palms, like the ones along Copacabana: a tall, slender,
// slightly leaning trunk under a dense crown of arching fronds whose leaflets
// hang down from the stem, with a few dry fronds and coconuts below. A handful
// of seeded shapes are built once and shared, each palm turning and scaling
// one to its own height.

/** Trunk height of the built geometry; palms scale it to their spec's height. */
export const PALM_TRUNK_HEIGHT = 6.5;
const VARIANT_COUNT = 4;

const TRUNK_SEGMENTS = 18;
const TRUNK_SIDES = 9;
const BASE_RADIUS = 0.17;
const TOP_RADIUS = 0.12;
/** Extra radius where the trunk flares into the ground. */
const BASE_FLARE = 0.08;
/** Trunk length covered by one repeat of the bark texture (four rings). */
const BARK_TILE_LENGTH = 1;

const FROND_SEGMENTS = 12;
/** How much dry fronds give in the wind compared with living ones. */
const DEAD_FROND_FLEX = 0.4;
/** Direction the wind blows toward, in world space: in off the sea, a little along the beach. */
const WIND_DIRECTION = new THREE.Vector3(0.35, 0, 1).normalize();
const COCONUT_COLOR = 0x6b5a2a;

/** One frond: where it points, how long it is and how it bends and hangs. */
interface FrondShape {
  yaw: number;
  /** Angle above horizontal at the base. */
  pitch: number;
  length: number;
  /** How quickly it bends down along its length. */
  droop: number;
  halfWidth: number;
  /** How far the edges hang below the stem, as a fraction of the half width. */
  fold: number;
  /** Twist around the stem, so fronds don't all lie flat. */
  roll: number;
}

export interface PalmGeometry {
  /** Trunk and the leaf bases on top; UVs for the bark texture. */
  trunk: THREE.BufferGeometry;
  /**
   * Every living frond in one geometry; UVs for the frond texture, plus `sway`
   * (how far each vertex moves in the wind: 0 at the stem's base, 1 at the tip)
   * and `swayPhase` (each frond's own timing).
   */
  fronds: THREE.BufferGeometry;
  /** Dry fronds hanging under the crown, stiffer in the wind; attributes as `fronds`. */
  deadFronds: THREE.BufferGeometry;
  coconuts: THREE.BufferGeometry;
}

/** Builds one palm shape with its base at the origin, leaning toward +X. */
export function createPalmGeometry(seed: number): PalmGeometry {
  const random = createRandom(seed);
  const lean = 0.4 + random() * 0.8;
  // A gentle S: the trunk leans out, then straightens toward the crown.
  const curve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(lean * 0.1, PALM_TRUNK_HEIGHT * 0.35, 0),
    new THREE.Vector3(lean * 0.9, PALM_TRUNK_HEIGHT * 0.7, 0),
    new THREE.Vector3(lean, PALM_TRUNK_HEIGHT, 0)
  );
  const top = curve.getPoint(1);
  const { living, dead } = createCrownShapes(random);

  return {
    trunk: createTrunk(curve, top),
    fronds: createFronds(living, top, 1),
    deadFronds: createFronds(dead, top, DEAD_FROND_FLEX),
    coconuts: createCoconuts(random, top),
  };
}

/**
 * Upright spear fronds close the top of the crown, the others fan out from
 * rising to drooping, and a few dry ones hang down along the trunk.
 */
function createCrownShapes(random: () => number): { living: FrondShape[]; dead: FrondShape[] } {
  const living: FrondShape[] = [];
  const dead: FrondShape[] = [];
  const jitter = (amount: number) => (random() - 0.5) * amount;

  const spears = 2 + Math.floor(random() * 2);
  for (let i = 0; i < spears; i++) {
    living.push({
      yaw: random() * Math.PI * 2,
      pitch: 1.15 + random() * 0.25,
      length: 1.8 + random() * 0.6,
      droop: 0.03,
      halfWidth: 0.35,
      fold: 1.3,
      roll: jitter(0.4),
    });
  }

  const count = 16 + Math.floor(random() * 5);
  for (let i = 0; i < count; i++) {
    // From young and rising to old and drooping; golden-angle yaws spread them evenly.
    const age = i / (count - 1);
    const length = 3.8 + random() * 0.8;
    living.push({
      yaw: i * 2.39996 + jitter(0.3),
      pitch: 1.0 - age * 0.8 + jitter(0.15),
      length,
      // Older fronds arch over and hang their outer half down. Dividing by the
      // length keeps the drop at the tip in proportion to the frond.
      droop: (0.3 + age * 0.6 + random() * 0.1) / length,
      halfWidth: 0.9,
      fold: 1.0,
      roll: jitter(0.7),
    });
  }

  const deadCount = 2 + Math.floor(random() * 2);
  for (let i = 0; i < deadCount; i++) {
    dead.push({
      yaw: random() * Math.PI * 2,
      pitch: -1.1 - random() * 0.25,
      length: 2.2 + random() * 0.6,
      droop: 0.03,
      halfWidth: 0.5,
      fold: 1.2,
      roll: jitter(0.6),
    });
  }

  return { living, dead };
}

function createTrunk(curve: THREE.Curve<THREE.Vector3>, top: THREE.Vector3): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const length = curve.getLength();
  // The curve lies in the XY plane, so Z is always perpendicular to it.
  const across = new THREE.Vector3(0, 0, 1);
  const other = new THREE.Vector3();

  for (let i = 0; i <= TRUNK_SEGMENTS; i++) {
    const t = i / TRUNK_SEGMENTS;
    const center = curve.getPoint(t);
    other.crossVectors(curve.getTangent(t), across).normalize();
    const radius =
      TOP_RADIUS + (BASE_RADIUS - TOP_RADIUS) * Math.pow(1 - t, 1.5) + BASE_FLARE * Math.max(0, 1 - t * 16);

    for (let j = 0; j <= TRUNK_SIDES; j++) {
      const angle = (j / TRUNK_SIDES) * Math.PI * 2;
      positions.push(
        center.x + radius * (Math.cos(angle) * other.x + Math.sin(angle) * across.x),
        center.y + radius * (Math.cos(angle) * other.y + Math.sin(angle) * across.y),
        center.z + radius * (Math.cos(angle) * other.z + Math.sin(angle) * across.z)
      );
      uvs.push((j / TRUNK_SIDES) * 2, (t * length) / BARK_TILE_LENGTH);
    }
  }

  const row = TRUNK_SIDES + 1;
  for (let i = 0; i < TRUNK_SEGMENTS; i++) {
    for (let j = 0; j < TRUNK_SIDES; j++) {
      const a = i * row + j;
      // Counterclockwise seen from outside, so the faces point outward.
      indices.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }

  const trunk = new THREE.BufferGeometry();
  trunk.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  trunk.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  trunk.setIndex(indices);
  trunk.computeVertexNormals();

  // Leaf bases widening into the crown, hidden among the fronds.
  const leafBases = new THREE.CylinderGeometry(TOP_RADIUS * 2, TOP_RADIUS, 0.6, TRUNK_SIDES);
  leafBases.translate(top.x, top.y - 0.3, top.z);

  return mergeGeometries([trunk, leafBases])!;
}

/**
 * Each frond is a strip folded into a steep V along its stem, so its leaflets
 * hang down like a roof, bending under its own weight. The texture's leaflets
 * give it its outline.
 */
function createFronds(shapes: readonly FrondShape[], top: THREE.Vector3, flex: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const sway: number[] = [];
  const swayPhase: number[] = [];
  const indices: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);

  for (const { yaw, pitch, length, droop, halfWidth, fold, roll } of shapes) {
    const outward = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
    const direction = outward.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(up, Math.sin(pitch));
    const flatSide = new THREE.Vector3(-outward.z, 0, outward.x);
    // Fronds sprout around the leaf bases rather than from a single point.
    const base = top.clone().addScaledVector(outward, 0.1).addScaledVector(up, 0.05);
    const first = positions.length / 3;

    for (let i = 0; i <= FROND_SEGMENTS; i++) {
      const s = i / FROND_SEGMENTS;
      const distance = s * length;
      const stem = base.clone().addScaledVector(direction, distance).addScaledVector(up, -droop * distance * distance);
      const tangent = direction.clone().addScaledVector(up, -2 * droop * distance).normalize();
      // Upper side of the frond: up while it rises, outward once it hangs.
      const normal = new THREE.Vector3().crossVectors(flatSide, tangent).normalize();
      const side = flatSide.clone().multiplyScalar(Math.cos(roll)).addScaledVector(normal, Math.sin(roll));
      normal.multiplyScalar(Math.cos(roll)).addScaledVector(flatSide, -Math.sin(roll));

      for (const [edge, u] of [[-1, 0], [0, 0.5], [1, 1]] as const) {
        const point = stem
          .clone()
          .addScaledVector(side, edge * halfWidth)
          .addScaledVector(normal, -Math.abs(edge) * fold * halfWidth);
        positions.push(point.x, point.y, point.z);
        uvs.push(u, s);
        // Stiff near the trunk, bending more and more toward the tip.
        sway.push(flex * s * s);
        swayPhase.push(yaw * 1.7 + length);
      }
    }

    for (let i = 0; i < FROND_SEGMENTS; i++) {
      for (let column = 0; column < 2; column++) {
        const a = first + i * 3 + column;
        indices.push(a, a + 1, a + 3, a + 1, a + 4, a + 3);
      }
    }
  }

  const fronds = new THREE.BufferGeometry();
  fronds.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  fronds.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  fronds.setAttribute("sway", new THREE.Float32BufferAttribute(sway, 1));
  fronds.setAttribute("swayPhase", new THREE.Float32BufferAttribute(swayPhase, 1));
  fronds.setIndex(indices);
  fronds.computeVertexNormals();
  return fronds;
}

function createCoconuts(random: () => number, top: THREE.Vector3): THREE.BufferGeometry {
  const count = 4 + Math.floor(random() * 4);
  const coconuts = Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2 + random() * 0.5;
    const coconut = new THREE.SphereGeometry(0.11, 8, 6);
    coconut.translate(
      top.x + Math.cos(angle) * 0.24,
      top.y - 0.3 - random() * 0.15,
      top.z + Math.sin(angle) * 0.24
    );
    return coconut;
  });
  return mergeGeometries(coconuts)!;
}

function createFrondMaterial(palette: "green" | "dry"): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: createProceduralTexture((options) => createFrondPixels({ ...options, palette })),
    alphaTest: 0.5,
    side: THREE.DoubleSide,
  });
}

/** Draws a frond's shadow with its leaflet cutouts, swaying along with it. */
function createFrondDepthMaterial(frond: THREE.MeshStandardMaterial, windTime: { value: number }): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: frond.map, alphaTest: 0.5 });
  return addWind(material, windTime);
}

/**
 * Bends a frond material's vertices in the wind, each by its `sway` attribute:
 * slow gusts that come and go, a swing at each frond's own pace, and a quicker
 * flutter on top. Palms sway out of step, by where they stand.
 */
function addWind<T extends THREE.Material>(material: T, windTime: { value: number }): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windTime;
    shader.uniforms.uWindDirection = { value: WIND_DIRECTION };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${WIND_HEADER}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${WIND_VERTEX}`);
  };
  return material;
}

const WIND_HEADER = /* glsl */ `
attribute float sway;
attribute float swayPhase;
uniform float uWindTime;
uniform vec3 uWindDirection;
`;

const WIND_VERTEX = /* glsl */ `
vec3 palmOrigin = modelMatrix[3].xyz;
float palmPhase = palmOrigin.x * 0.37 + palmOrigin.z * 0.21;
float gust = 0.6 + 0.4 * sin(uWindTime * 0.31 + palmPhase * 0.5);
float swing = 0.7 * sin(uWindTime * 1.1 + palmPhase + swayPhase) + 0.3 * sin(uWindTime * 2.3 + swayPhase * 1.9);
float flutter = sin(uWindTime * 4.3 + swayPhase * 3.1 + palmPhase);
// In world units, then into the palm's own (turned and scaled) space.
vec3 windOffset = gust * (uWindDirection * (0.1 + 0.16 * swing) + vec3(0.0, 0.05 * flutter, 0.0));
transformed += inverse(mat3(modelMatrix)) * windOffset * sway;
`;

/** Share of a crown's bounding radius that counts as blocking the view. */
const OCCLUDING_RADIUS = 0.7;

/**
 * Meshes for every palm, standing on the ground height under it. Shapes and
 * textures are shared between palms. Each crown is an occluder (see
 * occlusion.ts), so tall palms never hide the player.
 */
export class PalmTrees {
  readonly group = new THREE.Group();
  /** One per palm: its crown, which fades while it hides the character. */
  readonly occluders: Occluder[] = [];
  /** Seconds of wind so far, shared by every frond material's shader. */
  readonly #windTime = { value: 0 };

  constructor(specs: readonly PalmSpec[], groundHeight: (x: number, z: number) => number) {
    const variants = Array.from({ length: VARIANT_COUNT }, (_, i) => createPalmGeometry(i + 1));

    const bark = createProceduralTexture(createBarkPixels, 128);
    bark.wrapS = THREE.RepeatWrapping;
    bark.wrapT = THREE.RepeatWrapping;
    const trunkMaterial = new THREE.MeshStandardMaterial({ map: bark });
    const frondMaterial = createFrondMaterial("green");
    const deadFrondMaterial = createFrondMaterial("dry");
    const frondDepthMaterials = new Map<THREE.Material, THREE.MeshDepthMaterial>([
      [frondMaterial, createFrondDepthMaterial(frondMaterial, this.#windTime)],
      [deadFrondMaterial, createFrondDepthMaterial(deadFrondMaterial, this.#windTime)],
    ]);
    const coconutMaterial = new THREE.MeshStandardMaterial({ color: COCONUT_COLOR });

    specs.forEach(({ x, z, height }, index) => {
      const { trunk, fronds, deadFronds, coconuts } = variants[index % VARIANT_COUNT]!;
      // Each palm's crown fades on its own, so it gets its own copies (clone drops onBeforeCompile).
      const crownMaterials = [frondMaterial, deadFrondMaterial].map((m) => addWind(m.clone(), this.#windTime));
      const root = new THREE.Group();

      for (const [geometry, material, depthMaterial] of [
        [trunk, trunkMaterial],
        [fronds, crownMaterials[0]!, frondDepthMaterials.get(frondMaterial)],
        [deadFronds, crownMaterials[1]!, frondDepthMaterials.get(deadFrondMaterial)],
        [coconuts, coconutMaterial],
      ] as const) {
        const mesh = new THREE.Mesh(geometry, material);
        if (depthMaterial) mesh.customDepthMaterial = depthMaterial;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        root.add(mesh);
      }

      root.position.set(x, groundHeight(x, z), z);
      // The golden angle spreads lean directions evenly along the beach.
      root.rotation.y = index * 2.39996;
      root.scale.setScalar(height / PALM_TRUNK_HEIGHT);
      root.updateMatrixWorld();
      this.group.add(root);

      fronds.computeBoundingSphere();
      const sphere = fronds.boundingSphere!;
      this.occluders.push({
        materials: crownMaterials,
        blocks: sphereBlocks(root.localToWorld(sphere.center.clone()), sphere.radius * root.scale.x * OCCLUDING_RADIUS),
      });
    });
  }

  /** Seconds of wind so far. */
  get windTime(): number {
    return this.#windTime.value;
  }

  /** Blows the wind on: the fronds' shaders sway them by this time. */
  update(delta: number): void {
    this.#windTime.value += delta;
  }
}
