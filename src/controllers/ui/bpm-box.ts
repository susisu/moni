import type { Clock } from "../../core/clock.ts";
import { boxElement, type Box } from "./box.ts";
import { createText } from "./views.ts";

/** Creates a box that shows the tempo, and whether the clock is nudged slower or faster. */
export function createBpmBox(clock: Readonly<Clock>): Box {
  const bpm = createText("", (value: number) => `BPM ${value.toFixed(2)}`);
  const nudge = createText("", (rate: number) => {
    if (rate > 1) {
      return "▲";
    }
    if (rate < 1) {
      return "▼";
    }
    return "";
  });
  return {
    element: boxElement("ui-bpm-box", [bpm.element, nudge.element], []),
    update: () => {
      bpm.set(clock.bpm);
      nudge.set(clock.rate);
    },
  };
}
