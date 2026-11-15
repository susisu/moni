import { describe, expect, it } from "vitest";

import { advanceBeats } from "./clock.ts";

describe("advanceBeats", () => {
  it("advances one beat in 500 ms at 120 BPM", () => {
    expect(advanceBeats(0, 120, 500)).toBe(1);
  });

  it("advances in proportion to the BPM", () => {
    expect(advanceBeats(0, 90, 1000)).toBe(1.5);
  });

  it("adds to the current beats", () => {
    expect(advanceBeats(10, 128, 60_000)).toBe(138);
  });

  it("does not change the beats when no time has elapsed", () => {
    expect(advanceBeats(10, 120, 0)).toBe(10);
  });
});
