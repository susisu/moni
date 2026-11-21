import { describe, expect, it } from "vitest";

import { fadeValue } from "./fade.ts";

describe("fadeValue", () => {
  it("changes linearly from the start to the end", () => {
    expect(fadeValue(0.2, 1, 0, 1000)).toBe(0.2);
    expect(fadeValue(0.2, 1, 500, 1000)).toBeCloseTo(0.6);
    expect(fadeValue(0.2, 1, 1000, 1000)).toBe(1);
  });

  it("fades down as well as up", () => {
    expect(fadeValue(1, 0, 250, 1000)).toBeCloseTo(0.75);
  });

  it("stays at the start before the fade starts", () => {
    expect(fadeValue(0.2, 1, -10, 1000)).toBe(0.2);
  });

  it("stays at the end after the fade ends", () => {
    expect(fadeValue(0.2, 1, 1500, 1000)).toBe(1);
  });
});
