import { describe, expect, it } from "vitest";

import { advanceBeats, createClock, createClockControls, skipBeats } from "./clock.ts";

describe("advanceBeats", () => {
  it("advances one beat in 500 ms at 120 BPM", () => {
    expect(advanceBeats(0, 120, 1, 500)).toBe(1);
  });

  it("advances in proportion to the BPM", () => {
    expect(advanceBeats(0, 90, 1, 1000)).toBe(1.5);
  });

  it("advances in proportion to the rate", () => {
    expect(advanceBeats(0, 120, 1.5, 1000)).toBe(3);
  });

  it("adds to the current beats", () => {
    expect(advanceBeats(10, 128, 1, 60_000)).toBe(138);
  });

  it("does not change the beats when no time has elapsed", () => {
    expect(advanceBeats(10, 120, 1, 0)).toBe(10);
  });
});

describe("skipBeats", () => {
  it("returns the next multiple of the unit", () => {
    expect(skipBeats(0.5, 8)).toBe(8);
    expect(skipBeats(13.5, 8)).toBe(16);
    expect(skipBeats(13.5, 32)).toBe(32);
    expect(skipBeats(40, 32)).toBe(64);
  });

  it("returns the multiple of the unit after the beats when the beats is a multiple of it", () => {
    expect(skipBeats(0, 8)).toBe(8);
    expect(skipBeats(16, 8)).toBe(24);
    expect(skipBeats(32, 32)).toBe(64);
  });
});

describe("createClockControls", () => {
  it("sets the BPM", () => {
    const clock = createClock();
    const controls = createClockControls(clock);
    controls.setBpm(128.5);
    expect(clock.bpm).toBe(128.5);
    expect(controls.getBpm()).toBe(128.5);
  });

  it("clamps the BPM to [1, 573]", () => {
    const clock = createClock();
    const controls = createClockControls(clock);
    controls.setBpm(600);
    expect(clock.bpm).toBe(573);
    controls.setBpm(0);
    expect(clock.bpm).toBe(1);
  });
});
