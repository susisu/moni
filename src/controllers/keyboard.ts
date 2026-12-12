import { CHANNEL_COUNT, type ChannelControls } from "../core/channel.ts";
import { MAX_BPM, MIN_BPM, type ClockControls } from "../core/clock.ts";
import type { OutputControls } from "../core/output.ts";
import type { UiChannelControls } from "../core/ui.ts";
import { fadeValue } from "./fade.ts";
import { estimateBpm, tap, type Taps } from "./tap-tempo.ts";

/** How much a nudge speeds up or slows down the clock. */
const NUDGE_RATIO = 0.05;

/** How much the period and comma keys change the BPM. */
const FINE_BPM_STEP = 0.01;
/** How much the period and comma keys change the BPM with Option. */
const COARSE_BPM_STEP = 1;

/** How much the left and right keys change the opacities, the easing strength, and the macro. */
const TOGGLED_VALUE_STEP = 0.05;

/** The parameters of a channel that the up and down keys select from. */
const PARAMETERS = [
  "program",
  "opacity",
  "blendMode",
  "easing",
  "easingStrength",
  "macro",
  "postEffect1",
  "postEffect2",
  "postEffect3",
  "layer",
] as const;

/** The parameters of the output that the up and down keys select from. */
const OUTPUT_PARAMETERS = [
  "postEffect1",
  "postEffect2",
  "postEffect3",
  "postEffect4",
  "postEffect5",
] as const;

/** The parameters of the UI channel that the up and down keys select from. */
const UI_PARAMETERS = ["opacity", "blendMode"] as const;

export type ChannelParameter = (typeof PARAMETERS)[number];

export type OutputParameter = (typeof OUTPUT_PARAMETERS)[number];

export type UiParameter = (typeof UI_PARAMETERS)[number];

type Selection = {
  /** What the left, right, up, and down keys operate on. They do nothing with `"none"`. */
  target: "channel" | "output" | "ui" | "none";
  /** The index of the selected channel, which is kept while the target is not a channel. */
  channel: number;
  /** The selected parameter of the channels, which is common to all the channels. */
  parameter: ChannelParameter;
  outputParameter: OutputParameter;
  uiParameter: UiParameter;
};

/** What is selected with the keyboard. */
export type KeyboardSelection = Readonly<Selection>;

/** Returns the item `step` positions after `item` in `items`, wrapping around. */
function stepAround<T>(items: readonly T[], item: T, step: number): T {
  const count = items.length;
  const index = (((items.indexOf(item) + step) % count) + count) % count;
  const stepped = items[index];
  if (stepped === undefined) {
    throw new Error(`No item at index ${index}`);
  }
  return stepped;
}

/** How long it takes to fade a value to 1 or 0 by a toggle, from whatever value. */
const FADE_DURATION_MS = 1000;

/** A toggle that fades a value in [0, 1] to 1 or 0, alternately. */
type Toggle = {
  /** Starts a fade to the other end, or with `instant`, sets the value to it. */
  readonly switch: (time: DOMHighResTimeStamp, instant: boolean) => void;
  /** Lowers or raises the value by a step, or with `toEnd`, sets it to 0 or 1. Stops the fade. */
  readonly change: (direction: "left" | "right", toEnd: boolean) => void;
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
        set(get() + (direction === "left" ? -TOGGLED_VALUE_STEP : TOGGLED_VALUE_STEP));
      } else {
        on = direction === "right";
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
  /** What is selected now. It is updated in place. */
  readonly selection: KeyboardSelection;
  /** Advances the fades of the toggles to `time`. Call this on every frame. */
  readonly update: (time: DOMHighResTimeStamp) => void;
};

/**
 * Listens to the keyboard and operates the clock, the channels, the output, and the UI channel.
 * Ignores the keys pressed with Control.
 *
 * - Space: tap tempo
 * - Left Shift (hold): nudge slower
 * - Right Shift (hold): nudge faster
 * - Tab: skip to the next multiple of 8 beats. With Option, to the next multiple of 32
 * - Period / Comma: raise / lower the BPM by 0.01. With Option, by 1
 * - Slash: halve the BPM. With Option, double it. Does nothing if the result is out of range
 * - 1-5: select a channel
 * - Option + 1-5: restart a channel
 * - 9: select the output
 * - 0: select the UI channel
 * - Esc: deselect
 * - Q / W / E / R / T: fade the opacity of channel 1-5 to 1 or 0, alternately. With Option, set
 *   it instantly
 * - A / S / D / F / G: same as Q / W / E / R / T for the easing strength
 * - Z / X / C / V / B: same as Q / W / E / R / T for the macro
 * - P: same as Q / W / E / R / T for the opacity of the UI channel
 * - Up / Down: select the previous / next parameter of the selected channel, the output, or the
 *   UI channel, wrapping around. With Option, select the first parameter
 * - Left / Right: change the selected parameter
 *   - Program: switch to the previous / next program
 *   - Opacity: lower / raise by a step. With Option, set to 0 / 1. Either stops the fade
 *   - Blend mode: switch to the previous / next mode
 *   - Easing: switch to the previous / next curve. With Option, switch to the shorter / longer
 *     segments
 *   - Easing strength: same as the opacity
 *   - Macro: same as the opacity
 *   - Post effect 1-3: switch the post effect in the slot to the previous / next one, through the
 *     empty slot. With Option, empty the slot
 *   - Layer: move down / up by one. With Option, move to the bottom / top
 *   - Post effect 1-5 of the output: same as those of a channel
 *   - Opacity and blend mode of the UI channel: same as those of a channel
 * - Enter: toggle the selected parameter
 *   - Opacity: same as Q / W / E / R / T for the selected channel
 *   - Easing strength: same as A / S / D / F / G for the selected channel
 *   - Macro: same as Z / X / C / V / B for the selected channel
 *   - Post effect 1-3: enable / disable the slot
 *   - Post effect 1-5 of the output: same as those of a channel
 *   - Opacity of the UI channel: same as P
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

  const changeBpmBy = (delta: number): void => {
    clock.setBpm(clock.getBpm() + delta);
  };

  const scaleBpm = (ratio: number): void => {
    const bpm = clock.getBpm() * ratio;
    if (bpm >= MIN_BPM && bpm <= MAX_BPM) {
      clock.setBpm(bpm);
    }
  };

  const selection: Selection = {
    target: "none",
    channel: 0,
    parameter: PARAMETERS[0],
    outputParameter: OUTPUT_PARAMETERS[0],
    uiParameter: UI_PARAMETERS[0],
  };
  const handleChannelKey = (index: number, event: KeyboardEvent): void => {
    if (!event.altKey) {
      selection.target = "channel";
      selection.channel = index;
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
  const macroToggles: readonly Toggle[] = Array.from({ length: CHANNEL_COUNT }, (_, index) =>
    createToggle(
      () => channels.getMacro(index),
      (macro) => channels.setMacro(index, macro),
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

  const selectParameterBy = (step: number): void => {
    switch (selection.target) {
      case "channel":
        selection.parameter = stepAround(PARAMETERS, selection.parameter, step);
        break;
      case "output":
        selection.outputParameter = stepAround(OUTPUT_PARAMETERS, selection.outputParameter, step);
        break;
      case "ui":
        selection.uiParameter = stepAround(UI_PARAMETERS, selection.uiParameter, step);
        break;
      case "none":
        break;
      default:
        throw new Error(`Unknown target: ${String(selection.target satisfies never)}`);
    }
  };

  const selectFirstParameter = (): void => {
    switch (selection.target) {
      case "channel":
        selection.parameter = PARAMETERS[0];
        break;
      case "output":
        selection.outputParameter = OUTPUT_PARAMETERS[0];
        break;
      case "ui":
        selection.uiParameter = UI_PARAMETERS[0];
        break;
      case "none":
        break;
      default:
        throw new Error(`Unknown target: ${String(selection.target satisfies never)}`);
    }
  };

  const changePostEffect = (
    slot: number,
    direction: "left" | "right",
    withOption: boolean,
  ): void => {
    if (!withOption) {
      channels.stepPostEffect(selection.channel, slot, direction === "left" ? -1 : 1);
    } else {
      channels.emptyPostEffectSlot(selection.channel, slot);
    }
  };

  const changeOutputPostEffect = (
    slot: number,
    direction: "left" | "right",
    withOption: boolean,
  ): void => {
    if (!withOption) {
      output.stepPostEffect(slot, direction === "left" ? -1 : 1);
    } else {
      output.emptyPostEffectSlot(slot);
    }
  };

  const changeOutputParameter = (direction: "left" | "right", withOption: boolean): void => {
    switch (selection.outputParameter) {
      case "postEffect1":
        changeOutputPostEffect(0, direction, withOption);
        break;
      case "postEffect2":
        changeOutputPostEffect(1, direction, withOption);
        break;
      case "postEffect3":
        changeOutputPostEffect(2, direction, withOption);
        break;
      case "postEffect4":
        changeOutputPostEffect(3, direction, withOption);
        break;
      case "postEffect5":
        changeOutputPostEffect(4, direction, withOption);
        break;
      default:
        break;
    }
  };

  const changeUiParameter = (direction: "left" | "right", withOption: boolean): void => {
    switch (selection.uiParameter) {
      case "opacity":
        uiOpacityToggle.change(direction, withOption);
        break;
      case "blendMode":
        if (!withOption) {
          ui.stepBlendMode(direction === "left" ? -1 : 1);
        }
        break;
      default:
        break;
    }
  };

  const changeChannelParameter = (direction: "left" | "right", withOption: boolean): void => {
    switch (selection.parameter) {
      case "program":
        if (!withOption) {
          channels.stepProgram(selection.channel, direction === "left" ? -1 : 1);
        }
        break;
      case "opacity":
        getToggle(opacityToggles, selection.channel).change(direction, withOption);
        break;
      case "blendMode":
        if (!withOption) {
          channels.stepBlendMode(selection.channel, direction === "left" ? -1 : 1);
        }
        break;
      case "easing":
        if (!withOption) {
          channels.stepEasingCurve(selection.channel, direction === "left" ? -1 : 1);
        } else {
          channels.stepSegmentBeats(selection.channel, direction === "left" ? -1 : 1);
        }
        break;
      case "easingStrength":
        getToggle(strengthToggles, selection.channel).change(direction, withOption);
        break;
      case "macro":
        getToggle(macroToggles, selection.channel).change(direction, withOption);
        break;
      case "postEffect1":
        changePostEffect(0, direction, withOption);
        break;
      case "postEffect2":
        changePostEffect(1, direction, withOption);
        break;
      case "postEffect3":
        changePostEffect(2, direction, withOption);
        break;
      case "layer":
        if (!withOption) {
          channels.moveLayerBy(selection.channel, direction === "left" ? -1 : 1);
        } else if (direction === "right") {
          channels.moveLayerToTop(selection.channel);
        } else {
          channels.moveLayerToBottom(selection.channel);
        }
        break;
      default:
        break;
    }
  };

  const changeParameter = (direction: "left" | "right", withOption: boolean): void => {
    switch (selection.target) {
      case "channel":
        changeChannelParameter(direction, withOption);
        break;
      case "output":
        changeOutputParameter(direction, withOption);
        break;
      case "ui":
        changeUiParameter(direction, withOption);
        break;
      case "none":
        break;
      default:
        throw new Error(`Unknown target: ${String(selection.target satisfies never)}`);
    }
  };

  const toggleOutputParameter = (): void => {
    switch (selection.outputParameter) {
      case "postEffect1":
        output.togglePostEffectSlot(0);
        break;
      case "postEffect2":
        output.togglePostEffectSlot(1);
        break;
      case "postEffect3":
        output.togglePostEffectSlot(2);
        break;
      case "postEffect4":
        output.togglePostEffectSlot(3);
        break;
      case "postEffect5":
        output.togglePostEffectSlot(4);
        break;
      default:
        break;
    }
  };

  const toggleUiParameter = (time: DOMHighResTimeStamp, instant: boolean): void => {
    switch (selection.uiParameter) {
      case "opacity":
        uiOpacityToggle.switch(time, instant);
        break;
      case "blendMode":
        break;
      default:
        break;
    }
  };

  const toggleChannelParameter = (time: DOMHighResTimeStamp, instant: boolean): void => {
    switch (selection.parameter) {
      case "opacity":
        getToggle(opacityToggles, selection.channel).switch(time, instant);
        break;
      case "easingStrength":
        getToggle(strengthToggles, selection.channel).switch(time, instant);
        break;
      case "macro":
        getToggle(macroToggles, selection.channel).switch(time, instant);
        break;
      case "postEffect1":
        channels.togglePostEffectSlot(selection.channel, 0);
        break;
      case "postEffect2":
        channels.togglePostEffectSlot(selection.channel, 1);
        break;
      case "postEffect3":
        channels.togglePostEffectSlot(selection.channel, 2);
        break;
      case "program":
      case "blendMode":
      case "easing":
      case "layer":
        break;
      default:
        break;
    }
  };

  const toggleParameter = (time: DOMHighResTimeStamp, instant: boolean): void => {
    switch (selection.target) {
      case "channel":
        toggleChannelParameter(time, instant);
        break;
      case "output":
        toggleOutputParameter();
        break;
      case "ui":
        toggleUiParameter(time, instant);
        break;
      case "none":
        break;
      default:
        throw new Error(`Unknown target: ${String(selection.target satisfies never)}`);
    }
  };

  globalThis.addEventListener("keydown", (event) => {
    if (event.ctrlKey) {
      return;
    }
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
          clock.skip(event.altKey ? 32 : 8);
        }
        break;
      case "Period":
        changeBpmBy(event.altKey ? COARSE_BPM_STEP : FINE_BPM_STEP);
        break;
      case "Comma":
        changeBpmBy(event.altKey ? -COARSE_BPM_STEP : -FINE_BPM_STEP);
        break;
      case "Slash":
        if (!event.repeat) {
          scaleBpm(event.altKey ? 2 : 0.5);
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
      case "Digit5":
        handleChannelKey(4, event);
        break;
      case "Digit9":
        selection.target = "output";
        break;
      case "Digit0":
        selection.target = "ui";
        break;
      case "Escape":
        selection.target = "none";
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
      case "KeyT":
        handleToggleKey(opacityToggles, 4, event);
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
      case "KeyG":
        handleToggleKey(strengthToggles, 4, event);
        break;
      case "KeyZ":
        handleToggleKey(macroToggles, 0, event);
        break;
      case "KeyX":
        handleToggleKey(macroToggles, 1, event);
        break;
      case "KeyC":
        handleToggleKey(macroToggles, 2, event);
        break;
      case "KeyV":
        handleToggleKey(macroToggles, 3, event);
        break;
      case "KeyB":
        handleToggleKey(macroToggles, 4, event);
        break;
      case "KeyP":
        if (!event.repeat) {
          uiOpacityToggle.switch(event.timeStamp, event.altKey);
        }
        break;
      case "ArrowUp":
        if (!event.altKey) {
          selectParameterBy(-1);
        } else {
          selectFirstParameter();
        }
        break;
      case "ArrowDown":
        if (!event.altKey) {
          selectParameterBy(1);
        } else {
          selectFirstParameter();
        }
        break;
      case "ArrowLeft":
        changeParameter("left", event.altKey);
        break;
      case "ArrowRight":
        changeParameter("right", event.altKey);
        break;
      case "Enter":
        if (!event.repeat) {
          toggleParameter(event.timeStamp, event.altKey);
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

  return {
    selection,
    update: (time) => {
      for (const toggle of opacityToggles) {
        toggle.update(time);
      }
      for (const toggle of strengthToggles) {
        toggle.update(time);
      }
      for (const toggle of macroToggles) {
        toggle.update(time);
      }
      uiOpacityToggle.update(time);
    },
  };
}
