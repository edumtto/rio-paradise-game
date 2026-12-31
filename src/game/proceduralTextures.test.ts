import { describe, expect, it } from "vitest";
import {
  createBarkPixels,
  createCanopyPixels,
  CANOPY_HEM_V,
  createCementPixels,
  createCobblestonePixels,
  createFrondPixels,
  createKioskCabinetPixels,
  createKioskCounterPixels,
  createKioskSignPixels,
  createSandPixels,
} from "./proceduralTextures.ts";

const SIZE = 64;

function brightness(pixels: Uint8Array, x: number, y: number): number {
  const offset = (y * SIZE + x) * 4;
  return (pixels[offset]! + pixels[offset + 1]! + pixels[offset + 2]!) / 3;
}

/** Mean brightness difference between two columns. */
function columnDifference(pixels: Uint8Array, a: number, b: number): number {
  let total = 0;
  for (let y = 0; y < SIZE; y++) total += Math.abs(brightness(pixels, a, y) - brightness(pixels, b, y));
  return total / SIZE;
}

describe("createCobblestonePixels", () => {
  const pixels = createCobblestonePixels({ size: SIZE, stonesPerSide: 4 });

  it("fills an opaque RGBA square", () => {
    expect(pixels.length).toBe(SIZE * SIZE * 4);
    for (let i = 3; i < pixels.length; i += 4) expect(pixels[i]).toBe(255);
  });

  it("is the same for the same seed", () => {
    expect(createCobblestonePixels({ size: SIZE, stonesPerSide: 4 })).toEqual(pixels);
    expect(createCobblestonePixels({ size: SIZE, stonesPerSide: 4, seed: 8 })).not.toEqual(pixels);
  });

  it("draws light stones with dark grout between them", () => {
    const values = Array.from({ length: SIZE * SIZE }, (_, i) => brightness(pixels, i % SIZE, Math.floor(i / SIZE)));
    const grout = values.filter((v) => v < 130).length / values.length;

    expect(grout).toBeGreaterThan(0.05);
    expect(grout).toBeLessThan(0.4);
    expect(Math.max(...values)).toBeGreaterThan(180);
  });

  it("tiles seamlessly: opposite edges match like neighboring pixels do", () => {
    const seam = columnDifference(pixels, SIZE - 1, 0);
    const neighbors = columnDifference(pixels, 0, 1);

    expect(seam).toBeLessThan(neighbors * 2 + 5);
  });
});

/** Mean brightness difference between two rows. */
function rowDifference(pixels: Uint8Array, a: number, b: number): number {
  let total = 0;
  for (let x = 0; x < SIZE; x++) total += Math.abs(brightness(pixels, x, a) - brightness(pixels, x, b));
  return total / SIZE;
}

describe("createCementPixels", () => {
  const pixels = createCementPixels({ size: SIZE });

  it("fills an opaque RGBA square and is the same for the same seed", () => {
    expect(pixels.length).toBe(SIZE * SIZE * 4);
    expect(createCementPixels({ size: SIZE })).toEqual(pixels);
    expect(createCementPixels({ size: SIZE, seed: 3 })).not.toEqual(pixels);
  });

  it("varies like cement around a mid grey", () => {
    const values = Array.from({ length: SIZE * SIZE }, (_, i) => brightness(pixels, i % SIZE, Math.floor(i / SIZE)));
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;

    expect(mean).toBeGreaterThan(150);
    expect(mean).toBeLessThan(210);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(20);
  });

  it("tiles seamlessly top to bottom", () => {
    expect(rowDifference(pixels, SIZE - 1, 0)).toBeLessThan(rowDifference(pixels, 0, 1) * 2 + 5);
  });

  it("draws a darker joint along the left edge", () => {
    expect(columnDifference(pixels, 0, SIZE / 2)).toBeGreaterThan(30);
  });
});

describe("createBarkPixels", () => {
  const pixels = createBarkPixels({ size: SIZE });

  it("is opaque and tiles seamlessly both ways", () => {
    for (let i = 3; i < pixels.length; i += 4) expect(pixels[i]).toBe(255);
    expect(columnDifference(pixels, SIZE - 1, 0)).toBeLessThan(columnDifference(pixels, 0, 1) * 2 + 5);
    expect(rowDifference(pixels, SIZE - 1, 0)).toBeLessThan(rowDifference(pixels, 0, 1) * 2 + 15);
  });

  it("darkens a scar at the base of each ring", () => {
    const rowBrightness = (y: number) =>
      Array.from({ length: SIZE }, (_, x) => brightness(pixels, x, y)).reduce((a, b) => a + b) / SIZE;
    const ring = SIZE / 4;

    expect(rowBrightness(1)).toBeLessThan(rowBrightness(ring / 2) - 15);
  });
});

describe("createFrondPixels", () => {
  const pixels = createFrondPixels({ size: SIZE * 2 });
  const size = SIZE * 2;
  const alpha = (x: number, y: number) => pixels[(y * size + x) * 4 + 3];

  it("has an opaque stem down the middle", () => {
    for (let y = 0; y < size * 0.9; y += 8) expect(alpha(size / 2, y)).toBe(255);
  });

  it("cuts leaflets out of a transparent background, short at both ends", () => {
    let opaque = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] === 255) opaque++;
    const coverage = opaque / (size * size);

    expect(coverage).toBeGreaterThan(0.15);
    expect(coverage).toBeLessThan(0.7);
    expect(alpha(2, 2)).toBe(0);
    expect(alpha(size - 3, size - 3)).toBe(0);
  });

  it("comes in a dry brown palette for dead fronds", () => {
    const dry = createFrondPixels({ size, palette: "dry" });
    const stem = (size / 2 + size * (size / 2)) * 4;

    expect(dry[stem]!).toBeGreaterThan(dry[stem + 1]!); // red over green
    expect(pixels[stem + 1]!).toBeGreaterThan(pixels[stem + 2]!); // green over blue
  });
});

describe("createSandPixels", () => {
  const pixels = createSandPixels({ size: SIZE });

  it("is near white with grain, so the sand's colors show through", () => {
    const values = Array.from({ length: SIZE * SIZE }, (_, i) => brightness(pixels, i % SIZE, Math.floor(i / SIZE)));
    const mean = values.reduce((a, b) => a + b) / values.length;

    expect(mean).toBeGreaterThan(215);
    expect(Math.min(...values)).toBeLessThan(200);
  });

  it("tiles seamlessly both ways", () => {
    expect(columnDifference(pixels, SIZE - 1, 0)).toBeLessThan(columnDifference(pixels, 0, 1) * 2 + 5);
    expect(rowDifference(pixels, SIZE - 1, 0)).toBeLessThan(rowDifference(pixels, 0, 1) * 2 + 5);
  });
});

describe("createCanopyPixels", () => {
  const BLUE = [40, 90, 220] as const;
  const WHITE = [245, 245, 240] as const;
  const blueness = (pixels: Uint8Array, x: number, y: number) => {
    const offset = (y * SIZE + x) * 4;
    return pixels[offset + 2]! - pixels[offset]!;
  };

  it("fills an opaque RGBA square, the same for the same design", () => {
    const pixels = createCanopyPixels({ size: SIZE, design: { pattern: "rings", colors: [BLUE, WHITE] } });

    expect(pixels.length).toBe(SIZE * SIZE * 4);
    for (let i = 3; i < pixels.length; i += 4) expect(pixels[i]).toBe(255);
    expect(createCanopyPixels({ size: SIZE, design: { pattern: "rings", colors: [BLUE, WHITE] } })).toEqual(pixels);
  });

  it("stripes rings from the top down, and panels around", () => {
    const rings = createCanopyPixels({ size: SIZE, design: { pattern: "rings", colors: [BLUE, WHITE] } });
    const panels = createCanopyPixels({ size: SIZE, design: { pattern: "panels", colors: [BLUE, WHITE] } });
    const ring = Math.round((SIZE * CANOPY_HEM_V) / 8);

    // Down a column, rings alternate; across a row, they don't change.
    expect(blueness(rings, 20, ring / 2)).toBeGreaterThan(100);
    expect(blueness(rings, 20, ring + ring / 2)).toBeLessThan(20);
    expect(Math.abs(blueness(rings, 3, ring / 2) - blueness(rings, 40, ring / 2))).toBeLessThan(20);

    // Around a row, panels alternate.
    const panel = SIZE / 8;
    expect(blueness(panels, panel / 2, 30)).toBeGreaterThan(100);
    expect(blueness(panels, panel + panel / 2, 30)).toBeLessThan(20);
  });

  it("scatters a print over plain fabric", () => {
    const stars = createCanopyPixels({ size: 128, design: { pattern: "stars", colors: [BLUE, WHITE] } });
    let white = 0;
    for (let i = 0; i < stars.length; i += 4) if (stars[i]! > 200 && stars[i + 2]! > 200) white++;
    const share = white / (128 * 128);

    expect(share).toBeGreaterThan(0.02);
    expect(share).toBeLessThan(0.3);
  });
});

describe("createKioskCounterPixels", () => {
  const pixels = createKioskCounterPixels({ size: SIZE });

  it("is mostly white, with wooden stripes running around it", () => {
    let white = 0;
    for (let y = 0; y < SIZE; y++) if (brightness(pixels, 0, y) > 200) white++;
    expect(white / SIZE).toBeGreaterThan(0.5);
    expect(white / SIZE).toBeLessThan(0.85);

    // Stripes run around (along U): any row is the same shade all the way across.
    for (let y = 0; y < SIZE; y += 7) expect(Math.abs(brightness(pixels, 3, y) - brightness(pixels, 40, y))).toBeLessThan(40);
  });
});

describe("createKioskSignPixels", () => {
  const pixels = createKioskSignPixels({ size: SIZE });

  it("frames a row of brightly colored menu boards", () => {
    // The top and bottom edges are the dark frame.
    expect(brightness(pixels, 20, 1)).toBeLessThan(60);
    expect(brightness(pixels, 20, SIZE - 2)).toBeLessThan(60);
    // Boards differ in color around the band.
    expect(columnDifference(pixels, 5, 5 + Math.round(SIZE / 6))).toBeGreaterThan(20);
  });
});

describe("createKioskCabinetPixels", () => {
  const pixels = createKioskCabinetPixels({ size: SIZE });
  const color = (x: number, y: number) => Array.from(pixels.slice((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3));

  it("puts wooden cabinet doors along the bottom", () => {
    // Middle of a door, a quarter of the way up: brownish wood.
    const [r, g, b] = color(Math.round(SIZE / 24), Math.round(SIZE * 0.25));
    expect(r!).toBeGreaterThan(b! + 30);
    expect(r!).toBeGreaterThan(g!);
  });

  it("stocks the shelves above with products in many colors", () => {
    const colors = new Set<string>();
    for (let y = Math.round(SIZE * 0.5); y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const [r, g, b] = color(x, y);
        colors.add([r! >> 5, g! >> 5, b! >> 5].join());
      }
    }
    expect(colors.size).toBeGreaterThan(8);
  });
});
