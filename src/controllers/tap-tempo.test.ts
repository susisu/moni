import { describe, expect, it } from "vitest";

import { estimateBpm, tap, type Taps } from "./tap-tempo.ts";

function tapAll(first: number, ...rest: readonly number[]): Taps {
  return rest.reduce((taps, time) => tap(taps, time), tap(undefined, first));
}

describe("tap", () => {
  it("starts a sequence with the first tap", () => {
    expect(tap(undefined, 1000)).toStrictEqual({ firstTime: 1000, lastTime: 1000, count: 1 });
  });

  it("continues the sequence when the tap is within 1250 ms after the last tap", () => {
    expect(tapAll(1000, 1500, 2750)).toStrictEqual({ firstTime: 1000, lastTime: 2750, count: 3 });
  });

  it("starts a new sequence when the tap is more than 1250 ms after the last tap", () => {
    expect(tapAll(1000, 1500, 2751)).toStrictEqual({ firstTime: 2751, lastTime: 2751, count: 1 });
  });
});

describe("estimateBpm", () => {
  it("returns undefined when there are less than 4 taps", () => {
    const taps = tapAll(1000, 1500, 2000);
    expect(estimateBpm(taps)).toBeUndefined();
  });

  it("returns the BPM when there are 4 taps", () => {
    const taps = tapAll(1000, 1500, 2000, 2500);
    expect(estimateBpm(taps)).toBe(120);
  });

  it("returns the BPM from the average interval", () => {
    const taps = tapAll(1000, 1450, 2050, 2400, 3000);
    expect(estimateBpm(taps)).toBe(120);
  });

  it("ignores the taps before the sequence was restarted", () => {
    const taps = tapAll(0, 100, 200, 2000, 2500, 3000, 3500);
    expect(estimateBpm(taps)).toBe(120);
  });

  it("returns undefined when the taps have no duration", () => {
    expect(estimateBpm({ firstTime: 1000, lastTime: 1000, count: 4 })).toBeUndefined();
  });
});
