import { createRandom } from "./random.ts";

// Procedural ground textures as plain RGBA pixels, so they run (and are tested)
// without a DOM. Every texture is square and tiles seamlessly.

/** Cobblestones: a Voronoi pattern of light stones with dark grout between them. */
export interface CobblestoneOptions {
  /** Width and height of the square texture in pixels. */
  size?: number;
  /** Stones along each side; the pattern tiles seamlessly. */
  stonesPerSide?: number;
  seed?: number;
}

type RGB = readonly [number, number, number];

const GROUT: RGB = [104, 99, 92];
const STONE_DARK: RGB = [192, 186, 176];
const STONE_LIGHT: RGB = [230, 226, 218];
const STONE_ODD: RGB = [158, 153, 146];
/** Grout and bevel widths, as fractions of a stone's size. */
const GROUT_WIDTH = 0.07;
const BEVEL_WIDTH = 0.25;

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function smoothstep(min: number, max: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
}

export function createCobblestonePixels({ size = 256, stonesPerSide = 14, seed = 7 }: CobblestoneOptions = {}): Uint8Array {
  const random = createRandom(seed);
  const cellSize = size / stonesPerSide;

  // One stone per grid cell, its center jittered inside the cell.
  const stones = Array.from({ length: stonesPerSide * stonesPerSide }, () => {
    // Mostly light stones, with a darker one now and then.
    const base = random() < 0.1 ? STONE_ODD : mix(STONE_DARK, STONE_LIGHT, random());
    return { x: 0.15 + random() * 0.7, y: 0.15 + random() * 0.7, base };
  });

  const pixels = new Uint8Array(size * size * 4);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const cellX = Math.floor(px / cellSize);
      const cellY = Math.floor(py / cellSize);
      let nearest = Infinity;
      let second = Infinity;
      let stone = stones[0]!;

      // Neighbor cells wrap around the edges, which makes the texture tile.
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const gridX = cellX + dx;
          const gridY = cellY + dy;
          const wrapped = (((gridY % stonesPerSide) + stonesPerSide) % stonesPerSide) * stonesPerSide +
            (((gridX % stonesPerSide) + stonesPerSide) % stonesPerSide);
          const candidate = stones[wrapped]!;
          const distance = Math.hypot(
            px + 0.5 - (gridX + candidate.x) * cellSize,
            py + 0.5 - (gridY + candidate.y) * cellSize
          );

          if (distance < nearest) {
            second = nearest;
            nearest = distance;
            stone = candidate;
          } else if (distance < second) {
            second = distance;
          }
        }
      }

      // Distance to the border between two stones, in stone sizes.
      const edge = (second - nearest) / cellSize;
      const bevel = 0.8 + 0.2 * smoothstep(GROUT_WIDTH, BEVEL_WIDTH, edge);
      const speckle = (random() - 0.5) * 14;
      const color = edge < GROUT_WIDTH ? GROUT : stone.base;
      const shade = edge < GROUT_WIDTH ? 1 : bevel;

      const offset = (py * size + px) * 4;
      for (let i = 0; i < 3; i++) {
        pixels[offset + i] = Math.min(255, Math.max(0, color[i]! * shade + speckle));
      }
      pixels[offset + 3] = 255;
    }
  }

  return pixels;
}

export interface CementOptions {
  /** Width and height of the square texture in pixels. */
  size?: number;
  seed?: number;
}

const CEMENT: RGB = [189, 184, 174];
/** Noise layers from broad blotches to fine mottling: cells per side and weight. */
const CEMENT_OCTAVES = [
  { cells: 4, weight: 1 },
  { cells: 8, weight: 0.5 },
  { cells: 16, weight: 0.25 },
  { cells: 32, weight: 0.125 },
];
const JOINT_PIXELS = 2;

/** Smoothly interpolated random values on a grid that wraps, so it tiles. */
function valueNoise(grid: readonly number[], cells: number, u: number, v: number): number {
  const x = u * cells;
  const y = v * cells;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = smoothstep(0, 1, x - x0);
  const ty = smoothstep(0, 1, y - y0);
  const at = (gx: number, gy: number) => grid[(gy % cells) * cells + (gx % cells)]!;

  const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
  const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
  return top + (bottom - top) * ty;
}

/**
 * Cement: layered value noise with grain and a few pores. A dark joint runs
 * down the left edge, so each repeat reads as one curb stone.
 */
export function createCementPixels({ size = 256, seed = 11 }: CementOptions = {}): Uint8Array {
  const random = createRandom(seed);
  const octaves = CEMENT_OCTAVES.map(({ cells, weight }) => ({
    cells,
    weight,
    grid: Array.from({ length: cells * cells }, random),
  }));
  const totalWeight = octaves.reduce((sum, { weight }) => sum + weight, 0);

  const pixels = new Uint8Array(size * size * 4);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let noise = 0;
      for (const { cells, weight, grid } of octaves) {
        noise += weight * valueNoise(grid, cells, px / size, py / size);
      }

      let shade = 0.88 + 0.22 * (noise / totalWeight);
      if (random() < 0.004) shade *= 0.75; // pore
      if (px < JOINT_PIXELS) shade *= 0.7;
      const grain = (random() - 0.5) * 12;

      const offset = (py * size + px) * 4;
      for (let i = 0; i < 3; i++) {
        pixels[offset + i] = Math.min(255, Math.max(0, CEMENT[i]! * shade + grain));
      }
      pixels[offset + 3] = 255;
    }
  }

  return pixels;
}

export interface BarkOptions {
  size?: number;
  /** Leaf scar rings from top to bottom of the texture. */
  rings?: number;
  seed?: number;
}

const BARK: RGB = [150, 132, 108];

/**
 * Palm bark: horizontal rings left by fallen fronds, each with a dark wavy
 * scar at its base, over vertical fibers. U runs around the trunk, V up it.
 */
export function createBarkPixels({ size = 128, rings = 4, seed = 5 }: BarkOptions = {}): Uint8Array {
  const random = createRandom(seed);
  const ringTones = Array.from({ length: rings }, () => 0.9 + random() * 0.15);
  const fibers = Array.from({ length: size }, () => (random() - 0.5) * 0.12);
  const pixels = new Uint8Array(size * size * 4);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const u = px / size;
      // Whole sine periods across U keep the wave seamless around the trunk.
      const ringPosition = (py / size) * rings + 0.05 * Math.sin(u * Math.PI * 2 * 3);
      const ring = ((Math.floor(ringPosition) % rings) + rings) % rings;
      const within = ringPosition - Math.floor(ringPosition);

      // Dark scar, then a rounded bulge that catches the light.
      const scar = 0.55 + 0.45 * smoothstep(0, 0.14, within);
      const bulge = 1 + 0.08 * Math.sin(within * Math.PI);
      const shade = scar * bulge * ringTones[ring]! + fibers[px]!;
      const grain = (random() - 0.5) * 10;

      const offset = (py * size + px) * 4;
      for (let i = 0; i < 3; i++) {
        pixels[offset + i] = Math.min(255, Math.max(0, BARK[i]! * shade + grain));
      }
      pixels[offset + 3] = 255;
    }
  }

  return pixels;
}

export interface FrondOptions {
  size?: number;
  /** Leaflets along each side of the stem. */
  leaflets?: number;
  /** Living green fronds, or dry brown ones hanging under the crown. */
  palette?: "green" | "dry";
  seed?: number;
}

const FROND_PALETTES = {
  green: { dark: [66, 112, 40], light: [138, 176, 72], tip: [176, 174, 92], rachis: [190, 182, 110] },
  dry: { dark: [112, 84, 52], light: [168, 132, 84], tip: [190, 160, 112], rachis: [150, 118, 76] },
} as const satisfies Record<string, Record<string, RGB>>;
/** How far leaflets slant toward the tip, in leaflet spacings across half the frond. */
const LEAFLET_SLANT = 3;

/**
 * A palm frond with transparency: a stem down the middle of U with tapered
 * leaflets slanting toward the tip (V = 1). Leaflets are short at both ends,
 * so the frond tapers without its geometry doing so.
 */
export function createFrondPixels({
  size = 256,
  leaflets = 44,
  palette = "green",
  seed = 9,
}: FrondOptions = {}): Uint8Array {
  const random = createRandom(seed);
  const colors = FROND_PALETTES[palette];
  const count = leaflets + LEAFLET_SLANT + 2;
  // Per side and leaflet: length factor and green tone.
  const leaflet = Array.from({ length: 2 * count }, () => ({ length: 0.75 + random() * 0.25, tone: random() }));
  const pixels = new Uint8Array(size * size * 4);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const u = (px + 0.5) / size;
      const v = (py + 0.5) / size;
      const across = Math.abs(u - 0.5) * 2; // 0 at the stem, 1 at the edge
      const side = u < 0.5 ? 0 : 1;

      let color: RGB = colors.dark;
      let alpha = 0;

      if (across < 0.035 && v < 0.97) {
        color = colors.rachis;
        alpha = 255;
      } else {
        const phase = v * leaflets - across * LEAFLET_SLANT;
        const index = Math.round(phase);
        const { length, tone } = leaflet[side * count + Math.min(count - 1, Math.max(0, index + LEAFLET_SLANT))]!;
        // Leaflets are full length for most of the frond, shorter near both ends.
        const t = Math.min(1, Math.max(0, phase / leaflets));
        const reach = Math.pow(Math.min(1, Math.sin(Math.PI * t) * 1.6), 0.7) * length;
        const along = across / reach; // 0 at the stem, 1 at the leaflet's tip

        if (along < 1 && Math.abs(phase - index) < 0.42 * Math.sqrt(1 - along)) {
          color = mix(mix(colors.dark, colors.light, tone), colors.tip, smoothstep(0.75, 1, along));
          alpha = 255;
        }
      }

      // Transparent pixels keep a leaf color so mipmaps don't darken the edges.
      const grain = alpha ? (random() - 0.5) * 12 : 0;
      const offset = (py * size + px) * 4;
      for (let i = 0; i < 3; i++) {
        pixels[offset + i] = Math.min(255, Math.max(0, color[i]! + grain));
      }
      pixels[offset + 3] = alpha;
    }
  }

  return pixels;
}

export interface SandOptions {
  size?: number;
  seed?: number;
}

/** Noise layers for the sand's lumps and dimples: cells per side and weight. */
const SAND_OCTAVES = [
  { cells: 8, weight: 1 },
  { cells: 16, weight: 0.6 },
  { cells: 32, weight: 0.35 },
];

/**
 * Sand grain: near white, so the surface's own colors show through, with
 * lumpy shading, fine grain and a few darker grains and shell bits.
 */
export function createSandPixels({ size = 256, seed = 13 }: SandOptions = {}): Uint8Array {
  const random = createRandom(seed);
  const octaves = SAND_OCTAVES.map(({ cells, weight }) => ({
    cells,
    weight,
    grid: Array.from({ length: cells * cells }, random),
  }));
  const totalWeight = octaves.reduce((sum, { weight }) => sum + weight, 0);
  const pixels = new Uint8Array(size * size * 4);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let noise = 0;
      for (const { cells, weight, grid } of octaves) {
        noise += weight * valueNoise(grid, cells, px / size, py / size);
      }

      let shade = 0.86 + 0.12 * (noise / totalWeight) + (random() - 0.5) * 0.08;
      let tint: RGB = [1, 1, 1];
      const speck = random();
      if (speck < 0.012) shade *= 0.72; // dark grain
      else if (speck < 0.016) tint = [1.04, 1.02, 0.96]; // shell bit

      const offset = (py * size + px) * 4;
      for (let i = 0; i < 3; i++) {
        pixels[offset + i] = Math.min(255, Math.max(0, 255 * shade * tint[i]!));
      }
      pixels[offset + 3] = 255;
    }
  }

  return pixels;
}

export type RGBColor = RGB;

/**
 * Patterns seen on the umbrellas at Copacabana and Ipanema: concentric stripes,
 * alternating panels, or a print scattered over a plain fabric.
 */
export interface CanopyDesign {
  /**
   * rings: concentric stripes cycling through `colors` from the top down.
   * panels: wedges cycling through `colors` around the canopy.
   * stars: white-ish stars (`colors[1]`) printed on `colors[0]`.
   * dots: dots in `colors[1..]` printed on `colors[0]`.
   */
  pattern: "rings" | "panels" | "stars" | "dots";
  colors: readonly RGB[];
}

export interface CanopyOptions {
  size?: number;
  design: CanopyDesign;
  /** Fabric panels sewn together around the canopy (the ribs sit on their seams). */
  panels?: number;
  seed?: number;
}

/** Where the canopy's top ends and its hanging edge begins, as a share of V. */
export const CANOPY_HEM_V = 0.9;
const CANOPY_RINGS = 8;
const CANOPY_BINDING: RGB = [248, 246, 240];
/** Rows of printed motifs from the top to the hem, and motifs around the widest row. */
const PRINT_ROWS = 7;
const PRINT_AROUND = 34;

/** Signed size of a five-point star at angle `angle` from its center, from 0.45 (notch) to 1 (point). */
function starRadius(angle: number): number {
  const point = Math.cos(5 * angle);
  return 0.45 + 0.55 * Math.pow(Math.max(0, point), 2.5);
}

/**
 * Umbrella fabric, unrolled: U runs once around the canopy and V from its top
 * (0) to the bottom of the flaps hanging from its rim (1). Seams run down
 * between panels, a hem is sewn at `CANOPY_HEM_V` and a light binding along the
 * flaps' bottom edge; a fine weave and faint fading cover it all.
 */
export function createCanopyPixels({ size = 256, design, panels = 8, seed = 17 }: CanopyOptions): Uint8Array {
  const random = createRandom(seed);
  const fading = { cells: 4, grid: Array.from({ length: 16 }, random) };
  // Per print motif: color and a little jitter, looked up by its row and place in the row.
  const motifs = Array.from({ length: PRINT_ROWS * PRINT_AROUND }, () => ({
    color: 1 + Math.floor(random() * Math.max(1, design.colors.length - 1)),
    dx: (random() - 0.5) * 0.3,
    dy: (random() - 0.5) * 0.3,
    turn: random() * Math.PI,
  }));
  const color = (i: number) => design.colors[i % design.colors.length]!;
  const pixels = new Uint8Array(size * size * 4);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const u = (px + 0.5) / size;
      const v = (py + 0.5) / size;
      let fabric = color(0);

      if (design.pattern === "rings") {
        fabric = color(Math.floor((Math.min(v, CANOPY_HEM_V - 0.001) / CANOPY_HEM_V) * CANOPY_RINGS));
        if (v >= CANOPY_HEM_V) fabric = color(0);
      } else if (design.pattern === "panels") {
        fabric = color(Math.floor(u * panels));
      } else {
        // Motifs sit in rows across the canopy, fewer near the top where it's narrow.
        const row = Math.min(PRINT_ROWS - 1, Math.floor((v / CANOPY_HEM_V) * PRINT_ROWS));
        const rowV = ((row + 0.5) / PRINT_ROWS) * CANOPY_HEM_V;
        const around = Math.max(3, Math.round(PRINT_AROUND * (rowV / CANOPY_HEM_V)));
        const slot = Math.floor(u * around + (row % 2) * 0.5) % around;
        const motif = motifs[row * PRINT_AROUND + slot]!;
        // Distance from the motif's center, in fabric units, so motifs keep their shape.
        const centerU = (slot + 0.5 - (row % 2) * 0.5 + motif.dx) / around;
        const du = (((u - centerU + 1.5) % 1) - 0.5) * around;
        const dv = ((v - rowV) / CANOPY_HEM_V) * PRINT_ROWS - motif.dy;
        const distance = Math.hypot(du, dv);
        const inside =
          design.pattern === "stars"
            ? distance < 0.42 * starRadius(Math.atan2(dv, du) + motif.turn)
            : distance < 0.3;
        if (inside && v < CANOPY_HEM_V - 0.01) fabric = design.pattern === "stars" ? color(1) : color(motif.color);
      }

      // A light binding sewn along the bottom edge of the flaps.
      if (v > 0.985) fabric = mix(fabric, CANOPY_BINDING, 0.8);

      let shade = 1;
      // Seams down between the panels, and the hem.
      const toSeam = Math.abs((u * panels) % 1 - 0.5);
      if (toSeam > 0.485) shade *= 0.82;
      if (Math.abs(v - CANOPY_HEM_V) < 0.008) shade *= 0.78;
      // Weave, grain and the sun's uneven fading.
      shade *= (px + py) % 2 === 0 ? 1.02 : 0.98;
      shade *= 0.96 + 0.06 * valueNoise(fading.grid, fading.cells, u, v) + (random() - 0.5) * 0.04;

      const offset = (py * size + px) * 4;
      for (let i = 0; i < 3; i++) pixels[offset + i] = Math.min(255, Math.max(0, fabric[i]! * shade));
      pixels[offset + 3] = 255;
    }
  }

  return pixels;
}

export interface KioskTextureOptions {
  size?: number;
  seed?: number;
}

const KIOSK_WHITE: RGB = [242, 240, 234];
const KIOSK_WOOD: RGB = [128, 86, 54];
const KIOSK_WOOD_LIGHT: RGB = [160, 112, 72];
/** Wooden stripes up the kiosk's counter. */
const KIOSK_STRIPES = 7;

/**
 * A kiosk's round counter, unrolled: U runs around it and V up it. White bands
 * with thin wooden stripes between them, like the kiosks along Copacabana.
 */
export function createKioskCounterPixels({ size = 128, seed = 19 }: KioskTextureOptions = {}): Uint8Array {
  const random = createRandom(seed);
  const grain = { cells: 16, grid: Array.from({ length: 256 }, random) };
  const pixels = new Uint8Array(size * size * 4);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const u = (px + 0.5) / size;
      const v = (py + 0.5) / size;
      const band = (v * KIOSK_STRIPES) % 1;
      let color = KIOSK_WHITE;
      if (band > 0.72) {
        // Wood grain runs around the counter.
        color = mix(KIOSK_WOOD, KIOSK_WOOD_LIGHT, valueNoise(grain.grid, grain.cells, u * 4 % 1, v));
      }
      // A slight shadow under each wooden stripe.
      const shade = band > 0.66 && band <= 0.72 ? 0.85 : 1;
      const noise = 1 + (random() - 0.5) * 0.05;

      const offset = (py * size + px) * 4;
      for (let i = 0; i < 3; i++) pixels[offset + i] = Math.min(255, Math.max(0, color[i]! * shade * noise));
      pixels[offset + 3] = 255;
    }
  }

  return pixels;
}

const SIGN_PANELS = 6;
const SIGN_FRAME: RGB = [40, 40, 44];
const SIGN_BACKGROUNDS: readonly RGB[] = [
  [236, 120, 40],
  [250, 248, 240],
  [40, 110, 190],
  [60, 150, 80],
  [220, 60, 50],
  [250, 205, 60],
];
const SIGN_PLATE: RGB = [252, 252, 250];
const SIGN_FOOD: readonly RGB[] = [
  [214, 140, 60],
  [190, 70, 50],
  [110, 160, 60],
  [240, 200, 110],
];

/**
 * The band of menu boards around a kiosk under its roof, unrolled (U around):
 * framed panels in bright colors, each with a plate of food on it. No words
 * or brands, just the impression of a menu from a distance.
 */
export function createKioskSignPixels({ size = 256, seed = 23 }: KioskTextureOptions = {}): Uint8Array {
  const random = createRandom(seed);
  const panels = Array.from({ length: SIGN_PANELS }, (_, i) => ({
    background: SIGN_BACKGROUNDS[i % SIGN_BACKGROUNDS.length]!,
    plateX: 0.3 + random() * 0.4,
    food: Array.from({ length: 5 }, () => ({
      x: (random() - 0.5) * 0.5,
      y: (random() - 0.5) * 0.5,
      r: 0.12 + random() * 0.1,
      color: SIGN_FOOD[Math.floor(random() * SIGN_FOOD.length)]!,
    })),
  }));
  const pixels = new Uint8Array(size * size * 4);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const u = (px + 0.5) / size;
      const v = (py + 0.5) / size;
      const index = Math.floor(u * SIGN_PANELS);
      const panel = panels[index]!;
      const across = u * SIGN_PANELS - index;
      let color = panel.background;

      // A plate in the panel; panels are wider than tall, so stretch U to keep it round.
      const dx = ((across - panel.plateX) * 3.2) / 1.4;
      const dy = (v - 0.5) / 0.7;
      const plate = Math.hypot(dx, dy);
      if (plate < 0.42) color = SIGN_PLATE;
      for (const food of panel.food) {
        if (plate < 0.34 && Math.hypot(dx / 0.42 - food.x, dy / 0.42 - food.y) < food.r * 1.8) color = food.color;
      }
      // Dark frames between and around the panels.
      if (across < 0.025 || across > 0.975 || v < 0.08 || v > 0.92) color = SIGN_FRAME;

      const noise = 1 + (random() - 0.5) * 0.06;
      const offset = (py * size + px) * 4;
      for (let i = 0; i < 3; i++) pixels[offset + i] = Math.min(255, Math.max(0, color[i]! * noise));
      pixels[offset + 3] = 255;
    }
  }

  return pixels;
}

const CABINET_WOOD: RGB = [150, 104, 66];
const CABINET_WOOD_DARK: RGB = [110, 74, 46];
const CABINET_GAP: RGB = [52, 40, 32];
const CABINET_HANDLE: RGB = [205, 205, 200];
const SHELF_BACK: RGB = [70, 58, 50];
const SHELF_BOARD: RGB = [186, 150, 110];
const PRODUCT_COLORS: readonly RGB[] = [
  [40, 120, 60], // green bottles
  [150, 80, 30], // brown bottles
  [220, 50, 45],
  [245, 200, 50],
  [50, 110, 200],
  [240, 240, 235],
  [240, 130, 40],
];
/** Cabinet doors and shelf compartments around the inside. */
const CABINET_DOORS = 12;
const SHELF_COMPARTMENTS = 12;
/** The doors fill the bottom of the wall, two rows of open shelves the rest. */
const DOORS_TOP = 0.45;
const SHELF_ROWS = 2;

/**
 * The inside of a kiosk's round counter, unrolled: U runs around it and V up
 * it. Wooden cabinet doors with handles below; above them, open shelves split
 * into compartments, stocked with bottles, cans and boxes.
 */
export function createKioskCabinetPixels({ size = 256, seed = 29 }: KioskTextureOptions = {}): Uint8Array {
  const random = createRandom(seed);
  const grain = { cells: 16, grid: Array.from({ length: 256 }, random) };
  // What stands in each compartment: a kind of product, a color and how many fit.
  const compartments = Array.from({ length: SHELF_COMPARTMENTS * SHELF_ROWS }, () => ({
    kind: Math.floor(random() * 3), // 0: bottles, 1: cans, 2: boxes
    color: PRODUCT_COLORS[Math.floor(random() * PRODUCT_COLORS.length)]!,
    count: 3 + Math.floor(random() * 3),
  }));
  const pixels = new Uint8Array(size * size * 4);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const u = (px + 0.5) / size;
      const v = (py + 0.5) / size;
      let color: RGB;

      if (v < DOORS_TOP) {
        const door = (u * CABINET_DOORS) % 1;
        const up = v / DOORS_TOP;
        color = mix(CABINET_WOOD_DARK, CABINET_WOOD, valueNoise(grain.grid, grain.cells, (u * 3) % 1, up));
        // Gaps between doors, a plinth at the floor and a rail under the shelves.
        if (door < 0.04 || door > 0.96 || up < 0.06 || up > 0.95) color = CABINET_GAP;
        else if (Math.abs(door - 0.85) < 0.025 && Math.abs(up - 0.7) < 0.1) color = CABINET_HANDLE;
      } else {
        const shelf = (v - DOORS_TOP) / (1 - DOORS_TOP);
        const row = Math.min(SHELF_ROWS - 1, Math.floor(shelf * SHELF_ROWS));
        const inRow = shelf * SHELF_ROWS - row; // 0 at the shelf board, 1 under the next
        const slot = Math.floor(u * SHELF_COMPARTMENTS);
        const across = u * SHELF_COMPARTMENTS - slot;
        const { kind, color: product, count } = compartments[row * SHELF_COMPARTMENTS + slot]!;
        color = SHELF_BACK;

        // Products stand side by side on the board.
        const item = Math.floor(across * count);
        const inItem = across * count - item;
        const centered = Math.abs(inItem - 0.5) * 2;
        if (kind === 0) {
          // Bottles: a body, a narrower neck and a light cap.
          if (inRow < 0.5 && centered < 0.6) color = product;
          else if (inRow < 0.68 && centered < 0.25) color = product;
          else if (inRow < 0.74 && centered < 0.25) color = CABINET_HANDLE;
        } else if (kind === 1) {
          // Cans: short, with a bright band.
          if (inRow < 0.38 && centered < 0.7) color = Math.abs(inRow - 0.2) < 0.06 ? CABINET_HANDLE : product;
        } else if (inRow < 0.6 && centered < 0.85) {
          // Boxes, stacked.
          color = Math.abs(inRow - 0.3) < 0.02 ? mix(product, CABINET_GAP, 0.5) : product;
        }

        // Shelf boards and the dividers between compartments.
        if (inRow < 0.06 || across < 0.03 || across > 0.97) color = SHELF_BOARD;
      }

      const noise = 1 + (random() - 0.5) * 0.06;
      const offset = (py * size + px) * 4;
      for (let i = 0; i < 3; i++) pixels[offset + i] = Math.min(255, Math.max(0, color[i]! * noise));
      pixels[offset + 3] = 255;
    }
  }

  return pixels;
}
