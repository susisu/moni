import type { ChannelControls } from "../core/channel.ts";
import type { ClockControls } from "../core/clock.ts";
import { estimateBpm, tap, type Taps } from "./tap-tempo.ts";

/** How much a nudge speeds up or slows down the clock. */
const NUDGE_RATIO = 0.05;

/**
 * Listens to the keyboard and operates the clock and the channels.
 *
 * - Space: tap tempo
 * - Left Shift (hold): nudge slower
 * - Right Shift (hold): nudge faster
 * - Tab: skip
 * - Option + 1-4: restart a channel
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

  const handleChannelKey = (index: number, event: KeyboardEvent): void => {
    if (event.altKey && !event.repeat) {
      channels.restart(index);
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
