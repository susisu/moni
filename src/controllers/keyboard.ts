import type { ChannelControls } from "../core/channel.ts";
import type { ClockControls } from "../core/clock.ts";
import { estimateBpm, tap, type Taps } from "./tap-tempo.ts";

/** How much a nudge speeds up or slows down the clock. */
const NUDGE_RATIO = 0.05;

/** How much the up and down keys change the opacity. */
const OPACITY_STEP = 0.05;

/** The parameters of a channel that the left and right keys select from. */
const PARAMETERS = ["opacity", "blendMode", "layer"] as const;

/**
 * Listens to the keyboard and operates the clock and the channels.
 *
 * - Space: tap tempo
 * - Left Shift (hold): nudge slower
 * - Right Shift (hold): nudge faster
 * - Tab: skip
 * - 1-4: select a channel
 * - Option + 1-4: restart a channel
 * - Left / Right: select a parameter of the selected channel
 * - Up / Down: change the selected parameter
 *   - Opacity: raise / lower by a step. With Option, set to 1 / 0
 *   - Blend mode: switch to the previous / next mode
 *   - Layer: move up / down by one. With Option, move to the top / bottom
 */
export function startKeyboardController(clock: ClockControls, channels: ChannelControls): void {
  let nudgingSlower = false;
  let nudgingFaster = false;
  const updateRate = (): void => {
    const direction = (nudgingFaster ? 1 : 0) - (nudgingSlower ? 1 : 0);
    clock.setRate(1 + direction * NUDGE_RATIO);
  };

  let taps: Taps | undefined = undefined;
  const handleTap = (time: number): void => {
    taps = tap(taps, time);
    const bpm = estimateBpm(taps);
    if (bpm !== undefined) {
      clock.setBpm(bpm);
    }
  };

  let selectedChannel = 0;
  const handleChannelKey = (index: number, event: KeyboardEvent): void => {
    if (!event.altKey) {
      selectedChannel = index;
    } else if (!event.repeat) {
      channels.restart(index);
    }
  };

  let selectedParameter = 0;
  const selectParameterBy = (step: number): void => {
    selectedParameter = Math.min(Math.max(selectedParameter + step, 0), PARAMETERS.length - 1);
  };

  const changeParameter = (direction: "up" | "down", toEnd: boolean): void => {
    const parameter = PARAMETERS[selectedParameter];
    if (parameter === undefined) {
      return;
    }
    switch (parameter) {
      case "opacity":
        if (!toEnd) {
          channels.setOpacity(
            selectedChannel,
            channels.getOpacity(selectedChannel)
              + (direction === "up" ? OPACITY_STEP : -OPACITY_STEP),
          );
        } else {
          channels.setOpacity(selectedChannel, direction === "up" ? 1 : 0);
        }
        break;
      case "blendMode":
        if (!toEnd) {
          channels.stepBlendMode(selectedChannel, direction === "up" ? -1 : 1);
        }
        break;
      case "layer":
        if (!toEnd) {
          channels.moveLayerBy(selectedChannel, direction === "up" ? 1 : -1);
        } else if (direction === "up") {
          channels.moveLayerToTop(selectedChannel);
        } else {
          channels.moveLayerToBottom(selectedChannel);
        }
        break;
      default:
        break;
    }
  };

  globalThis.addEventListener("keydown", (event) => {
    switch (event.code) {
      case "Space":
        // Prevents scrolling.
        event.preventDefault();
        if (!event.repeat) {
          handleTap(event.timeStamp);
        }
        break;
      case "ShiftLeft":
        nudgingSlower = true;
        updateRate();
        break;
      case "ShiftRight":
        nudgingFaster = true;
        updateRate();
        break;
      case "Tab":
        // Prevents moving the focus.
        event.preventDefault();
        if (!event.repeat) {
          clock.skip();
        }
        break;
      case "Digit1":
        handleChannelKey(0, event);
        break;
      case "Digit2":
        handleChannelKey(1, event);
        break;
      case "Digit3":
        handleChannelKey(2, event);
        break;
      case "Digit4":
        handleChannelKey(3, event);
        break;
      case "ArrowLeft":
        selectParameterBy(-1);
        break;
      case "ArrowRight":
        selectParameterBy(1);
        break;
      case "ArrowUp":
        changeParameter("up", event.altKey);
        break;
      case "ArrowDown":
        changeParameter("down", event.altKey);
        break;
      default:
        break;
    }
  });

  globalThis.addEventListener("keyup", (event) => {
    switch (event.code) {
      case "ShiftLeft":
        nudgingSlower = false;
        updateRate();
        break;
      case "ShiftRight":
        nudgingFaster = false;
        updateRate();
        break;
      default:
        break;
    }
  });

  // Keys released while the window is not focused do not fire keyup.
  globalThis.addEventListener("blur", () => {
    nudgingSlower = false;
    nudgingFaster = false;
    updateRate();
  });
}
