import type { PostEffect } from "../post-effect.ts";
import {
  createPostEffectSlots,
  getPostEffectSlot,
  type PostEffectSlot,
  stepPostEffect,
} from "./channel.ts";

export const OUTPUT_POST_EFFECT_SLOT_COUNT = 5;

/** The final output, into which the channels are composited. */
export type Output = {
  /** The slots of the post effects, which are applied in order. */
  postEffectSlots: readonly PostEffectSlot[];
};

export function createOutput(): Output {
  return { postEffectSlots: createPostEffectSlots(OUTPUT_POST_EFFECT_SLOT_COUNT) };
}

/**
 * Returns the time in beats at which the post effects of the output are applied, which is `beats`
 * modulo 8. It wraps around so that it does not lose precision as a 32-bit float in shaders.
 */
export function outputTime(beats: number): number {
  return ((beats % 8) + 8) % 8;
}

/** Operations on the output, through which controllers change it. */
export type OutputControls = {
  /**
   * Switches the post effect in the slot to the one `step` positions after in the post effects,
   * wrapping around through the empty slot.
   */
  readonly stepPostEffect: (slot: number, step: number) => void;
  readonly emptyPostEffectSlot: (slot: number) => void;
  readonly togglePostEffectSlot: (slot: number) => void;
};

export function createOutputControls(
  output: Output,
  postEffects: readonly PostEffect[],
): OutputControls {
  return {
    stepPostEffect: (slotIndex, step) => {
      const slot = getPostEffectSlot(output.postEffectSlots, slotIndex);
      slot.postEffect = stepPostEffect(postEffects, slot.postEffect, step);
    },
    emptyPostEffectSlot: (slotIndex) => {
      getPostEffectSlot(output.postEffectSlots, slotIndex).postEffect = undefined;
    },
    togglePostEffectSlot: (slotIndex) => {
      const slot = getPostEffectSlot(output.postEffectSlots, slotIndex);
      slot.enabled = !slot.enabled;
    },
  };
}
