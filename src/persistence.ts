import * as v from "valibot";

import {
  BLEND_MODES,
  CHANNEL_COUNT,
  CHANNEL_POST_EFFECT_SLOT_COUNT,
  createChannel,
  createLayers,
  type BlendMode,
  type PostEffectSlot,
} from "./core/channel.ts";
import { createClock, MAX_BPM, MIN_BPM } from "./core/clock.ts";
import {
  EASING_CURVES,
  SEGMENT_BEATS,
  type EasingCurve,
  type SegmentBeats,
} from "./core/easing.ts";
import { createOutput, OUTPUT_POST_EFFECT_SLOT_COUNT } from "./core/output.ts";
import type { CoreState } from "./core/state.ts";
import { createUiChannel } from "./core/ui.ts";
import type { PostEffect } from "./post-effect.ts";
import type { VideoProgram } from "./video-program.ts";

const STORAGE_KEY = "moni.state";

const SAVE_INTERVAL_MS = 1000;

type SavedPostEffectSlot = {
  /** The id of the post effect. `null` if the slot is empty. */
  readonly postEffect: string | null;
  readonly enabled: boolean;
};

/** The state written to the storage as JSON. */
export type SavedState = {
  readonly version: 1;
  readonly bpm: number;
  readonly channels: ReadonlyArray<{
    /** The id of the program. */
    readonly program: string;
    readonly opacity: number;
    readonly blendMode: BlendMode;
    readonly easing: {
      readonly curve: EasingCurve;
      readonly strength: number;
      readonly segmentBeats: SegmentBeats;
    };
    readonly macro: number;
    readonly postEffectSlots: readonly SavedPostEffectSlot[];
  }>;
  readonly layers: readonly number[];
  readonly output: {
    readonly postEffectSlots: readonly SavedPostEffectSlot[];
  };
  readonly ui: {
    readonly opacity: number;
    readonly blendMode: BlendMode;
  };
};

/** Accepts the id of an item in `items`, and outputs the item. */
function libraryItemSchema<T extends { readonly id: string }>(
  items: readonly T[],
): v.GenericSchema<string, T> {
  return v.pipe(
    v.string(),
    v.rawTransform(({ dataset, addIssue, NEVER }) => {
      const item = items.find((candidate) => candidate.id === dataset.value);
      if (item === undefined) {
        addIssue({ message: `Unknown id: ${dataset.value}` });
        return NEVER;
      }
      return item;
    }),
  );
}

function postEffectSlotsSchema(
  postEffects: readonly PostEffect[],
  count: number,
): v.GenericSchema<SavedPostEffectSlot[], PostEffectSlot[]> {
  return v.pipe(
    v.array(
      v.object({
        postEffect: v.nullable(libraryItemSchema(postEffects)),
        enabled: v.boolean(),
      }),
    ),
    v.length(count),
    v.transform((slots) =>
      slots.map(({ postEffect, enabled }) => ({ postEffect: postEffect ?? undefined, enabled })),
    ),
  );
}

const unitIntervalSchema = v.pipe(v.number(), v.minValue(0), v.maxValue(1));

/** Returns whether `order` has each of the indices of the channels exactly once. */
function isLayerOrder(order: readonly number[]): boolean {
  return order.length === CHANNEL_COUNT && order.every((_, index) => order.includes(index));
}

/**
 * Accepts a saved state, and outputs the state restored from it, in which the values that are not
 * saved are the initial ones.
 */
function savedStateSchema(
  programs: readonly VideoProgram[],
  postEffects: readonly PostEffect[],
): v.GenericSchema<SavedState, CoreState> {
  return v.pipe(
    v.object({
      version: v.literal(1),
      bpm: v.pipe(v.number(), v.minValue(MIN_BPM), v.maxValue(MAX_BPM)),
      channels: v.pipe(
        v.array(
          v.object({
            program: libraryItemSchema(programs),
            opacity: unitIntervalSchema,
            blendMode: v.picklist(BLEND_MODES),
            easing: v.object({
              curve: v.picklist(EASING_CURVES),
              strength: unitIntervalSchema,
              segmentBeats: v.picklist(SEGMENT_BEATS),
            }),
            macro: unitIntervalSchema,
            postEffectSlots: postEffectSlotsSchema(postEffects, CHANNEL_POST_EFFECT_SLOT_COUNT),
          }),
        ),
        v.length(CHANNEL_COUNT),
      ),
      layers: v.pipe(
        v.array(v.number()),
        v.check((order) => isLayerOrder(order), "Not an order of the indices of the channels"),
      ),
      output: v.object({
        postEffectSlots: postEffectSlotsSchema(postEffects, OUTPUT_POST_EFFECT_SLOT_COUNT),
      }),
      ui: v.object({
        opacity: unitIntervalSchema,
        blendMode: v.picklist(BLEND_MODES),
      }),
    }),
    v.transform((saved) => ({
      clock: { ...createClock(), bpm: saved.bpm },
      channels: saved.channels.map((channel) => ({
        ...createChannel(channel.program, channel.opacity),
        blendMode: channel.blendMode,
        easing: channel.easing,
        macro: channel.macro,
        postEffectSlots: channel.postEffectSlots,
      })),
      layers: { ...createLayers(CHANNEL_COUNT), order: saved.layers },
      output: { ...createOutput(), postEffectSlots: saved.output.postEffectSlots },
      ui: { ...createUiChannel(), opacity: saved.ui.opacity, blendMode: saved.ui.blendMode },
    })),
  );
}

function toSavedPostEffectSlots(slots: readonly PostEffectSlot[]): SavedPostEffectSlot[] {
  return slots.map(({ postEffect, enabled }) => ({ postEffect: postEffect?.id ?? null, enabled }));
}

export function toSavedState(state: CoreState): SavedState {
  const { clock, channels, layers, output, ui } = state;
  return {
    version: 1,
    bpm: clock.bpm,
    channels: channels.map((channel) => ({
      program: channel.program.id,
      opacity: channel.opacity,
      blendMode: channel.blendMode,
      easing: {
        curve: channel.easing.curve,
        strength: channel.easing.strength,
        segmentBeats: channel.easing.segmentBeats,
      },
      macro: channel.macro,
      postEffectSlots: toSavedPostEffectSlots(channel.postEffectSlots),
    })),
    layers: [...layers.order],
    output: { postEffectSlots: toSavedPostEffectSlots(output.postEffectSlots) },
    ui: { opacity: ui.opacity, blendMode: ui.blendMode },
  };
}

/**
 * Returns the state restored from `data`, in which the values that are not saved are the initial
 * ones. Throws a `ValiError` if `data` is not a valid saved state.
 */
export function restoreState(
  data: unknown,
  programs: readonly VideoProgram[],
  postEffects: readonly PostEffect[],
): CoreState {
  return v.parse(savedStateSchema(programs, postEffects), data);
}

/**
 * Returns the state restored from the local storage, or `undefined` if nothing is saved or the
 * saved state cannot be restored.
 */
export function loadState(
  programs: readonly VideoProgram[],
  postEffects: readonly PostEffect[],
): CoreState | undefined {
  try {
    const json = localStorage.getItem(STORAGE_KEY);
    if (json === null) {
      return undefined;
    }
    const data: unknown = JSON.parse(json);
    return restoreState(data, programs, postEffects);
  } catch (error) {
    // oxlint-disable-next-line no-console
    console.error("Failed to restore the saved state", error);
    return undefined;
  }
}

/** Writes the state to the clipboard as JSON in the same format as the local storage. */
export function copyStateToClipboard(state: CoreState): void {
  const json = JSON.stringify(toSavedState(state), undefined, 2);
  navigator.clipboard.writeText(json).then(
    () => {
      // oxlint-disable-next-line no-console
      console.info("Copied the state to the clipboard");
    },
    (error: unknown) => {
      // oxlint-disable-next-line no-console
      console.error("Failed to copy the state to the clipboard", error);
    },
  );
}

/** Writes the state to the local storage every second, when it has changed since the last write. */
export function startAutoSave(state: CoreState): void {
  let lastJson: string | undefined = undefined;
  setInterval(() => {
    const json = JSON.stringify(toSavedState(state));
    if (json === lastJson) {
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, json);
      lastJson = json;
    } catch (error) {
      // oxlint-disable-next-line no-console
      console.error("Failed to save the state", error);
    }
  }, SAVE_INTERVAL_MS);
}
