/**
 * The global clock.
 *
 * This is mutable and updated in place on every frame, so that no objects are allocated in the
 * render loop.
 */
export type Clock = {
  /** Tempo in beats per minute, in [1, 573]. */
  bpm: number;
  /** Multiplier for the speed at which the beats advance. 1 when not nudged. */
  rate: number;
  /** Accumulated number of beats. */
  beats: number;
};

const INITIAL_BPM = 120;
export const MIN_BPM = 1;
export const MAX_BPM = 573;

export function createClock(): Clock {
  return { bpm: INITIAL_BPM, rate: 1, beats: 0 };
}

/**
 * Returns the number of beats after `elapsedMs` milliseconds have passed at `bpm` multiplied by
 * `rate`.
 */
export function advanceBeats(beats: number, bpm: number, rate: number, elapsedMs: number): number {
  return beats + (elapsedMs * bpm * rate) / 60_000;
}

/** Returns the smallest multiple of `unit` that is greater than `beats`. */
export function skipBeats(beats: number, unit: number): number {
  return (Math.floor(beats / unit) + 1) * unit;
}

/** Operations on the clock, through which controllers change it. */
export type ClockControls = {
  readonly getBpm: () => number;
  /** Sets the BPM, clamped to [1, 573]. */
  readonly setBpm: (bpm: number) => void;
  readonly setRate: (rate: number) => void;
  /** Advances the beats to the next multiple of `unit`. */
  readonly skip: (unit: number) => void;
};

export function createClockControls(clock: Clock): ClockControls {
  return {
    getBpm: () => clock.bpm,
    setBpm: (bpm) => {
      // oxlint-disable-next-line no-param-reassign
      clock.bpm = Math.min(Math.max(bpm, MIN_BPM), MAX_BPM);
    },
    setRate: (rate) => {
      // oxlint-disable-next-line no-param-reassign
      clock.rate = rate;
    },
    skip: (unit) => {
      // oxlint-disable-next-line no-param-reassign
      clock.beats = skipBeats(clock.beats, unit);
    },
  };
}
