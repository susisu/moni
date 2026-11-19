import type { ClockControls } from "../core/clock.ts";

/** How much a nudge speeds up or slows down the clock. */
const NUDGE_RATIO = 0.05;

/**
 * Listens to the keyboard and operates the clock.
 *
 * - Left Shift (hold): nudge slower
 * - Right Shift (hold): nudge faster
 * - Tab: skip
 */
export function startKeyboardController(clock: ClockControls): void {
  let nudgingSlower = false;
  let nudgingFaster = false;
  const updateRate = (): void => {
    const direction = (nudgingFaster ? 1 : 0) - (nudgingSlower ? 1 : 0);
    clock.setRate(1 + direction * NUDGE_RATIO);
  };

  globalThis.addEventListener("keydown", (event) => {
    switch (event.code) {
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
