import { type BlendMode, stepBlendMode } from "./channel.ts";

/** The UI channel, which is always composited on top of the output. */
export type UiChannel = {
  /** Opacity in [0, 1] at which the channel is composited. */
  opacity: number;
  blendMode: BlendMode;
};

export function createUiChannel(): UiChannel {
  return { opacity: 1, blendMode: "normal" };
}

/** Operations on the UI channel, through which controllers change it. */
export type UiChannelControls = {
  readonly getOpacity: () => number;
  /** Sets the opacity, clamped to [0, 1]. */
  readonly setOpacity: (opacity: number) => void;
  /** Switches the blend mode to the one `step` positions after, wrapping around. */
  readonly stepBlendMode: (step: number) => void;
};

export function createUiChannelControls(ui: UiChannel): UiChannelControls {
  return {
    getOpacity: () => ui.opacity,
    setOpacity: (opacity) => {
      // oxlint-disable-next-line no-param-reassign
      ui.opacity = Math.min(Math.max(opacity, 0), 1);
    },
    stepBlendMode: (step) => {
      // oxlint-disable-next-line no-param-reassign
      ui.blendMode = stepBlendMode(ui.blendMode, step);
    },
  };
}
