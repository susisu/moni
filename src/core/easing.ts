export const EASING_CURVES = ["inOut", "in", "out"] as const;

export type EasingCurve = (typeof EASING_CURVES)[number];

export const SEGMENT_BEATS = [1, 2, 4, 8] as const;

export type SegmentBeats = (typeof SEGMENT_BEATS)[number];

/**
 * How the time of a channel is eased. The loop is divided into segments of `segmentBeats` beats,
 * and the time is eased within each segment.
 */
export type Easing = {
  curve: EasingCurve;
  /** In [0, 1]. 0 leaves the time as it is, and 1 eases it fully along the curve. */
  strength: number;
  segmentBeats: SegmentBeats;
};

export function createEasing(): Easing {
  return { curve: "inOut", strength: 0, segmentBeats: 8 };
}

/** Returns the curve `step` positions after `curve` in `EASING_CURVES`, wrapping around. */
export function stepEasingCurve(curve: EasingCurve, step: number): EasingCurve {
  const count = EASING_CURVES.length;
  const index = (((EASING_CURVES.indexOf(curve) + step) % count) + count) % count;
  const stepped = EASING_CURVES[index];
  if (stepped === undefined) {
    throw new Error(`No easing curve at index ${index}`);
  }
  return stepped;
}

/**
 * Returns the length `step` positions after `segmentBeats` in `SEGMENT_BEATS`, stopping at the
 * shortest or the longest.
 */
export function stepSegmentBeats(segmentBeats: SegmentBeats, step: number): SegmentBeats {
  const index = Math.min(
    Math.max(SEGMENT_BEATS.indexOf(segmentBeats) + step, 0),
    SEGMENT_BEATS.length - 1,
  );
  const stepped = SEGMENT_BEATS[index];
  if (stepped === undefined) {
    throw new Error(`No segment length at index ${index}`);
  }
  return stepped;
}

/** Returns the eased progress for a progress `u` in [0, 1]. */
export function ease(curve: EasingCurve, u: number): number {
  switch (curve) {
    case "in":
      return u ** 3;
    case "out":
      return 1 - (1 - u) ** 3;
    case "inOut":
      return u < 0.5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2;
    default:
      throw new Error(`Unknown easing curve: ${String(curve satisfies never)}`);
  }
}

/**
 * Returns the time in beats from the start of the loop eased by `easing`, which is in
 * [0, loopBeats). `loopBeats` must be a multiple of `easing.segmentBeats`.
 */
export function easeTime(time: number, easing: Easing, loopBeats: number): number {
  const { curve, strength, segmentBeats } = easing;
  const segmentStart = Math.floor(time / segmentBeats) * segmentBeats;
  const u = (time - segmentStart) / segmentBeats;
  const eased = u + (ease(curve, u) - u) * strength;
  // The eased progress can round to 1 at the end of a segment, which is the start of the next one.
  return (segmentStart + eased * segmentBeats) % loopBeats;
}
