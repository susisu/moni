import { describe, expect, it } from "vitest";

import type { VideoProgram } from "../video-program.ts";
import { loopTime, moveLayer, startOnRestart, stepBlendMode, stepProgram } from "./channel.ts";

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

describe("stepProgram", () => {
  const createProgram = (): VideoProgram => ({
    loopBeats: 8,
    create: async () => await Promise.reject(new Error("Not implemented")),
  });
  const first = createProgram();
  const second = createProgram();
  const third = createProgram();
  const programs = [first, second, third];

  it("returns the next or previous program", () => {
    expect(stepProgram(programs, second, 1)).toBe(third);
    expect(stepProgram(programs, second, -1)).toBe(first);
  });

  it("wraps around at the ends", () => {
    expect(stepProgram(programs, third, 1)).toBe(first);
    expect(stepProgram(programs, first, -1)).toBe(third);
  });

  it("throws when the program is not in the programs", () => {
    expect(() => stepProgram(programs, createProgram(), 1)).toThrow(RangeError);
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
