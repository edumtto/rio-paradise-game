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
