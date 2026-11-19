/** A sequence of taps, from which the BPM is estimated. Times are in milliseconds. */
export type Taps = {
  readonly firstTime: number;
  readonly lastTime: number;
  readonly count: number;
};

/** A tap more than this after the last tap starts a new sequence. */
const TIMEOUT_MS = 1250;
/** The number of taps needed to estimate the BPM. */
const MIN_TAPS = 4;

/** Returns the sequence of taps after a tap at `time`. */
export function tap(taps: Taps | undefined, time: number): Taps {
  if (taps === undefined || time - taps.lastTime > TIMEOUT_MS) {
    return { firstTime: time, lastTime: time, count: 1 };
  }
  return { firstTime: taps.firstTime, lastTime: time, count: taps.count + 1 };
}

/**
 * Returns the BPM from the average interval of the taps, or `undefined` if there are not enough
 * taps.
 */
export function estimateBpm(taps: Taps): number | undefined {
  const duration = taps.lastTime - taps.firstTime;
  if (taps.count < MIN_TAPS || duration <= 0) {
    return undefined;
  }
  return (60_000 * (taps.count - 1)) / duration;
}
