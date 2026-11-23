import type { Output } from "../../core/output.ts";
import { boxElement, type Box, createPostEffectText, row } from "./box.ts";

/** Creates a box that shows the post effects of the output. */
export function createOutputBox(output: Readonly<Output>): Box {
  const postEffects = output.postEffects.map(() => createPostEffectText());
  return {
    element: boxElement(
      "ui-output-box",
      ["Output"],
      [postEffects.map((postEffect, slot) => row(`fx${slot + 1}`, postEffect.element))],
    ),
    update: () => {
      for (let slot = 0; slot < postEffects.length; slot++) {
        postEffects[slot]?.set(output.postEffects[slot]);
      }
    },
  };
}
