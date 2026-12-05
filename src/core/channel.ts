import type { PostEffect } from "../post-effect.ts";
import type { VideoProgram } from "../video-program.ts";
import type { Clock } from "./clock.ts";
import { createEasing, stepEasingCurve, stepSegmentBeats, type Easing } from "./easing.ts";

export const CHANNEL_COUNT = 4;

export const CHANNEL_POST_EFFECT_SLOT_COUNT = 3;

export const BLEND_MODES = ["normal", "add", "multiply", "screen", "difference"] as const;

export type BlendMode = (typeof BLEND_MODES)[number];

export type PostEffectSlot = {
  /** `undefined` if the slot is empty. */
  postEffect: PostEffect | undefined;
  enabled: boolean;
};

export type Channel = {
  /** The beat at which the loop of the program starts. */
  start: number;
  program: VideoProgram;
  /** Opacity in [0, 1] at which the channel is composited. */
  opacity: number;
  blendMode: BlendMode;
  easing: Easing;
  /** A value in [0, 1] that the program uses in its own way. */
  macro: number;
  /** The slots of the post effects, which are applied in order. */
  postEffectSlots: readonly PostEffectSlot[];
};

export function createPostEffectSlots(count: number): readonly PostEffectSlot[] {
  return Array.from({ length: count }, () => ({
    postEffect: undefined,
    enabled: false,
  }));
}

export function createChannel(program: VideoProgram, opacity: number): Channel {
  return {
    start: 0,
    program,
    opacity,
    blendMode: "normal",
    easing: createEasing(),
    macro: 0,
    postEffectSlots: createPostEffectSlots(CHANNEL_POST_EFFECT_SLOT_COUNT),
  };
}

/** Returns the time in beats from the start of the current loop, which is in [0, loopBeats). */
export function loopTime(beats: number, start: number, loopBeats: number): number {
  return (((beats - start) % loopBeats) + loopBeats) % loopBeats;
}

/** Returns the start of a channel restarted at `beats`, the largest multiple of 8 not above it. */
export function startOnRestart(beats: number): number {
  return Math.floor(beats / 8) * 8;
}

/** Returns the program `step` positions after `program` in `programs`, wrapping around. */
export function stepProgram(
  programs: readonly VideoProgram[],
  program: VideoProgram,
  step: number,
): VideoProgram {
  const current = programs.indexOf(program);
  if (current < 0) {
    throw new RangeError("No such program in the programs");
  }
  const count = programs.length;
  const index = (((current + step) % count) + count) % count;
  const stepped = programs[index];
  if (stepped === undefined) {
    throw new Error(`No program at index ${index}`);
  }
  return stepped;
}

/**
 * Returns the post effect `step` positions after `postEffect` in `postEffects`, wrapping around.
 * `undefined` stands for an empty slot, and comes before the first post effect.
 */
export function stepPostEffect(
  postEffects: readonly PostEffect[],
  postEffect: PostEffect | undefined,
  step: number,
): PostEffect | undefined {
  let current = 0;
  if (postEffect !== undefined) {
    const found = postEffects.indexOf(postEffect);
    if (found < 0) {
      throw new RangeError("No such post effect in the post effects");
    }
    current = found + 1;
  }
  const count = postEffects.length + 1;
  const index = (((current + step) % count) + count) % count;
  if (index === 0) {
    return undefined;
  }
  const stepped = postEffects[index - 1];
  if (stepped === undefined) {
    throw new Error(`No post effect at index ${index - 1}`);
  }
  return stepped;
}

export function getPostEffectSlot(slots: readonly PostEffectSlot[], index: number): PostEffectSlot {
  const slot = slots[index];
  if (slot === undefined) {
    throw new RangeError(`No post effect slot at index ${index}`);
  }
  return slot;
}

/** Returns the blend mode `step` positions after `mode` in `BLEND_MODES`, wrapping around. */
export function stepBlendMode(mode: BlendMode, step: number): BlendMode {
  const count = BLEND_MODES.length;
  const index = (((BLEND_MODES.indexOf(mode) + step) % count) + count) % count;
  const stepped = BLEND_MODES[index];
  if (stepped === undefined) {
    throw new Error(`No blend mode at index ${index}`);
  }
  return stepped;
}

/** The order in which the channels are layered. */
export type Layers = {
  /** The indices of the channels from the bottom layer to the top. */
  order: readonly number[];
};

export function createLayers(count: number): Layers {
  return { order: Array.from({ length: count }, (_, i) => i) };
}

/**
 * Returns `order` with `channel` moved to the position `to`, which is clamped between the bottom
 * and the top.
 */
export function moveLayer(
  order: readonly number[],
  channel: number,
  to: number,
): readonly number[] {
  if (!order.includes(channel)) {
    throw new RangeError(`No channel ${channel} in the order`);
  }
  const others = order.filter((other) => other !== channel);
  const position = Math.min(Math.max(to, 0), others.length);
  return [...others.slice(0, position), channel, ...others.slice(position)];
}

/** Operations on the channels, through which controllers change them. */
export type ChannelControls = {
  readonly restart: (index: number) => void;
  /** Switches the program to the one `step` positions after in the programs, wrapping around. */
  readonly stepProgram: (index: number, step: number) => void;
  readonly getOpacity: (index: number) => number;
  /** Sets the opacity, clamped to [0, 1]. */
  readonly setOpacity: (index: number, opacity: number) => void;
  /** Switches the blend mode to the one `step` positions after, wrapping around. */
  readonly stepBlendMode: (index: number, step: number) => void;
  /** Moves the channel `step` layers toward the top, stopping at the top or the bottom. */
  readonly moveLayerBy: (index: number, step: number) => void;
  readonly moveLayerToTop: (index: number) => void;
  readonly moveLayerToBottom: (index: number) => void;
  /** Switches the easing curve to the one `step` positions after, wrapping around. */
  readonly stepEasingCurve: (index: number, step: number) => void;
  readonly getEasingStrength: (index: number) => number;
  /** Sets the easing strength, clamped to [0, 1]. */
  readonly setEasingStrength: (index: number, strength: number) => void;
  /**
   * Switches the length of the easing segments to the one `step` positions after, stopping at the
   * shortest or the longest.
   */
  readonly stepSegmentBeats: (index: number, step: number) => void;
  readonly getMacro: (index: number) => number;
  readonly setMacro: (index: number, macro: number) => void;
  /**
   * Switches the post effect in the slot to the one `step` positions after in the post effects,
   * wrapping around through the empty slot.
   */
  readonly stepPostEffect: (index: number, slot: number, step: number) => void;
  readonly emptyPostEffectSlot: (index: number, slot: number) => void;
  readonly togglePostEffectSlot: (index: number, slot: number) => void;
};

export function createChannelControls(
  channels: readonly Channel[],
  layers: Layers,
  clock: Clock,
  programs: readonly VideoProgram[],
  postEffects: readonly PostEffect[],
): ChannelControls {
  const getChannel = (index: number): Channel => {
    const channel = channels[index];
    if (channel === undefined) {
      throw new RangeError(`No channel at index ${index}`);
    }
    return channel;
  };
  return {
    restart: (index) => {
      getChannel(index).start = startOnRestart(clock.beats);
    },
    stepProgram: (index, step) => {
      const channel = getChannel(index);
      channel.program = stepProgram(programs, channel.program, step);
    },
    getOpacity: (index) => getChannel(index).opacity,
    setOpacity: (index, opacity) => {
      getChannel(index).opacity = Math.min(Math.max(opacity, 0), 1);
    },
    stepBlendMode: (index, step) => {
      const channel = getChannel(index);
      channel.blendMode = stepBlendMode(channel.blendMode, step);
    },
    moveLayerBy: (index, step) => {
      // oxlint-disable-next-line no-param-reassign
      layers.order = moveLayer(layers.order, index, layers.order.indexOf(index) + step);
    },
    moveLayerToTop: (index) => {
      // oxlint-disable-next-line no-param-reassign
      layers.order = moveLayer(layers.order, index, layers.order.length - 1);
    },
    moveLayerToBottom: (index) => {
      // oxlint-disable-next-line no-param-reassign
      layers.order = moveLayer(layers.order, index, 0);
    },
    stepEasingCurve: (index, step) => {
      const { easing } = getChannel(index);
      easing.curve = stepEasingCurve(easing.curve, step);
    },
    getEasingStrength: (index) => getChannel(index).easing.strength,
    setEasingStrength: (index, strength) => {
      getChannel(index).easing.strength = Math.min(Math.max(strength, 0), 1);
    },
    stepSegmentBeats: (index, step) => {
      const { easing } = getChannel(index);
      easing.segmentBeats = stepSegmentBeats(easing.segmentBeats, step);
    },
    getMacro: (index) => getChannel(index).macro,
    setMacro: (index, macro) => {
      getChannel(index).macro = Math.min(Math.max(macro, 0), 1);
    },
    stepPostEffect: (index, slotIndex, step) => {
      const slot = getPostEffectSlot(getChannel(index).postEffectSlots, slotIndex);
      slot.postEffect = stepPostEffect(postEffects, slot.postEffect, step);
    },
    emptyPostEffectSlot: (index, slotIndex) => {
      getPostEffectSlot(getChannel(index).postEffectSlots, slotIndex).postEffect = undefined;
    },
    togglePostEffectSlot: (index, slotIndex) => {
      const slot = getPostEffectSlot(getChannel(index).postEffectSlots, slotIndex);
      slot.enabled = !slot.enabled;
    },
  };
}
