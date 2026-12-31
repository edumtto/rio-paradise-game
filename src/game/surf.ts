// The surf at the shore, like Copacabana's: each wave breaks offshore, rolls in
// as a band of foam, then washes up over the wet sand and slides back down,
// sometimes while the next one is already rolling in. Every wave is a little
// different: it arrives early or late, at its own angle and with its own bend,
// and washes up its own distance. Pure functions of position and time, so they
// are easy to test; Sea.ts samples them every frame and draws the water from them.

import type { Beach } from "./beach.ts";

/** Average seconds between waves at any one point on the beach. */
export const WAVE_PERIOD = 7;
/** How far offshore the waves break, in world units. */
export const SURF_WIDTH = 9;
/** Seconds a wave takes to roll in from the break to the shore. */
const APPROACH_SECONDS = 2.1;
/** Seconds a wave spends washing up the sand and sliding back. */
const WASH_SECONDS = 4.9;
/** Share of the wash spent rushing up the sand; the rest slides back down. */
const UPRUSH = 0.3;
/** Seconds after reaching the shore that a wave's spent band is moved back to the break. */
const BAND_RESET_SECONDS = 0.5;
/**
 * How far up the sand a wave can wash, as shares of the beach's depth: it always
 * stays on the wet sand by the water (see `sandColorAt`), never the dry sand.
 */
const MIN_REACH = 0.05;
const MAX_REACH = 0.12;
/**
 * Most a wave arrives early or late, in seconds. Kept small enough that waves at
 * one point stay at least 3 s apart, so two never roll in at once.
 */
const MAX_JITTER = 2;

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

/** A repeatable random number in [0, 1) for wave number `wave`. */
function random(wave: number, salt: number): number {
  const value = Math.sin(wave * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

/**
 * When wave number `wave` reaches the shore at `x`. Waves come in at an angle
 * on average; each one also shifts, tilts and bends that line a little.
 */
function arrivalTime(wave: number, x: number): number {
  const angle = 0.04 * x + 1.1 * Math.sin(x * 0.045);
  const early = (random(wave, 1) - 0.5) * 1.2;
  const tilt = 0.9 * Math.sin(x * (0.015 + 0.03 * random(wave, 2)) + 6.3 * random(wave, 3));
  const bend = 0.5 * Math.sin(x * (0.05 + 0.06 * random(wave, 4)) + 6.3 * random(wave, 5));
  return wave * WAVE_PERIOD + angle + early + tilt + bend;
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
  const state: SurfState = {
    front: beach.shorelineZ,
    sheen: beach.shorelineZ,
    breaker: beach.shorelineZ - SURF_WIDTH,
    breakerStrength: 0,
  };

  // Only waves this close to `time` can be rolling in or washing up.
  const nominal = (time - arrivalTime(0, x)) / WAVE_PERIOD;
  const first = Math.floor(nominal - (WASH_SECONDS + 2 * MAX_JITTER) / WAVE_PERIOD) - 1;
  const last = Math.ceil(nominal + (APPROACH_SECONDS + 2 * MAX_JITTER) / WAVE_PERIOD) + 1;
  let lastArrival = -Infinity;

  for (let wave = first; wave <= last; wave++) {
    const arrival = arrivalTime(wave, x);
    const since = time - arrival;

    if (since >= -APPROACH_SECONDS && since < 0) {
      const progress = 1 + since / APPROACH_SECONDS;
      // Waves slow down as they reach the shallows.
      const travelled = 1 - (1 - progress) * (1 - progress);
      state.breaker = beach.shorelineZ - SURF_WIDTH * (1 - travelled);
      state.breakerStrength = Math.sqrt(Math.sin(Math.PI * progress));
    } else if (since >= 0) {
      lastArrival = Math.max(lastArrival, arrival);
    }

    if (since >= 0 && since < WASH_SECONDS) {
      // Overlapping washes (one sliding back as the next rushes up) merge into one sheet.
      const progress = since / WASH_SECONDS;
      const peak = beach.shorelineZ + reach(wave, x) * depth;
      const front = beach.shorelineZ + (peak - beach.shorelineZ) * washHeight(progress);
      // While the water slides back, the sand it left stays wet for a while.
      const backwash = Math.max(0, (progress - UPRUSH) / (1 - UPRUSH));
      const sheen = progress < UPRUSH ? front : front + (peak - front) * (1 - backwash ** 3);
      state.front = Math.max(state.front, front);
      state.sheen = Math.max(state.sheen, sheen);
    }
  }

  // A spent band stays at the shore for a moment before going back to the break:
  // Sea.ts blends neighboring samples, so it must only move while it's invisible.
  if (state.breakerStrength === 0 && time - lastArrival < BAND_RESET_SECONDS) {
    state.breaker = beach.shorelineZ;
  }
  return state;
}

/** The highest Z any wave washes up to. */
export function maxReachZ(beach: Beach): number {
  return beach.shorelineZ + MAX_REACH * (beach.backZ - beach.shorelineZ);
}

/** Whether the sea or a wave's wash covers a point at a moment in time. */
export function isUnderwater(beach: Beach, x: number, z: number, time: number): boolean {
  return z <= surfAt(beach, x, time).front;
}
