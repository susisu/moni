import { describe, expect, it } from "vitest";

import { loopTime, startOnRestart } from "./channel.ts";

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
