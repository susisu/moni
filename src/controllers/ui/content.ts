import "./content.css";
import type { Channel, Layers } from "../../core/channel.ts";
import type { Clock } from "../../core/clock.ts";
import type { Output } from "../../core/output.ts";
import type { UiChannel } from "../../core/ui.ts";
import type { FpsMeter } from "../../fps-meter.ts";
import type { KeyboardSelection } from "../keyboard.ts";
import type { Box } from "./box.ts";
import { createChannelBox } from "./channel-box.ts";
import { createOutputBox } from "./output-box.ts";
import { createSystemBox } from "./system-box.ts";
import { createUiBox } from "./ui-box.ts";
import { h } from "./views.ts";

/** The state that the UI shows. */
export type UiContentState = {
  readonly clock: Readonly<Clock>;
  readonly channels: ReadonlyArray<Readonly<Channel>>;
  readonly layers: Readonly<Layers>;
  readonly output: Readonly<Output>;
  readonly ui: Readonly<UiChannel>;
  readonly selection: KeyboardSelection;
  readonly fpsMeter: FpsMeter;
};

export type UiContent = {
  /** The boxes of the channels, in the order of the channels. */
  readonly channelBoxes: readonly HTMLElement[];
  /** Updates the contents to the current state. Call this on every frame. */
  readonly update: () => void;
};

/**
 * Writes the contents of the UI into `container`: a row of boxes at the bottom, for the tempo and
 * the frame rate, the channels, the output, and the UI channel, from left to right.
 */
export function createUiContent(container: HTMLElement, state: UiContentState): UiContent {
  const { clock, channels, layers, output, ui, selection, fpsMeter } = state;
  const channelBoxes = channels.map((channel, index) =>
    createChannelBox(index, channel, clock, layers, selection),
  );
  const boxes: readonly Box[] = [
    createSystemBox(clock, fpsMeter),
    ...channelBoxes,
    createOutputBox(output, selection),
    createUiBox(ui, selection),
  ];
  container.append(h("div", "ui-content", ...boxes.map((box) => box.element)));
  return {
    channelBoxes: channelBoxes.map((box) => box.element),
    update: () => {
      for (const box of boxes) {
        box.update();
      }
    },
  };
}
