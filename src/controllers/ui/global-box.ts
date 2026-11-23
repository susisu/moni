import type { Clock } from "../../core/clock.ts";
import type { FpsMeter } from "../../fps-meter.ts";
import { boxElement, type Box, row } from "./box.ts";
import { createText } from "./views.ts";

/**
 * Creates a box that shows the tempo, whether the clock is nudged slower or faster, and the frame
 * rate.
 */
export function createGlobalBox(clock: Readonly<Clock>, fpsMeter: FpsMeter): Box {
  const bpm = createText("", (value: number) => value.toFixed(2));
  const nudge = createText("", (rate: number) => {
    if (rate > 1) {
      return "▲";
    }
    if (rate < 1) {
      return "▼";
    }
    return "";
  });
  const fps = createText("", (value: number | undefined) => value?.toFixed(2) ?? "-");
  return {
    element: boxElement(
      "ui-global-box",
      ["GLOBAL"],
      [[row("bpm", bpm.element, " ", nudge.element), row("fps", fps.element)]],
    ),
    update: () => {
      bpm.set(clock.bpm);
      nudge.set(clock.rate);
      fps.set(fpsMeter.fps);
    },
  };
}
