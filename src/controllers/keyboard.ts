import { CHANNEL_COUNT, type ChannelControls } from "../core/channel.ts";
import type { ClockControls } from "../core/clock.ts";
import type { OutputControls } from "../core/output.ts";
import type { UiChannelControls } from "../core/ui.ts";
import { fadeValue } from "./fade.ts";
import { estimateBpm, tap, type Taps } from "./tap-tempo.ts";

/** How much a nudge speeds up or slows down the clock. */
const NUDGE_RATIO = 0.05;

/** How much the up and down keys change the opacities and the easing strength. */
const TOGGLED_VALUE_STEP = 0.05;

/** The parameters of a channel that the left and right keys select from. */
const PARAMETERS = [
  "program",
  "opacity",
  "blendMode",
  "layer",
  "easing",
  "easingStrength",
  "postEffect1",
  "postEffect2",
  "postEffect3",
] as const;

/** The parameters of the output that the left and right keys select from. */
const OUTPUT_PARAMETERS = ["postEffect1", "postEffect2", "postEffect3"] as const;

/** The parameters of the UI channel that the left and right keys select from. */
const UI_PARAMETERS = ["opacity", "blendMode"] as const;

/** How long it takes to fade a value to 1 or 0 by a toggle, from whatever value. */
const FADE_DURATION_MS = 1000;

/** A toggle that fades a value in [0, 1] to 1 or 0, alternately. */
type Toggle = {
  /** Starts a fade to the other end, or with `instant`, sets the value to it. */
  readonly switch: (time: DOMHighResTimeStamp, instant: boolean) => void;
  /** Raises or lowers the value by a step, or with `toEnd`, sets it to 1 or 0. Stops the fade. */
  readonly change: (direction: "up" | "down", toEnd: boolean) => void;
  /** Advances the fade to `time`. */
  readonly update: (time: DOMHighResTimeStamp) => void;
};

function createToggle(get: () => number, set: (value: number) => void): Toggle {
  let on = get() > 0;
  let fade: { readonly from: number; readonly startTime: DOMHighResTimeStamp } | undefined =
    undefined;
  return {
    switch: (time, instant) => {
      on = !on;
      if (!instant) {
        fade = { from: get(), startTime: time };
      } else {
        fade = undefined;
        set(on ? 1 : 0);
      }
    },
    change: (direction, toEnd) => {
      fade = undefined;
      if (!toEnd) {
        set(get() + (direction === "up" ? TOGGLED_VALUE_STEP : -TOGGLED_VALUE_STEP));
      } else {
        on = direction === "up";
        set(on ? 1 : 0);
      }
    },
    update: (time) => {
      if (fade === undefined) {
        return;
      }
      const elapsedMs = time - fade.startTime;
      set(fadeValue(fade.from, on ? 1 : 0, elapsedMs, FADE_DURATION_MS));
      if (elapsedMs >= FADE_DURATION_MS) {
        fade = undefined;
      }
    },
  };
}

export type KeyboardController = {
  /** Advances the fades of the toggles to `time`. Call this on every frame. */
  readonly update: (time: DOMHighResTimeStamp) => void;
};

/**
 * Listens to the keyboard and operates the clock, the channels, the output, and the UI channel.
 *
 * - Space: tap tempo
 * - Left Shift (hold): nudge slower
 * - Right Shift (hold): nudge faster
 * - Tab: skip
 * - 1-4: select a channel
 * - Option + 1-4: restart a channel
 * - 0: select the UI channel
 * - Option + 0: select the output
 * - Q / W / E / R: fade the opacity of channel 1-4 to 1 or 0, alternately. With Option, set it
 *   instantly
 * - A / S / D / F: same as Q / W / E / R for the easing strength
 * - P: same as Q / W / E / R for the opacity of the UI channel
 * - Left / Right: select a parameter of the selected channel, the output, or the UI channel
 * - Up / Down: change the selected parameter
 *   - Program: switch to the previous / next program
 *   - Opacity: raise / lower by a step. With Option, set to 1 / 0. Either stops the fade
 *   - Blend mode: switch to the previous / next mode
 *   - Layer: move up / down by one. With Option, move to the top / bottom
 *   - Easing: switch to the previous / next curve. With Option, switch to the shorter / longer
 *     segments
 *   - Easing strength: same as the opacity
 *   - Post effect 1-3: switch the post effect in the slot to the previous / next one, through the
 *     empty slot. With Option, empty the slot
 *   - Post effect 1-3 of the output: same as those of a channel
 *   - Opacity and blend mode of the UI channel: same as those of a channel
 */
export function startKeyboardController(
  clock: ClockControls,
  channels: ChannelControls,
  output: OutputControls,
  ui: UiChannelControls,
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

  let selectedTarget: "channel" | "output" | "ui" = "channel";
  let selectedChannel = 0;
  const handleChannelKey = (index: number, event: KeyboardEvent): void => {
    if (!event.altKey) {
      selectedTarget = "channel";
      selectedChannel = index;
    } else if (!event.repeat) {
      channels.restart(index);
    }
  };

  const opacityToggles: readonly Toggle[] = Array.from({ length: CHANNEL_COUNT }, (_, index) =>
    createToggle(
      () => channels.getOpacity(index),
      (opacity) => channels.setOpacity(index, opacity),
    ),
  );
  const strengthToggles: readonly Toggle[] = Array.from({ length: CHANNEL_COUNT }, (_, index) =>
    createToggle(
      () => channels.getEasingStrength(index),
      (strength) => channels.setEasingStrength(index, strength),
    ),
  );
  const uiOpacityToggle = createToggle(ui.getOpacity, ui.setOpacity);
  const getToggle = (toggles: readonly Toggle[], index: number): Toggle => {
    const toggle = toggles[index];
    if (toggle === undefined) {
      throw new RangeError(`No toggle for channel ${index}`);
    }
    return toggle;
  };
  const handleToggleKey = (
    toggles: readonly Toggle[],
    index: number,
    event: KeyboardEvent,
  ): void => {
    if (!event.repeat) {
      getToggle(toggles, index).switch(event.timeStamp, event.altKey);
    }
  };

  let selectedParameter = 0;
  let selectedOutputParameter = 0;
  let selectedUiParameter = 0;
  const selectParameterBy = (step: number): void => {
    const select = (current: number, count: number): number =>
      Math.min(Math.max(current + step, 0), count - 1);
    switch (selectedTarget) {
      case "channel":
        selectedParameter = select(selectedParameter, PARAMETERS.length);
        break;
      case "output":
        selectedOutputParameter = select(selectedOutputParameter, OUTPUT_PARAMETERS.length);
        break;
      case "ui":
        selectedUiParameter = select(selectedUiParameter, UI_PARAMETERS.length);
        break;
      default:
        throw new Error(`Unknown target: ${String(selectedTarget satisfies never)}`);
    }
  };

  const changePostEffect = (slot: number, direction: "up" | "down", empty: boolean): void => {
    if (!empty) {
      channels.stepPostEffect(selectedChannel, slot, direction === "up" ? -1 : 1);
    } else {
      channels.emptyPostEffectSlot(selectedChannel, slot);
    }
  };

  const changeOutputPostEffect = (slot: number, direction: "up" | "down", empty: boolean): void => {
    if (!empty) {
      output.stepPostEffect(slot, direction === "up" ? -1 : 1);
    } else {
      output.emptyPostEffectSlot(slot);
    }
  };

  const changeOutputParameter = (direction: "up" | "down", toEnd: boolean): void => {
    const parameter = OUTPUT_PARAMETERS[selectedOutputParameter];
    if (parameter === undefined) {
      return;
    }
    switch (parameter) {
      case "postEffect1":
        changeOutputPostEffect(0, direction, toEnd);
        break;
      case "postEffect2":
        changeOutputPostEffect(1, direction, toEnd);
        break;
      case "postEffect3":
        changeOutputPostEffect(2, direction, toEnd);
        break;
      default:
        break;
    }
  };

  const changeUiParameter = (direction: "up" | "down", toEnd: boolean): void => {
    const parameter = UI_PARAMETERS[selectedUiParameter];
    if (parameter === undefined) {
      return;
    }
    switch (parameter) {
      case "opacity":
        uiOpacityToggle.change(direction, toEnd);
        break;
      case "blendMode":
        if (!toEnd) {
          ui.stepBlendMode(direction === "up" ? -1 : 1);
        }
        break;
      default:
        break;
    }
  };

  const changeChannelParameter = (direction: "up" | "down", toEnd: boolean): void => {
    const parameter = PARAMETERS[selectedParameter];
    if (parameter === undefined) {
      return;
    }
    switch (parameter) {
      case "program":
        if (!toEnd) {
          channels.stepProgram(selectedChannel, direction === "up" ? -1 : 1);
        }
        break;
      case "opacity":
        getToggle(opacityToggles, selectedChannel).change(direction, toEnd);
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
      case "easing":
        if (!toEnd) {
          channels.stepEasingCurve(selectedChannel, direction === "up" ? -1 : 1);
        } else {
          channels.stepSegmentBeats(selectedChannel, direction === "up" ? -1 : 1);
        }
        break;
      case "easingStrength":
        getToggle(strengthToggles, selectedChannel).change(direction, toEnd);
        break;
      case "postEffect1":
        changePostEffect(0, direction, toEnd);
        break;
      case "postEffect2":
        changePostEffect(1, direction, toEnd);
        break;
      case "postEffect3":
        changePostEffect(2, direction, toEnd);
        break;
      default:
        break;
    }
  };

  const changeParameter = (direction: "up" | "down", toEnd: boolean): void => {
    switch (selectedTarget) {
      case "channel":
        changeChannelParameter(direction, toEnd);
        break;
      case "output":
        changeOutputParameter(direction, toEnd);
        break;
      case "ui":
        changeUiParameter(direction, toEnd);
        break;
      default:
        throw new Error(`Unknown target: ${String(selectedTarget satisfies never)}`);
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
      case "Digit0":
        selectedTarget = event.altKey ? "output" : "ui";
        break;
      case "KeyQ":
        handleToggleKey(opacityToggles, 0, event);
        break;
      case "KeyW":
        handleToggleKey(opacityToggles, 1, event);
        break;
      case "KeyE":
        handleToggleKey(opacityToggles, 2, event);
        break;
      case "KeyR":
        handleToggleKey(opacityToggles, 3, event);
        break;
      case "KeyA":
        handleToggleKey(strengthToggles, 0, event);
        break;
      case "KeyS":
        handleToggleKey(strengthToggles, 1, event);
        break;
      case "KeyD":
        handleToggleKey(strengthToggles, 2, event);
        break;
      case "KeyF":
        handleToggleKey(strengthToggles, 3, event);
        break;
      case "KeyP":
        if (!event.repeat) {
          uiOpacityToggle.switch(event.timeStamp, event.altKey);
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
      for (const toggle of opacityToggles) {
        toggle.update(time);
      }
      for (const toggle of strengthToggles) {
        toggle.update(time);
      }
      uiOpacityToggle.update(time);
    },
  };
}
