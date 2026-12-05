import type { Output } from "../../core/output.ts";
import type { KeyboardSelection, OutputParameter } from "../keyboard.ts";
import { boxElement, type Box, createPostEffectSlotRow } from "./box.ts";
import { createClassToggle, createHighlight } from "./views.ts";

/** Creates a box that shows the post effects of the output. */
export function createOutputBox(output: Readonly<Output>, selection: KeyboardSelection): Box {
  const postEffect1 = createPostEffectSlotRow("fx1");
  const postEffect2 = createPostEffectSlotRow("fx2");
  const postEffect3 = createPostEffectSlotRow("fx3");
  const postEffect4 = createPostEffectSlotRow("fx4");
  const postEffect5 = createPostEffectSlotRow("fx5");

  const rows: { readonly [P in OutputParameter]: HTMLElement } = {
    postEffect1: postEffect1.element,
    postEffect2: postEffect2.element,
    postEffect3: postEffect3.element,
    postEffect4: postEffect4.element,
    postEffect5: postEffect5.element,
  };
  const element = boxElement(
    "ui-output-box",
    ["OUTPUT"],
    [[rows.postEffect1, rows.postEffect2, rows.postEffect3, rows.postEffect4, rows.postEffect5]],
  );
  const boxSelected = createClassToggle(element, "ui-box-selected");
  const highlight = createHighlight(rows);

  return {
    element,
    update: () => {
      postEffect1.set(output.postEffectSlots[0]);
      postEffect2.set(output.postEffectSlots[1]);
      postEffect3.set(output.postEffectSlots[2]);
      postEffect4.set(output.postEffectSlots[3]);
      postEffect5.set(output.postEffectSlots[4]);

      const selected = selection.target === "output";
      boxSelected.set(selected);
      highlight.set(selected ? selection.outputParameter : undefined);
    },
  };
}
