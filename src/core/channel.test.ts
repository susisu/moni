import { describe, expect, it } from "vitest";

import { loopTime, moveLayer, startOnRestart, stepBlendMode } from "./channel.ts";

describe("loopTime", () => {
  it("returns the beats from the start within the first loop", () => {
    expect(loopTime(13.5, 8, 16)).toBe(5.5);
  });

  it("wraps around at the end of the loop", () => {
    expect(loopTime(24, 8, 16)).toBe(0);
    expect(loopTime(30.5, 8, 16)).toBe(6.5);
  });

  it("returns a non-negative time before the start", () => {
    expect(loopTime(6, 8, 16)).toBe(14);
  });
});

describe("startOnRestart", () => {
  it("returns the last multiple of 8", () => {
    expect(startOnRestart(0.5)).toBe(0);
    expect(startOnRestart(13.5)).toBe(8);
  });

  it("returns the beats when the beats is a multiple of 8", () => {
    expect(startOnRestart(0)).toBe(0);
    expect(startOnRestart(16)).toBe(16);
  });
});

describe("stepBlendMode", () => {
  it("returns the next or previous blend mode", () => {
    expect(stepBlendMode("add", 1)).toBe("multiply");
    expect(stepBlendMode("add", -1)).toBe("normal");
  });

  it("wraps around at the ends", () => {
    expect(stepBlendMode("difference", 1)).toBe("normal");
    expect(stepBlendMode("normal", -1)).toBe("difference");
  });
});

describe("moveLayer", () => {
  it("moves the channel to the position", () => {
    expect(moveLayer([0, 1, 2, 3], 1, 2)).toStrictEqual([0, 2, 1, 3]);
    expect(moveLayer([0, 1, 2, 3], 2, 0)).toStrictEqual([2, 0, 1, 3]);
    expect(moveLayer([0, 1, 2, 3], 0, 3)).toStrictEqual([1, 2, 3, 0]);
  });

  it("clamps the position between the bottom and the top", () => {
    expect(moveLayer([0, 1, 2, 3], 3, 4)).toStrictEqual([0, 1, 2, 3]);
    expect(moveLayer([0, 1, 2, 3], 0, -1)).toStrictEqual([0, 1, 2, 3]);
  });

  it("throws when the channel is not in the order", () => {
    expect(() => moveLayer([0, 1, 2, 3], 4, 0)).toThrow(RangeError);
  });
});
