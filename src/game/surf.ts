// The surf at the shore, like Copacabana's: each wave breaks offshore, rolls in
// as a band of foam, then washes up over the wet sand and slides back down.
// Waves arrive a little out of step along the beach, so the wash front curves
// and wanders. Pure functions of position and time, so they are easy to test;
// Sea.ts samples them every frame and draws the water from them.

import type { Beach } from "./beach.ts";

/** Seconds between waves at any one point on the beach. */
export const WAVE_PERIOD = 7;
/** How far offshore the waves break, in world units. */
export const SURF_WIDTH = 9;
/** Share of each wave's cycle spent rolling in from the break to the shore. */
const APPROACH = 0.3;
/** Share of the wash spent rushing up the sand; the rest slides back down. */
const UPRUSH = 0.3;
/**
 * How far up the sand a wave can wash, as shares of the beach's depth: it always
 * stays on the wet sand by the water (see `sandColorAt`), never the dry sand.
 */
const MIN_REACH = 0.05;
const MAX_REACH = 0.12;

export interface SurfState {
  /** Z of the wash's leading edge; the shoreline while no wash is on the sand. */
  front: number;
  /** Z the wave washed up to; sand between `front` and here is still glistening. */
  sheen: number;
  /** Z of the band of foam rolling in from where the wave broke. */
  breaker: number;
  /** 0-1: how strong that band of foam is (it fades in offshore and into the wash). */
  breakerStrength: number;
}

/** Seconds by which waves at `x` lag behind those at x = 0, so they come in at an angle. */
function arrivalDelay(x: number): number {
  return 0.04 * x + 1.1 * Math.sin(x * 0.045);
}

/** How far up the sand wave number `wave` washes at `x`, as a share of the beach's depth. */
function reach(wave: number, x: number): number {
  const shape = 0.5 + 0.3 * Math.sin(x * 0.06 + wave * 2.3) + 0.2 * Math.sin(x * 0.17 + wave * 5.1);
  return MIN_REACH + (MAX_REACH - MIN_REACH) * shape;
}

/** 0 → 1 → 0 over the wash: a fast rush up the sand, then a slower slide back. */
function washHeight(progress: number): number {
  if (progress < UPRUSH) {
    const rest = 1 - progress / UPRUSH;
    return 1 - rest * rest;
  }
  return 0.5 + 0.5 * Math.cos((Math.PI * (progress - UPRUSH)) / (1 - UPRUSH));
}

/** The surf at a point along the beach at a moment in time. */
export function surfAt(beach: Beach, x: number, time: number): SurfState {
  const depth = beach.backZ - beach.shorelineZ;
  const cycles = (time - arrivalDelay(x)) / WAVE_PERIOD;
  const wave = Math.floor(cycles);
  const phase = cycles - wave;

  if (phase < APPROACH) {
    const progress = phase / APPROACH;
    // Waves slow down as they reach the shallows.
    const travelled = 1 - (1 - progress) * (1 - progress);
    return {
      front: beach.shorelineZ,
      sheen: beach.shorelineZ,
      breaker: beach.shorelineZ - SURF_WIDTH * (1 - travelled),
      breakerStrength: Math.sqrt(Math.sin(Math.PI * progress)),
    };
  }

  const progress = (phase - APPROACH) / (1 - APPROACH);
  const peak = beach.shorelineZ + reach(wave, x) * depth;
  const front = beach.shorelineZ + (peak - beach.shorelineZ) * washHeight(progress);
  // While the water slides back, the sand it left stays wet for a while.
  const backwash = Math.max(0, (progress - UPRUSH) / (1 - UPRUSH));
  const sheen = progress < UPRUSH ? front : front + (peak - front) * (1 - backwash ** 3);
  // The next wave's band starts at the break. Wait until it has faded out at the
  // shore before moving it there, so the texture never blends between the two.
  const breaker = progress < 0.5 ? beach.shorelineZ : beach.shorelineZ - SURF_WIDTH;
  return { front, sheen, breaker, breakerStrength: 0 };
}

/** The highest Z any wave washes up to. */
export function maxReachZ(beach: Beach): number {
  return beach.shorelineZ + MAX_REACH * (beach.backZ - beach.shorelineZ);
}
