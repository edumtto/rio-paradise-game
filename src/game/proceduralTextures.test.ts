import { describe, expect, it } from "vitest";
import { createCementPixels, createCobblestonePixels } from "./proceduralTextures.ts";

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
