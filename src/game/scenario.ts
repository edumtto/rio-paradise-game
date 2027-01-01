import { boxAround, overlaps, type AABB } from "./collision.ts";
import { beachHeightAt, type Beach } from "./beach.ts";
import { createRandom } from "./random.ts";

// Pure layout data for the beach scenario. World.ts turns it into meshes;
// keeping it free of three.js makes the layout easy to test.
//
// Along the Z axis, from the sea (negative Z) to the city (positive Z):
//   ocean | sand | beach sidewalk | bike lane | median | avenue | blocks of buildings split by streets
//
// The beach sidewalk and the median are raised behind curbs (see `Platform`).

/**
 * Image tiled across a surface in world space. `color` is shown until it loads.
 * Tiles start at the surface's min edge across the image's width.
 */
export interface SurfaceTexture {
  name: "beachSidewalk" | "cobblestone" | "cement";
  tileWidth: number;
  tileDepth: number;
  /** World axis the image's width runs along on a flat surface (default "x"). */
  widthAxis?: "x" | "z";
}

/** Flat ground patch drawn slightly above the base ground. */
export interface Surface {
  rect: AABB;
  color: number;
  elevation: number;
  texture?: SurfaceTexture;
}

/** Raised block of ground behind a curb; the character walks on its top. */
export interface Platform {
  rect: AABB;
  height: number;
  /** Color of the curb faces; surfaces on top give the walkable side its look. */
  color: number;
  /** Texture of the curb faces, tiled with X along the curb and Y up. */
  texture?: SurfaceTexture;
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

export type ShellKind = "cockle" | "clam" | "scallop" | "mussel";

/** A seashell lying on the sand near the water, waiting to be picked up. */
export interface ShellSpec {
  x: number;
  z: number;
  kind: ShellKind;
  /** Rotation around Y, so shells lie every which way. */
  rotation: number;
  /** Length of its longest side, in world units. */
  size: number;
  /** Main color of the shell and the color of its bands, rays and hinge. */
  base: number;
  accent: number;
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
  platforms: Platform[];
  /** Sloping sand between the sidewalk and the sea, built as its own mesh. */
  beach: Beach;
  /** Areas for vehicles and bikes, kept clear of buildings. */
  roads: AABB[];
  buildings: BuildingSpec[];
  palms: PalmSpec[];
  umbrellas: UmbrellaSpec[];
  kiosks: KioskSpec[];
  shells: ShellSpec[];
  colliders: AABB[];
}

export const COLORS = {
  sky: 0x9fd8f0,
  beachSidewalk: 0xf2efe6,
  asphalt: 0x4a4a4f,
  laneMarking: 0xf2c230,
  bikeLane: 0x30343d,
  curb: 0xbdb8ae,
  curbSeam: 0x6b6760,
  cobblestone: 0xc4bfb4,
  blockSidewalk: 0xd2cec6,
} as const;

const BUILDING_COLORS = [0xf2e6d0, 0xe8c9a0, 0xd9a38f, 0xc9d6df, 0xa8c3b0, 0xf0d78c, 0xe0e0e0, 0xb7a99a];
const UMBRELLA_COLORS = [0xe94f37, 0xf6c445, 0x3a86ff, 0x2ec4b6, 0xff7eb6];
const KIOSK_ROOF_COLORS = [0x2f9e6a, 0x2a9d8f];

/**
 * Shell colors like a Brazilian beach after the tide: cream and white, orange,
 * peach, pink, lilac and blue-grey clams, yellow cockles and blue-black mussels.
 * Each pair is a main color and its accent.
 */
const SHELL_COLORS: Record<ShellKind, readonly (readonly [number, number])[]> = {
  cockle: [
    [0xf3e4c8, 0xd98a4a],
    [0xf2a65a, 0xc4622d],
    [0xf6d36b, 0xe08a2e],
    [0xf4c6a5, 0xd77a5e],
    [0xefe9df, 0xb59a86],
  ],
  clam: [
    [0xd9d2e3, 0x8a7aa6],
    [0xf1e7dc, 0x9e8c9c],
    [0xb9c3d6, 0x5f6f8f],
    [0xf2c4c4, 0xc97a86],
    [0xf7f2ea, 0xd2a27a],
  ],
  scallop: [
    [0xf0a2a8, 0xd65a6a],
    [0xf5b06a, 0xd8572a],
    [0xf4ece2, 0xe0898f],
    [0xc69ad1, 0x7d4a92],
  ],
  mussel: [
    [0x2b2f45, 0x6a5d8f],
    [0x1e2333, 0x4a6b8f],
  ],
};
const SHELL_KINDS: readonly ShellKind[] = ["cockle", "cockle", "clam", "clam", "scallop", "mussel"];

const BLOCK_WIDTH = 20;
const BLOCK_DEPTH = 16;
const STREET_WIDTH = 6;
const BLOCK_COLUMNS = 4;
const BLOCK_ROWS = 2;
/** Strip of sidewalk around each block before the buildings start. */
const BLOCK_INSET = 3;
const LOTS_PER_BLOCK = { columns: 3, rows: 2 };
const LOT_GAP = 0.6;

const HALF_WIDTH = (BLOCK_COLUMNS * BLOCK_WIDTH + (BLOCK_COLUMNS - 1) * STREET_WIDTH) / 2;
const AVENUE_MIN_Z = -10;
/** Raised cobblestone strip between the bike lane and the avenue. */
const MEDIAN_MIN_Z = AVENUE_MIN_Z - 1.2;
const BIKE_LANE_MIN_Z = MEDIAN_MIN_Z - 2.5;
const SIDEWALK_MAX_Z = BIKE_LANE_MIN_Z;
const SIDEWALK_MIN_Z = SIDEWALK_MAX_Z - 12;
/** Concrete curb stones along both edges of the sidewalk and the median. */
const CURB_WIDTH = 0.2;
const CURB_SEAM_WIDTH = 0.01;
const MOSAIC_MIN_Z = SIDEWALK_MIN_Z + CURB_WIDTH;
const MOSAIC_MAX_Z = SIDEWALK_MAX_Z - CURB_WIDTH;
const SHORELINE_Z = SIDEWALK_MIN_Z - 36;
/** How far the character can wade out past the shoreline (about knee deep). */
const WADE_DISTANCE = 3;
/** How far the sand slopes down from the sidewalk to the water. */
const BEACH_DROP = 1.8;
/** Height of the sidewalk and median above the streets and sand. */
const CURB_HEIGHT = 0.15;
/** Aspect ratio of `assets/sidewalk.png` (1161 x 750). */
const SIDEWALK_TEXTURE_ASPECT = 1161 / 750;
/** One repeat of the procedural cobblestone texture (14 stones a side, ~10 cm each). */
const COBBLESTONE_TILE: SurfaceTexture = { name: "cobblestone", tileWidth: 1.4, tileDepth: 1.4 };
/** One repeat of the procedural cement texture: a 1 m curb stone, ending in a joint. */
const CEMENT_TILE: SurfaceTexture = { name: "cement", tileWidth: 1, tileDepth: 1 };
/** Cement on curbs running along Z, turned so the joints still cross the curb. */
const CEMENT_TILE_ALONG_Z: SurfaceTexture = { ...CEMENT_TILE, widthAxis: "z" };
const CITY_MIN_Z = 0;
const CITY_MAX_Z = CITY_MIN_Z + BLOCK_ROWS * (BLOCK_DEPTH + STREET_WIDTH);

/** Ground strips extend past the walkable area so the edges are hidden in the fog. */
const VISUAL_HALF_WIDTH = HALF_WIDTH + 30;

const PALM_SPACING = 8;
const PALM_Z = SIDEWALK_MIN_Z - 2;
const KIOSK_XS = [-36, -12, 12, 36];
/** Width of a kiosk's round counter, glass top included (see kiosk.ts). */
const KIOSK_FOOTPRINT = 2.9;
const UMBRELLA_COUNT = 36;
const UMBRELLA_MIN_DISTANCE = 3.5;
/** Little groups of shells washed up together, like the tide leaves them. */
const SHELL_CLUSTERS = 22;
const SHELLS_PER_CLUSTER = [1, 3] as const;
const SHELL_CLUSTER_RADIUS = 1;
const SHELL_MIN_DISTANCE = 0.55;
/** Shells lie on the damp and wet sand, from the waterline up to a little past the wash. */
const SHELL_MIN_Z = SHORELINE_Z + 0.4;
const SHELL_MAX_Z = SHORELINE_Z + 7;

function pick<T>(random: () => number, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)]!;
}

function between(random: () => number, min: number, max: number): number {
  return min + random() * (max - min);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function strip(minZ: number, maxZ: number, halfWidth = VISUAL_HALF_WIDTH): AABB {
  return { minX: -halfWidth, maxX: halfWidth, minZ, maxZ };
}

function createBeachSurfaces(): Surface[] {
  const surfaces: Surface[] = [
    {
      rect: strip(MOSAIC_MIN_Z, MOSAIC_MAX_Z),
      color: COLORS.beachSidewalk,
      elevation: CURB_HEIGHT + 0.01,
      // The image tiles left to right but not top to bottom, so one tile spans
      // the whole depth of the mosaic, keeps its proportions and repeats along it.
      texture: {
        name: "beachSidewalk",
        tileWidth: (MOSAIC_MAX_Z - MOSAIC_MIN_Z) * SIDEWALK_TEXTURE_ASPECT,
        tileDepth: MOSAIC_MAX_Z - MOSAIC_MIN_Z,
      },
    },
    {
      rect: strip(MEDIAN_MIN_Z + CURB_WIDTH, AVENUE_MIN_Z - CURB_WIDTH),
      color: COLORS.cobblestone,
      elevation: CURB_HEIGHT + 0.01,
      texture: COBBLESTONE_TILE,
    },
    // The strips run past the fog, so only their long edges need curbs.
    ...createCurbs(strip(SIDEWALK_MIN_Z, SIDEWALK_MAX_Z), false),
    ...createCurbs(strip(MEDIAN_MIN_Z, AVENUE_MIN_Z), false),
    { rect: strip(BIKE_LANE_MIN_Z, MEDIAN_MIN_Z), color: COLORS.bikeLane, elevation: 0.01 },
  ];

  // Dashed center line of the bike lane.
  const bikeLaneCenterZ = (BIKE_LANE_MIN_Z + MEDIAN_MIN_Z) / 2;
  for (let x = -VISUAL_HALF_WIDTH; x < VISUAL_HALF_WIDTH; x += 2.5) {
    surfaces.push({
      rect: { minX: x, maxX: x + 1.2, minZ: bikeLaneCenterZ - 0.06, maxZ: bikeLaneCenterZ + 0.06 },
      color: COLORS.laneMarking,
      elevation: 0.02,
    });
  }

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

/** Inside of a platform, within its curbs. */
function insideCurbs(rect: AABB): AABB {
  return {
    minX: rect.minX + CURB_WIDTH,
    maxX: rect.maxX - CURB_WIDTH,
    minZ: rect.minZ + CURB_WIDTH,
    maxZ: rect.maxZ - CURB_WIDTH,
  };
}

/**
 * Cement curb tops along the edges of a platform, matching its curb faces, and
 * dark seams where they meet the paving inside. The Z edges always get curbs;
 * the X edges only when `allSides` is set.
 */
function createCurbs(rect: AABB, allSides: boolean): Surface[] {
  const elevation = CURB_HEIGHT + 0.01;
  const inside = insideCurbs(rect);
  const inner = allSides ? inside : { ...inside, minX: rect.minX, maxX: rect.maxX };
  const half = CURB_SEAM_WIDTH / 2;

  const curb = (area: AABB, texture: SurfaceTexture): Surface => ({ rect: area, color: COLORS.curb, elevation, texture });
  const seam = (area: AABB): Surface => ({ rect: area, color: COLORS.curbSeam, elevation: elevation + 0.01 });

  // Curbs along X span the full length; the ones along Z fit between them.
  const surfaces = [
    curb({ ...rect, maxZ: inner.minZ }, CEMENT_TILE),
    curb({ ...rect, minZ: inner.maxZ }, CEMENT_TILE),
    seam({ ...inner, minZ: inner.minZ - half, maxZ: inner.minZ + half }),
    seam({ ...inner, minZ: inner.maxZ - half, maxZ: inner.maxZ + half }),
  ];

  if (allSides) {
    surfaces.push(
      curb({ ...rect, minZ: inner.minZ, maxZ: inner.maxZ, maxX: inner.minX }, CEMENT_TILE_ALONG_Z),
      curb({ ...rect, minZ: inner.minZ, maxZ: inner.maxZ, minX: inner.maxX }, CEMENT_TILE_ALONG_Z),
      seam({ ...inner, minX: inner.minX - half, maxX: inner.minX + half }),
      seam({ ...inner, minX: inner.maxX - half, maxX: inner.maxX + half })
    );
  }

  return surfaces;
}

function createPlatforms(blocks: readonly AABB[]): Platform[] {
  return [strip(SIDEWALK_MIN_Z, SIDEWALK_MAX_Z), strip(MEDIAN_MIN_Z, AVENUE_MIN_Z), ...blocks].map((rect) => ({
    rect,
    height: CURB_HEIGHT,
    color: COLORS.curb,
    texture: CEMENT_TILE,
  }));
}

/** Height of the walkable ground at a point: the top of a platform, the sand, or 0. */
export function groundHeightAt(
  { platforms, beach }: Pick<Scenario, "platforms" | "beach">,
  x: number,
  z: number
): number {
  let height = beachHeightAt(beach, z);
  for (const { rect, height: top } of platforms) {
    const inside = x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;
    if (inside) height = Math.max(height, top);
  }
  return height;
}

function createRoads(): AABB[] {
  const roads: AABB[] = [
    strip(BIKE_LANE_MIN_Z, MEDIAN_MIN_Z, HALF_WIDTH),
    strip(AVENUE_MIN_Z, CITY_MIN_Z, HALF_WIDTH),
  ];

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

function createShells(random: () => number, keepClear: readonly AABB[]): ShellSpec[] {
  const shells: ShellSpec[] = [];

  for (let cluster = 0; cluster < SHELL_CLUSTERS; cluster++) {
    const centerX = between(random, -HALF_WIDTH + 2, HALF_WIDTH - 2);
    const centerZ = between(random, SHELL_MIN_Z, SHELL_MAX_Z);
    const count = Math.round(between(random, SHELLS_PER_CLUSTER[0], SHELLS_PER_CLUSTER[1]));

    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const distance = i === 0 ? 0 : between(random, SHELL_MIN_DISTANCE, SHELL_CLUSTER_RADIUS);
      const x = centerX + Math.cos(angle) * distance;
      const z = clamp(centerZ + Math.sin(angle) * distance, SHELL_MIN_Z, SHELL_MAX_Z);
      const kind = pick(random, SHELL_KINDS);
      const [base, accent] = pick(random, SHELL_COLORS[kind]);
      const shell: ShellSpec = {
        x,
        z,
        kind,
        rotation: random() * Math.PI * 2,
        size: kind === "mussel" ? between(random, 0.45, 0.55) : between(random, 0.38, 0.5),
        base,
        accent,
      };

      const crowded = shells.some((other) => Math.hypot(other.x - x, other.z - z) < SHELL_MIN_DISTANCE);
      const blocked = keepClear.some((box) => overlaps(box, boxAround(x, z, shell.size, shell.size)));
      if (!crowded && !blocked) shells.push(shell);
    }
  }

  return shells;
}

export function createScenario(seed = 2016): Scenario {
  const random = createRandom(seed);
  const { blocks, buildings } = createBlocks(random);

  const palms: PalmSpec[] = [];
  for (let x = -HALF_WIDTH + 5; x <= HALF_WIDTH - 5; x += PALM_SPACING) {
    palms.push({ x, z: PALM_Z, height: between(random, 5.5, 7.5) });
  }

  const kiosks = KIOSK_XS.map((x, i) => ({
    x,
    // Back from the curb, so the kiosk's round pad stays on the sidewalk.
    z: SIDEWALK_MIN_Z + 2.2,
    roofColor: KIOSK_ROOF_COLORS[i % KIOSK_ROOF_COLORS.length]!,
  }));

  const umbrellas = createUmbrellas(random);

  const surfaces = [
    ...createBeachSurfaces(),
    ...blocks.flatMap((rect) => [
      { rect: insideCurbs(rect), color: COLORS.blockSidewalk, elevation: CURB_HEIGHT + 0.01 },
      ...createCurbs(rect, true),
    ]),
  ];

  const colliders = [
    ...buildings.map((b) => boxAround(b.x, b.z, b.width, b.depth)),
    ...kiosks.map((k) => boxAround(k.x, k.z, KIOSK_FOOTPRINT, KIOSK_FOOTPRINT)),
    ...palms.map((p) => boxAround(p.x, p.z, 0.6, 0.6)),
    ...umbrellas.map((u) => boxAround(u.x, u.z, 0.3, 0.3)),
  ];

  // Shells come last so adding them leaves the rest of the seeded layout as it was.
  const shells = createShells(random, colliders);

  const spawn = { x: 0, z: (SIDEWALK_MIN_Z + SIDEWALK_MAX_Z) / 2 };
  if (colliders.some((box) => overlaps(box, boxAround(spawn.x, spawn.z, 1, 1)))) {
    throw new Error("Scenario spawn point is blocked");
  }

  return {
    bounds: { minX: -HALF_WIDTH, maxX: HALF_WIDTH, minZ: SHORELINE_Z - WADE_DISTANCE, maxZ: CITY_MAX_Z },
    spawn,
    surfaces,
    platforms: createPlatforms(blocks),
    beach: { backZ: SIDEWALK_MIN_Z, shorelineZ: SHORELINE_Z, drop: BEACH_DROP },
    roads: createRoads(),
    buildings,
    palms,
    umbrellas,
    kiosks,
    shells,
    colliders,
  };
}
