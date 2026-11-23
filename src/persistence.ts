import type { BlendMode, Channel, Layers } from "./core/channel.ts";
import type { Clock } from "./core/clock.ts";
import type { EasingCurve, SegmentBeats } from "./core/easing.ts";
import type { Output } from "./core/output.ts";
import type { UiChannel } from "./core/ui.ts";
import type { PostEffect } from "./post-effect.ts";

const STORAGE_KEY = "moni.state";

const SAVE_INTERVAL_MS = 1000;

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
    /** The ids of the post effects in the slots. `null` for an empty slot. */
    readonly postEffects: ReadonlyArray<string | null>;
  }>;
  readonly layers: readonly number[];
  readonly output: {
    /** The ids of the post effects in the slots. `null` for an empty slot. */
    readonly postEffects: ReadonlyArray<string | null>;
  };
  readonly ui: {
    readonly opacity: number;
    readonly blendMode: BlendMode;
  };
};

/** The state to be saved. */
export type PersistentState = {
  readonly clock: Readonly<Clock>;
  readonly channels: readonly Channel[];
  readonly layers: Readonly<Layers>;
  readonly output: Readonly<Output>;
  readonly ui: Readonly<UiChannel>;
};

function postEffectIds(postEffects: ReadonlyArray<PostEffect | undefined>): Array<string | null> {
  return postEffects.map((postEffect) => postEffect?.id ?? null);
}

export function toSavedState(state: PersistentState): SavedState {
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
      postEffects: postEffectIds(channel.postEffects),
    })),
    layers: [...layers.order],
    output: { postEffects: postEffectIds(output.postEffects) },
    ui: { opacity: ui.opacity, blendMode: ui.blendMode },
  };
}

/** Writes the state to the local storage every second, when it has changed since the last write. */
export function startAutoSave(state: PersistentState): void {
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
