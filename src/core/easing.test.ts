import { describe, expect, it } from "vitest";

import {
  ease,
  easeTime,
  stepEasingCurve,
  stepSegmentBeats,
  type Easing,
  type SegmentBeats,
} from "./easing.ts";

describe("stepEasingCurve", () => {
  it("returns the next or previous curve", () => {
    expect(stepEasingCurve("in", 1)).toBe("out");
    expect(stepEasingCurve("in", -1)).toBe("inOut");
  });

  it("wraps around at the ends", () => {
    expect(stepEasingCurve("out", 1)).toBe("inOut");
    expect(stepEasingCurve("inOut", -1)).toBe("out");
  });
});

describe("stepSegmentBeats", () => {
  it("returns the next or previous length", () => {
    expect(stepSegmentBeats(2, 1)).toBe(4);
    expect(stepSegmentBeats(2, -1)).toBe(1);
  });

  it("stops at the shortest and the longest", () => {
    expect(stepSegmentBeats(8, 1)).toBe(8);
    expect(stepSegmentBeats(1, -1)).toBe(1);
  });
});

describe("ease", () => {
  it("starts at 0 and ends at 1", () => {
    for (const curve of ["in", "out", "inOut"] as const) {
      expect(ease(curve, 0)).toBe(0);
      expect(ease(curve, 1)).toBe(1);
    }
  });

  it("starts slowly with in", () => {
    expect(ease("in", 0.5)).toBe(0.125);
  });

  it("starts quickly with out", () => {
    expect(ease("out", 0.5)).toBe(0.875);
  });

  it("starts and ends slowly with inOut", () => {
    expect(ease("inOut", 0.25)).toBe(0.0625);
    expect(ease("inOut", 0.5)).toBe(0.5);
    expect(ease("inOut", 0.75)).toBe(0.9375);
  });
});

function easing(strength: number, segmentBeats: SegmentBeats): Easing {
  return { curve: "in", strength, segmentBeats };
}

describe("easeTime", () => {
  it("leaves the time as it is with the strength 0", () => {
    expect(easeTime(5.5, easing(0, 4), 8)).toBe(5.5);
  });

  it("eases the time within each segment with the strength 1", () => {
    expect(easeTime(2, easing(1, 4), 8)).toBe(0.5);
    expect(easeTime(6, easing(1, 4), 8)).toBe(4.5);
  });

  it("interpolates between the time and the eased time with the strength", () => {
    expect(easeTime(6, easing(0.5, 4), 8)).toBe(5.25);
  });

  it("keeps the starts of the segments", () => {
    expect(easeTime(0, easing(1, 2), 8)).toBe(0);
    expect(easeTime(4, easing(1, 2), 8)).toBe(4);
  });

  it("returns a time within the loop at the end of the loop", () => {
    const time = easeTime(8 - Number.EPSILON * 4, { ...easing(1, 8), curve: "out" }, 8);
    expect(time).toBeGreaterThanOrEqual(0);
    expect(time).toBeLessThan(8);
  });
});
