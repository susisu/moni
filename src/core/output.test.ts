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
      { postEffect: undefined, enabled: false },
      { postEffect: second, enabled: false },
      { postEffect: undefined, enabled: false },
      { postEffect: undefined, enabled: false },
      { postEffect: undefined, enabled: false },
    ]);
  });

  it("empties the slot", () => {
    const output = createOutput();
    const controls = createOutputControls(output, postEffects);
    controls.stepPostEffect(1, 1);
    controls.emptyPostEffectSlot(1);
    expect(output.postEffectSlots).toStrictEqual([
      { postEffect: undefined, enabled: false },
      { postEffect: undefined, enabled: false },
      { postEffect: undefined, enabled: false },
      { postEffect: undefined, enabled: false },
      { postEffect: undefined, enabled: false },
    ]);
  });

  it("enables and disables the slot", () => {
    const output = createOutput();
    const controls = createOutputControls(output, postEffects);
    controls.togglePostEffectSlot(1);
    expect(output.postEffectSlots.map((slot) => slot.enabled)).toStrictEqual([
      false,
      true,
      false,
      false,
      false,
    ]);
    controls.togglePostEffectSlot(1);
    expect(output.postEffectSlots.map((slot) => slot.enabled)).toStrictEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it("keeps the slot enabled when the post effect is switched or emptied", () => {
    const output = createOutput();
    const controls = createOutputControls(output, postEffects);
    controls.togglePostEffectSlot(1);
    controls.stepPostEffect(1, 1);
    expect(output.postEffectSlots[1]).toStrictEqual({ postEffect: first, enabled: true });
    controls.emptyPostEffectSlot(1);
    expect(output.postEffectSlots[1]).toStrictEqual({ postEffect: undefined, enabled: true });
  });

  it("throws when there is no such slot", () => {
    const controls = createOutputControls(createOutput(), postEffects);
    expect(() => controls.stepPostEffect(5, 1)).toThrow(RangeError);
    expect(() => controls.emptyPostEffectSlot(-1)).toThrow(RangeError);
    expect(() => controls.togglePostEffectSlot(5)).toThrow(RangeError);
  });
});
