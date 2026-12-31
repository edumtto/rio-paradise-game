import { describe, expect, it } from "vitest";
import type { Beach } from "./beach.ts";
import { SURF_WIDTH, WAVE_PERIOD, isUnderwater, maxReachZ, surfAt } from "./surf.ts";

const beach: Beach = { backZ: 0, shorelineZ: -36, drop: 1.8 };
/** Share of the way across the beach, as in beach.ts: 0 at the sidewalk, 1 at the water. */
const across = (z: number) => (beach.backZ - z) / (beach.backZ - beach.shorelineZ);

function sample(x: number, from = 0, to = 3 * WAVE_PERIOD, step = 0.05) {
  const states = [];
  for (let time = from; time <= to; time += step) states.push(surfAt(beach, x, time));
  return states;
}

describe("surfAt", () => {
  it("washes up over the wet sand by the water but never onto the dry sand", () => {
    for (const x of [-50, -13, 0, 7, 42]) {
      const fronts = sample(x).map((s) => s.front);

      expect(Math.min(...fronts)).toBeCloseTo(beach.shorelineZ);
      expect(across(Math.max(...fronts))).toBeLessThan(0.97);
      for (const front of fronts) {
        expect(front).toBeGreaterThanOrEqual(beach.shorelineZ);
        expect(front).toBeLessThanOrEqual(maxReachZ(beach));
        expect(across(front)).toBeGreaterThan(0.86);
      }
    }
  });

  it("moves smoothly, without the wash jumping", () => {
    const states = sample(3, 0, 4 * WAVE_PERIOD, 0.02);
    for (let i = 1; i < states.length; i++) {
      expect(Math.abs(states[i]!.front - states[i - 1]!.front)).toBeLessThan(0.15);
      expect(Math.abs(states[i]!.sheen - states[i - 1]!.sheen)).toBeLessThan(0.15);
    }
  });

  it("rushes up faster than it slides back", () => {
    const states = sample(0, 0, 2 * WAVE_PERIOD, 0.02);
    const steps = states.slice(1).map((s, i) => s.front - states[i]!.front);

    expect(Math.max(...steps)).toBeGreaterThan(-Math.min(...steps) * 1.5);
  });

  it("leaves the sand glistening behind the water as it slides back", () => {
    const states = sample(5);

    for (const { front, sheen } of states) expect(sheen).toBeGreaterThanOrEqual(front - 1e-9);
    expect(states.some(({ front, sheen }) => sheen - front > 1)).toBe(true);
  });

  it("rolls a band of foam in from the break, fading in and out", () => {
    const rolling = sample(0).filter((s) => s.breakerStrength > 0);

    for (const { breaker } of rolling) {
      expect(breaker).toBeGreaterThanOrEqual(beach.shorelineZ - SURF_WIDTH);
      expect(breaker).toBeLessThanOrEqual(beach.shorelineZ);
    }
    expect(Math.max(...rolling.map((s) => s.breakerStrength))).toBeGreaterThan(0.9);
    expect(Math.min(...rolling.map((s) => s.breakerStrength))).toBeLessThan(0.3);
  });

  it("only moves the foam band between neighboring points while it can't be seen", () => {
    // Sea.ts blends the surf between samples 1 unit apart, so a visible band must line up.
    for (let time = 0; time < 2 * WAVE_PERIOD; time += 0.1) {
      for (let x = -40; x < 40; x++) {
        const a = surfAt(beach, x, time);
        const b = surfAt(beach, x + 1, time);
        if (Math.abs(a.breaker - b.breaker) > 1) expect(Math.max(a.breakerStrength, b.breakerStrength)).toBeLessThan(0.5);
      }
    }
  });

  it("brings each wave in at its own time and angle, but never two at once", () => {
    // When the band of foam reaches the shore at a point, for the first 12 waves.
    const arrivals = (x: number, count = 12) => {
      const times: number[] = [];
      let rolling = false;
      for (let time = 0; times.length < count; time += 0.01) {
        const { breakerStrength } = surfAt(beach, x, time);
        if (rolling && breakerStrength === 0) times.push(time);
        rolling = breakerStrength > 0;
      }
      return times;
    };
    const here = arrivals(0);
    const along = arrivals(30, 16);

    const gaps = here.slice(1).map((time, i) => time - here[i]!);
    expect(Math.min(...gaps)).toBeGreaterThan(2.9);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(1);

    // How much later each wave reaches x = 30 than x = 0, i.e. its angle.
    const lags = here.map((time) => along.find((t) => Math.abs(t - time) < WAVE_PERIOD / 2)! - time);
    expect(Math.max(...lags) - Math.min(...lags)).toBeGreaterThan(0.5);
  });

  it("reaches different heights along the beach, so the wash front curves", () => {
    const fronts = Array.from({ length: 40 }, (_, i) => surfAt(beach, i * 4, 10).front);

    expect(Math.max(...fronts) - Math.min(...fronts)).toBeGreaterThan(1);
  });
});

describe("isUnderwater", () => {
  it("is always true in the sea, never on the dry sand, and sometimes in between", () => {
    const times = Array.from({ length: 200 }, (_, i) => i * 0.1);

    expect(times.every((t) => isUnderwater(beach, 0, beach.shorelineZ - 0.5, t))).toBe(true);
    expect(times.some((t) => isUnderwater(beach, 0, maxReachZ(beach) + 0.1, t))).toBe(false);
    const washed = times.filter((t) => isUnderwater(beach, 0, beach.shorelineZ + 1, t)).length;
    expect(washed).toBeGreaterThan(0);
    expect(washed).toBeLessThan(times.length);
  });
});
