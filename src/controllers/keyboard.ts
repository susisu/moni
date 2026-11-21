import { CHANNEL_COUNT, type ChannelControls } from "../core/channel.ts";
import type { ClockControls } from "../core/clock.ts";
import { fadeValue } from "./fade.ts";
import { estimateBpm, tap, type Taps } from "./tap-tempo.ts";

/** How much a nudge speeds up or slows down the clock. */
const NUDGE_RATIO = 0.05;

/** How much the up and down keys change the opacity. */
const OPACITY_STEP = 0.05;

/** The parameters of a channel that the left and right keys select from. */
const PARAMETERS = ["opacity", "blendMode", "layer"] as const;

/** How long it takes to fade the opacity to 1 or 0 by a toggle, from whatever opacity. */
const FADE_DURATION_MS = 1000;

/** The state of the opacity toggle of a channel. */
type OpacityToggle = {
  readonly index: number;
  /** Whether the toggle is on, in which case the opacity fades to 1 rather than 0. */
  on: boolean;
  /** The opacity and the time at which the current fade started, or undefined when not fading. */
  fade: { readonly from: number; readonly startTime: DOMHighResTimeStamp } | undefined;
};

export type KeyboardController = {
  /** Advances the fades of the opacities to `time`. Call this on every frame. */
  readonly update: (time: DOMHighResTimeStamp) => void;
};

/**
 * Listens to the keyboard and operates the clock and the channels.
 *
 * - Space: tap tempo
 * - Left Shift (hold): nudge slower
 * - Right Shift (hold): nudge faster
 * - Tab: skip
 * - 1-4: select a channel
 * - Option + 1-4: restart a channel
 * - Q / W / E / R: fade the opacity of channel 1-4 to 1 or 0, alternately
 * - Left / Right: select a parameter of the selected channel
 * - Up / Down: change the selected parameter
 *   - Opacity: raise / lower by a step. With Option, set to 1 / 0. Either stops the fade
 *   - Blend mode: switch to the previous / next mode
 *   - Layer: move up / down by one. With Option, move to the top / bottom
 */
export function startKeyboardController(
  clock: ClockControls,
  channels: ChannelControls,
): KeyboardController {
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

  const toggles: readonly OpacityToggle[] = Array.from({ length: CHANNEL_COUNT }, (_, index) => ({
    index,
    on: channels.getOpacity(index) > 0,
    fade: undefined,
  }));
  const getToggle = (index: number): OpacityToggle => {
    const toggle = toggles[index];
    if (toggle === undefined) {
      throw new RangeError(`No opacity toggle for channel ${index}`);
    }
    return toggle;
  };
  const toggleOpacity = (index: number, time: DOMHighResTimeStamp): void => {
    const toggle = getToggle(index);
    toggle.on = !toggle.on;
    toggle.fade = { from: channels.getOpacity(index), startTime: time };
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
      case "opacity": {
        const toggle = getToggle(selectedChannel);
        toggle.fade = undefined;
        if (!toEnd) {
          channels.setOpacity(
            selectedChannel,
            channels.getOpacity(selectedChannel)
              + (direction === "up" ? OPACITY_STEP : -OPACITY_STEP),
          );
        } else {
          toggle.on = direction === "up";
          channels.setOpacity(selectedChannel, toggle.on ? 1 : 0);
        }
        break;
      }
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
      case "KeyQ":
        if (!event.repeat) {
          toggleOpacity(0, event.timeStamp);
        }
        break;
      case "KeyW":
        if (!event.repeat) {
          toggleOpacity(1, event.timeStamp);
        }
        break;
      case "KeyE":
        if (!event.repeat) {
          toggleOpacity(2, event.timeStamp);
        }
        break;
      case "KeyR":
        if (!event.repeat) {
          toggleOpacity(3, event.timeStamp);
        }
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

  return {
    update: (time) => {
      for (const toggle of toggles) {
        if (toggle.fade === undefined) {
          continue;
        }
        const elapsedMs = time - toggle.fade.startTime;
        channels.setOpacity(
          toggle.index,
          fadeValue(toggle.fade.from, toggle.on ? 1 : 0, elapsedMs, FADE_DURATION_MS),
        );
        if (elapsedMs >= FADE_DURATION_MS) {
          toggle.fade = undefined;
        }
      }
    },
  };
}
