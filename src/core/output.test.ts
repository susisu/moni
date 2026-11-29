import { describe, expect, it } from "vitest";

import type { PostEffect } from "../post-effect.ts";
import { createOutput, createOutputControls, outputTime } from "./output.ts";

describe("outputTime", () => {
  it("returns the beats within the first 8 beats", () => {
    expect(outputTime(5.5)).toBe(5.5);
  });

  it("wraps around at every 8 beats", () => {
    expect(outputTime(16)).toBe(0);
    expect(outputTime(21.5)).toBe(5.5);
  });
});

describe("createOutputControls", () => {
  const createPostEffect = (): PostEffect => ({
    id: "postEffect",
    name: "postEffect",
    create: async () => await Promise.reject(new Error("Not implemented")),
  });
  const first = createPostEffect();
  const second = createPostEffect();
  const postEffects = [first, second];

  it("switches the post effect in the slot", () => {
    const output = createOutput();
    const controls = createOutputControls(output, postEffects);
    controls.stepPostEffect(1, 2);
    expect(output.postEffectSlots).toStrictEqual([
      { postEffect: undefined },
      { postEffect: second },
      { postEffect: undefined },
    ]);
  });

  it("empties the slot", () => {
    const output = createOutput();
    const controls = createOutputControls(output, postEffects);
    controls.stepPostEffect(1, 1);
    controls.emptyPostEffectSlot(1);
    expect(output.postEffectSlots).toStrictEqual([
      { postEffect: undefined },
      { postEffect: undefined },
      { postEffect: undefined },
    ]);
  });

  it("throws when there is no such slot", () => {
    const controls = createOutputControls(createOutput(), postEffects);
    expect(() => controls.stepPostEffect(3, 1)).toThrow(RangeError);
    expect(() => controls.emptyPostEffectSlot(-1)).toThrow(RangeError);
  });
});
