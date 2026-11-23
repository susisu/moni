import { describe, expect, it } from "vitest";

import { createFpsMeter } from "./fps-meter.ts";

/** Ticks `meter` every `intervalMs` from `from` to `to`, inclusive. */
function tickEvery(
  meter: { readonly tick: (time: number) => void },
  from: number,
  to: number,
  intervalMs: number,
): void {
  for (let time = from; time <= to; time += intervalMs) {
    meter.tick(time);
  }
}

describe("createFpsMeter", () => {
  it("has no frame rate until a second has passed", () => {
    const meter = createFpsMeter();
    tickEvery(meter, 0, 990, 10);
    expect(meter.fps).toBeUndefined();
  });

  it("measures the frame rate after a second", () => {
    const meter = createFpsMeter();
    tickEvery(meter, 0, 1000, 10);
    expect(meter.fps).toBe(100);
  });

  it("keeps the frame rate until the next second has passed", () => {
    const meter = createFpsMeter();
    tickEvery(meter, 0, 1000, 10);
    tickEvery(meter, 1020, 1980, 20);
    expect(meter.fps).toBe(100);
    meter.tick(2000);
    expect(meter.fps).toBe(50);
  });

  it("measures the frame rate over the actual elapsed time", () => {
    const meter = createFpsMeter();
    meter.tick(0);
    meter.tick(500);
    meter.tick(1250);
    expect(meter.fps).toBe(1.6);
  });
});
