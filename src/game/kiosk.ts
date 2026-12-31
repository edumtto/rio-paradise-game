import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { boxBlocks, type Occluder } from "./occlusion.ts";
import { createKioskCabinetPixels, createKioskCounterPixels, createKioskSignPixels } from "./proceduralTextures.ts";
import type { KioskSpec } from "./scenario.ts";
import { createProceduralTexture } from "./textures.ts";

// The kiosks along Copacabana's sidewalk: a round counter, white with wooden
// stripes and a glass top, with cabinets and stocked shelves around the inside; a ring of menu boards above it;
// and a wide square roof on slim posts, white with colored ridges and trim,
// topped with a small raised lantern.

/** Radius of the round counter; the scenario keeps a collider around it. */
export const KIOSK_RADIUS = 1.3;
const PAD_RADIUS = 1.8;
const COUNTER_HEIGHT = 1.0;
/** Inner edge of the glass countertop, which runs around the counter and leaves the inside open. */
const COUNTERTOP_INNER_RADIUS = 0.9;
/** The cabinets and shelves line the counter's inside, this far in from its outer face. */
const CABINET_RADIUS = KIOSK_RADIUS - 0.08;
const SIGN_RADIUS = 1.5;
const SIGN_BOTTOM = 2.25;
const SIGN_HEIGHT = 0.45;
/** Height of the roof's edge, half the width of its square, and how high it peaks. */
export const EAVE_HEIGHT = 2.95;
export const ROOF_HALF_WIDTH = 2.2;
const ROOF_RISE = 0.6;
const LANTERN_HALF_WIDTH = 0.55;
const LANTERN_RISE = 0.3;
/** Height of the riser lifting the lantern above the roof. */
const LANTERN_GAP = 0.2;
const POST_RADIUS = 1.35;
const SEGMENTS = 32;

const COLORS = {
  pad: 0xd9d6cf,
  glass: 0x9fc9c8,
  metal: 0xd8d8d0,
  roof: 0xf4f4f0,
} as const;

/** A square pyramid with its base corners at (±halfWidth, 0, ±halfWidth), peaking at `rise`. */
function squarePyramid(halfWidth: number, rise: number): THREE.BufferGeometry {
  // A four-sided cone has its corners on the axes; turned 45° they sit on the diagonals.
  const geometry = new THREE.ConeGeometry(halfWidth * Math.SQRT2, rise, 4, 1, true, Math.PI / 4);
  geometry.translate(0, rise / 2, 0);
  return geometry.toNonIndexed(); // flat faces, like the roof's panels
}

/** A thin bar from `start` to `end`, `width` wide and `height` tall. */
function bar(start: THREE.Vector3, end: THREE.Vector3, width: number, height: number): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(width, height, start.distanceTo(end));
  const placement = new THREE.Object3D();
  placement.position.copy(start).add(end).multiplyScalar(0.5);
  placement.lookAt(end);
  placement.updateMatrix();
  return geometry.applyMatrix4(placement.matrix);
}

interface KioskParts {
  pad: THREE.BufferGeometry;
  counter: THREE.BufferGeometry;
  countertop: THREE.BufferGeometry;
  /** Cabinets and shelves around the inside of the counter, facing in. */
  cabinets: THREE.BufferGeometry;
  sign: THREE.BufferGeometry;
  post: THREE.BufferGeometry;
  roof: THREE.BufferGeometry;
  /** Ridges down the roof's corners, trim around its edge and the lantern's riser. */
  trim: THREE.BufferGeometry;
  lantern: THREE.BufferGeometry;
}

/** The kiosk's parts, centered on its spot with the ground at y = 0. */
export function createKioskParts(): KioskParts {
  const counter = new THREE.CylinderGeometry(KIOSK_RADIUS, KIOSK_RADIUS, COUNTER_HEIGHT, SEGMENTS, 1, true);
  counter.translate(0, COUNTER_HEIGHT / 2 + 0.04, 0);

  const sign = new THREE.CylinderGeometry(SIGN_RADIUS, SIGN_RADIUS, SIGN_HEIGHT, SEGMENTS, 1, true);
  sign.translate(0, SIGN_BOTTOM + SIGN_HEIGHT / 2, 0);

  const roof = squarePyramid(ROOF_HALF_WIDTH, ROOF_RISE).translate(0, EAVE_HEIGHT, 0);
  const peak = new THREE.Vector3(0, EAVE_HEIGHT + ROOF_RISE, 0);
  const corners = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ].map(([x, z]) => new THREE.Vector3(x! * ROOF_HALF_WIDTH, EAVE_HEIGHT, z! * ROOF_HALF_WIDTH));
  // Low enough that the riser's corners, farther out than its sides, still meet the sloping roof.
  const riserBottom = EAVE_HEIGHT + ROOF_RISE * (1 - (LANTERN_HALF_WIDTH * Math.SQRT2) / ROOF_HALF_WIDTH);
  const riserTop = EAVE_HEIGHT + ROOF_RISE + LANTERN_GAP - 0.1;
  const trim = mergeGeometries([
    ...corners.map((corner) => bar(corner, peak, 0.09, 0.05).translate(0, 0.03, 0)),
    // A fascia hanging below the roof's edge on each side.
    ...corners.map((corner, i) => bar(corner, corners[(i + 1) % 4]!, 0.06, 0.24).translate(0, -0.08, 0)),
    new THREE.BoxGeometry(LANTERN_HALF_WIDTH * 2, riserTop - riserBottom, LANTERN_HALF_WIDTH * 2).translate(
      0,
      (riserBottom + riserTop) / 2,
      0
    ),
  ])!;

  return {
    pad: new THREE.CylinderGeometry(PAD_RADIUS, PAD_RADIUS, 0.04, SEGMENTS).translate(0, 0.02, 0),
    counter,
    cabinets: new THREE.CylinderGeometry(CABINET_RADIUS, CABINET_RADIUS, COUNTER_HEIGHT, SEGMENTS, 1, true).translate(
      0,
      COUNTER_HEIGHT / 2 + 0.04,
      0
    ),
    countertop: new THREE.RingGeometry(COUNTERTOP_INNER_RADIUS, KIOSK_RADIUS + 0.12, SEGMENTS)
      .rotateX(-Math.PI / 2)
      .translate(0, COUNTER_HEIGHT + 0.05, 0),
    sign,
    post: new THREE.CylinderGeometry(0.04, 0.04, EAVE_HEIGHT - COUNTER_HEIGHT, 6).translate(
      0,
      (COUNTER_HEIGHT + EAVE_HEIGHT) / 2,
      0
    ),
    roof,
    trim,
    lantern: squarePyramid(LANTERN_HALF_WIDTH + 0.08, LANTERN_RISE).translate(0, riserTop, 0),
  };
}

/**
 * Every kiosk on the sidewalk. Each roof is an occluder (see occlusion.ts), so
 * walking under one never hides the player.
 */
export class Kiosks {
  readonly group = new THREE.Group();
  /** One per kiosk: its roof, which fades while it hides the character. */
  readonly occluders: Occluder[] = [];

  constructor(specs: readonly KioskSpec[], groundHeight: (x: number, z: number) => number) {
    const parts = createKioskParts();
    const material = (color: number) => new THREE.MeshStandardMaterial({ color });
    // The sign band is an open ring, so its inner face shows inside the kiosk.
    const textured = (texture: THREE.Texture, side: THREE.Side) => new THREE.MeshStandardMaterial({ map: texture, side });
    const shared = {
      pad: material(COLORS.pad),
      counter: textured(createProceduralTexture(createKioskCounterPixels, 128), THREE.FrontSide),
      // Solid, polished glass: glossy but not see-through.
      countertop: new THREE.MeshStandardMaterial({
        color: COLORS.glass,
        roughness: 0.08,
        metalness: 0.2,
        side: THREE.DoubleSide,
      }),
      // Seen from inside the counter, so the cylinder's back faces are the ones drawn.
      cabinets: textured(createProceduralTexture(createKioskCabinetPixels), THREE.BackSide),
      sign: textured(createProceduralTexture(createKioskSignPixels), THREE.DoubleSide),
      metal: new THREE.MeshStandardMaterial({ color: COLORS.metal, metalness: 0.4, roughness: 0.5 }),
    };

    for (const { x, z, roofColor } of specs) {
      const root = new THREE.Group();
      root.position.set(x, groundHeight(x, z), z);

      const add = (geometry: THREE.BufferGeometry, mat: THREE.Material) => {
        const mesh = new THREE.Mesh(geometry, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        root.add(mesh);
        return mesh;
      };

      add(parts.pad, shared.pad).castShadow = false;
      add(parts.counter, shared.counter);
      add(parts.countertop, shared.countertop).castShadow = false;
      add(parts.cabinets, shared.cabinets);
      add(parts.sign, shared.sign);
      for (let i = 0; i < 4; i++) {
        const angle = Math.PI / 4 + (i * Math.PI) / 2;
        add(parts.post, shared.metal).position.set(Math.cos(angle) * POST_RADIUS, 0, Math.sin(angle) * POST_RADIUS);
      }

      // Each roof fades on its own, so it gets its own materials. The underside
      // (seen from below, through the open cone) takes the trim color.
      const roofMaterials = [
        new THREE.MeshStandardMaterial({ color: COLORS.roof, flatShading: true }),
        new THREE.MeshStandardMaterial({ color: roofColor, side: THREE.BackSide }),
        material(roofColor),
      ];
      add(parts.roof, roofMaterials[0]!);
      add(parts.roof, roofMaterials[1]!).position.y = -0.01;
      add(parts.trim, roofMaterials[2]!);
      add(parts.lantern, roofMaterials[0]!);

      root.updateMatrixWorld();
      this.group.add(root);

      const ground = root.position.y;
      const roofBox = new THREE.Box3(
        new THREE.Vector3(x - ROOF_HALF_WIDTH, ground + EAVE_HEIGHT - 0.35, z - ROOF_HALF_WIDTH),
        new THREE.Vector3(x + ROOF_HALF_WIDTH, ground + EAVE_HEIGHT + ROOF_RISE + LANTERN_GAP + LANTERN_RISE, z + ROOF_HALF_WIDTH)
      );
      this.occluders.push({ materials: roofMaterials, blocks: boxBlocks(roofBox) });
    }
  }
}
