/**
 * The global clock.
 *
 * This is mutable and updated in place on every frame, so that no objects are allocated in the
 * render loop.
 */
export type Clock = {
  /** Tempo in beats per minute. */
  bpm: number;
  /** Multiplier for the speed at which the beats advance. 1 when not nudged. */
  rate: number;
  /** Accumulated number of beats. */
  beats: number;
};

const INITIAL_BPM = 120;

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

/** Returns the smallest multiple of 8 that is greater than `beats`. */
export function skipBeats(beats: number): number {
  return (Math.floor(beats / 8) + 1) * 8;
}

/** Operations on the clock, through which controllers change it. */
export type ClockControls = {
  readonly setBpm: (bpm: number) => void;
  readonly setRate: (rate: number) => void;
  /** Advances the beats to the next multiple of 8. */
  readonly skip: () => void;
};

export function createClockControls(clock: Clock): ClockControls {
  return {
    setBpm: (bpm) => {
      // oxlint-disable-next-line no-param-reassign
      clock.bpm = bpm;
    },
    setRate: (rate) => {
      // oxlint-disable-next-line no-param-reassign
      clock.rate = rate;
    },
    skip: () => {
      // oxlint-disable-next-line no-param-reassign
      clock.beats = skipBeats(clock.beats);
    },
  };
}
