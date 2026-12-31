import { describe, expect, it } from "vitest";
import { beachHeightAt, sandColorAt, waterLevel, type Beach } from "./beach.ts";

const beach: Beach = { backZ: 0, shorelineZ: -36, drop: 1.8 };
const brightness = ([r, g, b]: readonly number[]) => (r! + g! + b!) / 3;

describe("beachHeightAt", () => {
  it("runs from the sidewalk level down to the water at the shoreline", () => {
    expect(beachHeightAt(beach, 5)).toBe(0);
    expect(beachHeightAt(beach, 0)).toBeCloseTo(0);
    expect(beachHeightAt(beach, -36)).toBeCloseTo(waterLevel(beach));
  });

  it("drops steadily toward the sea, gently at first and steeper near the water", () => {
    let previous = 0;
    for (let z = -1; z >= -36; z--) {
      const height = beachHeightAt(beach, z);
      expect(height).toBeLessThan(previous);
      previous = height;
    }

    const nearSidewalk = beachHeightAt(beach, 0) - beachHeightAt(beach, -6);
    const nearWater = beachHeightAt(beach, -30) - beachHeightAt(beach, -36);
    expect(nearWater).toBeGreaterThan(nearSidewalk * 4);
  });

  it("keeps sloping under the water", () => {
    expect(beachHeightAt(beach, -40)).toBeLessThan(waterLevel(beach) - 0.4);
  });
});

describe("sandColorAt", () => {
  it("is palest on the dry sand and darkest at the waterline", () => {
    const dry = sandColorAt(beach, 0, -12);
    const wet = sandColorAt(beach, 0, -33);
    const waterline = sandColorAt(beach, 0, -36);

    expect(brightness(dry)).toBeGreaterThan(brightness(wet) + 30);
    expect(brightness(waterline)).toBeLessThan(brightness(wet));
  });

  it("is slightly darker where it's trampled by the sidewalk", () => {
    expect(brightness(sandColorAt(beach, 0, -0.2))).toBeLessThan(brightness(sandColorAt(beach, 0, -12)));
  });

  it("wanders the wet edge along the beach instead of drawing a straight line", () => {
    const edge = -36 * 0.85;
    const shades = Array.from({ length: 40 }, (_, i) => brightness(sandColorAt(beach, i * 3, edge)));

    expect(Math.max(...shades) - Math.min(...shades)).toBeGreaterThan(15);
  });
});
