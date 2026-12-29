import { boxAround, overlaps, type AABB } from "./collision.ts";

// Pure layout data for the beach scenario. World.ts turns it into meshes;
// keeping it free of three.js makes the layout easy to test.
//
// Along the Z axis, from the sea (negative Z) to the city (positive Z):
//   ocean | sand | beach sidewalk | avenue | blocks of buildings split by streets

/** Flat ground patch drawn slightly above the base ground. */
export interface Surface {
  rect: AABB;
  color: number;
  elevation: number;
}

export interface BuildingSpec {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  color: number;
}

export interface PalmSpec {
  x: number;
  z: number;
  height: number;
}

export interface UmbrellaSpec {
  x: number;
  z: number;
  color: number;
}

export interface KioskSpec {
  x: number;
  z: number;
  roofColor: number;
}

export interface Scenario {
  /** Walkable area; the character is clamped inside it. */
  bounds: AABB;
  spawn: { x: number; z: number };
  surfaces: Surface[];
  roads: AABB[];
  buildings: BuildingSpec[];
  palms: PalmSpec[];
  umbrellas: UmbrellaSpec[];
  kiosks: KioskSpec[];
  colliders: AABB[];
}

export const COLORS = {
  sky: 0x9fd8f0,
  ocean: 0x2f8fc4,
  shallowWater: 0x5fc1d9,
  foam: 0xf2f7f7,
  sand: 0xead59e,
  beachSidewalk: 0xf2efe6,
  sidewalkPattern: 0x3a3a3a,
  asphalt: 0x4a4a4f,
  laneMarking: 0xf2c230,
  blockSidewalk: 0xbdbab3,
  palmTrunk: 0x8a6440,
  palmLeaves: 0x3f8f3a,
  kiosk: 0xfafafa,
} as const;

const BUILDING_COLORS = [0xf2e6d0, 0xe8c9a0, 0xd9a38f, 0xc9d6df, 0xa8c3b0, 0xf0d78c, 0xe0e0e0, 0xb7a99a];
const UMBRELLA_COLORS = [0xe94f37, 0xf6c445, 0x3a86ff, 0x2ec4b6, 0xff7eb6];
const KIOSK_ROOF_COLORS = [0x2a9d8f, 0xe76f51];

const BLOCK_WIDTH = 20;
const BLOCK_DEPTH = 16;
const STREET_WIDTH = 6;
const BLOCK_COLUMNS = 4;
const BLOCK_ROWS = 2;
/** Strip of sidewalk around each block before the buildings start. */
const BLOCK_INSET = 1.5;
const LOTS_PER_BLOCK = { columns: 3, rows: 2 };
const LOT_GAP = 0.6;

const HALF_WIDTH = (BLOCK_COLUMNS * BLOCK_WIDTH + (BLOCK_COLUMNS - 1) * STREET_WIDTH) / 2;
const SHORELINE_Z = -34;
const SIDEWALK_MIN_Z = -16;
const AVENUE_MIN_Z = -10;
const CITY_MIN_Z = 0;
const CITY_MAX_Z = CITY_MIN_Z + BLOCK_ROWS * (BLOCK_DEPTH + STREET_WIDTH);

/** Ground strips extend past the walkable area so the edges are hidden in the fog. */
const VISUAL_HALF_WIDTH = HALF_WIDTH + 30;

const PALM_SPACING = 8;
const PALM_Z = SIDEWALK_MIN_Z - 2;
const KIOSK_XS = [-36, -12, 12, 36];
const UMBRELLA_COUNT = 24;
const UMBRELLA_MIN_DISTANCE = 3.5;

/** Small seeded PRNG (mulberry32) so the layout is the same on every load. */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(random: () => number, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)]!;
}

function between(random: () => number, min: number, max: number): number {
  return min + random() * (max - min);
}

function strip(minZ: number, maxZ: number, halfWidth = VISUAL_HALF_WIDTH): AABB {
  return { minX: -halfWidth, maxX: halfWidth, minZ, maxZ };
}

function createBeachSurfaces(): Surface[] {
  const surfaces: Surface[] = [
    { rect: strip(SHORELINE_Z - 200, SHORELINE_Z, 300), color: COLORS.ocean, elevation: 0 },
    { rect: strip(SHORELINE_Z - 5, SHORELINE_Z, 300), color: COLORS.shallowWater, elevation: 0.01 },
    { rect: strip(SHORELINE_Z - 0.8, SHORELINE_Z, 300), color: COLORS.foam, elevation: 0.02 },
    { rect: strip(SHORELINE_Z, SIDEWALK_MIN_Z), color: COLORS.sand, elevation: 0.01 },
    { rect: strip(SIDEWALK_MIN_Z, AVENUE_MIN_Z), color: COLORS.beachSidewalk, elevation: 0.02 },
  ];

  surfaces.push(...createWavePattern());

  // Dashed center line of the avenue.
  const avenueCenterZ = (AVENUE_MIN_Z + CITY_MIN_Z) / 2;
  for (let x = -VISUAL_HALF_WIDTH; x < VISUAL_HALF_WIDTH; x += 4) {
    surfaces.push({
      rect: { minX: x, maxX: x + 2, minZ: avenueCenterZ - 0.125, maxZ: avenueCenterZ + 0.125 },
      color: COLORS.laneMarking,
      elevation: 0.02,
    });
  }

  return surfaces;
}

/**
 * Wavy dark bands across the beach sidewalk, like its classic mosaic. Built from
 * thin columns whose bands shift with a sine, so it stays plain rectangles.
 */
function createWavePattern(): Surface[] {
  const columnWidth = 0.5;
  const bandPeriod = 3; // one dark and one light band
  const amplitude = 0.9;
  const frequency = 0.45;
  const surfaces: Surface[] = [];

  for (let x = -VISUAL_HALF_WIDTH; x < VISUAL_HALF_WIDTH; x += columnWidth) {
    const offset = amplitude * Math.sin((x + columnWidth / 2) * frequency);

    for (let bandZ = SIDEWALK_MIN_Z - bandPeriod; bandZ < AVENUE_MIN_Z; bandZ += bandPeriod) {
      const minZ = Math.max(bandZ + offset, SIDEWALK_MIN_Z);
      const maxZ = Math.min(bandZ + offset + bandPeriod / 2, AVENUE_MIN_Z);
      if (maxZ <= minZ) continue;

      surfaces.push({
        rect: { minX: x, maxX: x + columnWidth, minZ, maxZ },
        color: COLORS.sidewalkPattern,
        elevation: 0.03,
      });
    }
  }

  return surfaces;
}

function createRoads(): AABB[] {
  const roads: AABB[] = [strip(AVENUE_MIN_Z, CITY_MIN_Z, HALF_WIDTH)];

  for (let column = 1; column < BLOCK_COLUMNS; column++) {
    const minX = -HALF_WIDTH + column * (BLOCK_WIDTH + STREET_WIDTH) - STREET_WIDTH;
    roads.push({ minX, maxX: minX + STREET_WIDTH, minZ: CITY_MIN_Z, maxZ: CITY_MAX_Z });
  }

  for (let row = 1; row <= BLOCK_ROWS; row++) {
    const minZ = CITY_MIN_Z + row * (BLOCK_DEPTH + STREET_WIDTH) - STREET_WIDTH;
    roads.push(strip(minZ, minZ + STREET_WIDTH, HALF_WIDTH));
  }

  return roads;
}

function createBlocks(random: () => number): { blocks: AABB[]; buildings: BuildingSpec[] } {
  const blocks: AABB[] = [];
  const buildings: BuildingSpec[] = [];

  for (let row = 0; row < BLOCK_ROWS; row++) {
    for (let column = 0; column < BLOCK_COLUMNS; column++) {
      const minX = -HALF_WIDTH + column * (BLOCK_WIDTH + STREET_WIDTH);
      const minZ = CITY_MIN_Z + row * (BLOCK_DEPTH + STREET_WIDTH);
      blocks.push({ minX, maxX: minX + BLOCK_WIDTH, minZ, maxZ: minZ + BLOCK_DEPTH });

      const lotWidth = (BLOCK_WIDTH - 2 * BLOCK_INSET) / LOTS_PER_BLOCK.columns;
      const lotDepth = (BLOCK_DEPTH - 2 * BLOCK_INSET) / LOTS_PER_BLOCK.rows;

      for (let lotRow = 0; lotRow < LOTS_PER_BLOCK.rows; lotRow++) {
        for (let lotColumn = 0; lotColumn < LOTS_PER_BLOCK.columns; lotColumn++) {
          // Beachfront buildings are taller, like seafront hotels. Heights stay
          // well below the camera so buildings in front don't hide the street.
          const isBeachfront = row === 0 && lotRow === 0;
          if (!isBeachfront && random() < 0.1) continue; // leave an empty lot now and then

          buildings.push({
            x: minX + BLOCK_INSET + (lotColumn + 0.5) * lotWidth,
            z: minZ + BLOCK_INSET + (lotRow + 0.5) * lotDepth,
            width: lotWidth - LOT_GAP,
            depth: lotDepth - LOT_GAP,
            height: isBeachfront ? between(random, 6, 9) : between(random, 3, 7),
            color: pick(random, BUILDING_COLORS),
          });
        }
      }
    }
  }

  return { blocks, buildings };
}

function createUmbrellas(random: () => number): UmbrellaSpec[] {
  const umbrellas: UmbrellaSpec[] = [];

  // Rejection sampling keeps umbrellas from piling on top of each other.
  for (let attempt = 0; attempt < 500 && umbrellas.length < UMBRELLA_COUNT; attempt++) {
    const x = between(random, -HALF_WIDTH + 3, HALF_WIDTH - 3);
    const z = between(random, SHORELINE_Z + 4, PALM_Z - 3);
    const tooClose = umbrellas.some((u) => Math.hypot(u.x - x, u.z - z) < UMBRELLA_MIN_DISTANCE);
    if (!tooClose) umbrellas.push({ x, z, color: pick(random, UMBRELLA_COLORS) });
  }

  return umbrellas;
}

export function createScenario(seed = 2016): Scenario {
  const random = createRandom(seed);
  const { blocks, buildings } = createBlocks(random);

  const palms: PalmSpec[] = [];
  for (let x = -HALF_WIDTH + 5; x <= HALF_WIDTH - 5; x += PALM_SPACING) {
    palms.push({ x, z: PALM_Z, height: between(random, 3.5, 5) });
  }

  const kiosks = KIOSK_XS.map((x, i) => ({
    x,
    z: SIDEWALK_MIN_Z + 1.5,
    roofColor: KIOSK_ROOF_COLORS[i % KIOSK_ROOF_COLORS.length]!,
  }));

  const umbrellas = createUmbrellas(random);

  const surfaces = [
    ...createBeachSurfaces(),
    ...blocks.map((rect) => ({ rect, color: COLORS.blockSidewalk, elevation: 0.02 })),
  ];

  const colliders = [
    ...buildings.map((b) => boxAround(b.x, b.z, b.width, b.depth)),
    ...kiosks.map((k) => boxAround(k.x, k.z, 2, 2)),
    ...palms.map((p) => boxAround(p.x, p.z, 0.6, 0.6)),
    ...umbrellas.map((u) => boxAround(u.x, u.z, 0.3, 0.3)),
  ];

  const spawn = { x: 0, z: (SIDEWALK_MIN_Z + AVENUE_MIN_Z) / 2 };
  if (colliders.some((box) => overlaps(box, boxAround(spawn.x, spawn.z, 1, 1)))) {
    throw new Error("Scenario spawn point is blocked");
  }

  return {
    bounds: { minX: -HALF_WIDTH, maxX: HALF_WIDTH, minZ: SHORELINE_Z, maxZ: CITY_MAX_Z },
    spawn,
    surfaces,
    roads: createRoads(),
    buildings,
    palms,
    umbrellas,
    kiosks,
    colliders,
  };
}
