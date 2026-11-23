import "./ui-content.css";
import type { Clock } from "../core/clock.ts";

export type UiContent = {
  /** Updates the contents to the current state. Call this on every frame. */
  readonly update: () => void;
};

/** Writes the contents of the UI into `container`. */
export function createUiContent(container: HTMLElement, clock: Readonly<Clock>): UiContent {
  const bpm = document.createElement("div");
  bpm.className = "ui-content-bpm";
  container.append(bpm);

  let shownBpm: number | undefined = undefined;
  return {
    update: () => {
      if (clock.bpm !== shownBpm) {
        shownBpm = clock.bpm;
        bpm.textContent = `BPM ${clock.bpm.toFixed(1)}`;
      }
    },
  };
}
