/**
 * The global clock.
 *
 * This is mutable and updated in place on every frame, so that no objects are allocated in the
 * render loop.
 */
export type Clock = {
  /** Tempo in beats per minute. */
  bpm: number;
  /** Accumulated number of beats. */
  beats: number;
};

const INITIAL_BPM = 120;

export function createClock(): Clock {
  return { bpm: INITIAL_BPM, beats: 0 };
}

/**
 * Returns the number of beats after `elapsedMs` milliseconds have passed at `bpm`.
 */
export function advanceBeats(beats: number, bpm: number, elapsedMs: number): number {
  return beats + (elapsedMs * bpm) / 60_000;
}
