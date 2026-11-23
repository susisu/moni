import type { PostEffect } from "../post-effect.ts";
import { checkPostEffectSlot, POST_EFFECT_SLOT_COUNT, stepPostEffect } from "./channel.ts";

/** The final output, into which the channels are composited. */
export type Output = {
  /** The post effects applied in order, one for each slot. `undefined` for an empty slot. */
  postEffects: Array<PostEffect | undefined>;
};

export function createOutput(): Output {
  return {
    postEffects: Array.from({ length: POST_EFFECT_SLOT_COUNT }, () => undefined),
  };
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
};

export function createOutputControls(
  output: Output,
  postEffects: readonly PostEffect[],
): OutputControls {
  return {
    stepPostEffect: (slot, step) => {
      checkPostEffectSlot(slot);
      // oxlint-disable-next-line no-param-reassign
      output.postEffects[slot] = stepPostEffect(postEffects, output.postEffects[slot], step);
    },
    emptyPostEffectSlot: (slot) => {
      checkPostEffectSlot(slot);
      // oxlint-disable-next-line no-param-reassign
      output.postEffects[slot] = undefined;
    },
  };
}
