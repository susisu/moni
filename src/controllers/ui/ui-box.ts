import type { BlendMode } from "../../core/channel.ts";
import type { UiChannel } from "../../core/ui.ts";
import type { KeyboardSelection, UiParameter } from "../keyboard.ts";
import { boxElement, type Box, row } from "./box.ts";
import { createBar, createClassToggle, createHighlight, createText } from "./views.ts";

/** Creates a box that shows the parameters of the UI channel. */
export function createUiBox(ui: Readonly<UiChannel>, selection: KeyboardSelection): Box {
  const opacity = createBar();
  const blendMode = createText("", (mode: BlendMode) => mode);

  const rows: { readonly [P in UiParameter]: HTMLElement } = {
    opacity: row("opa", opacity.element),
    blendMode: row("blend", blendMode.element),
  };
  const element = boxElement("ui-ui-box", ["UI"], [[rows.opacity, rows.blendMode]]);
  const boxSelected = createClassToggle(element, "ui-box-selected");
  const highlight = createHighlight(rows);

  return {
    element,
    update: () => {
      opacity.set(ui.opacity);
      blendMode.set(ui.blendMode);

      const selected = selection.target === "ui";
      boxSelected.set(selected);
      highlight.set(selected ? selection.uiParameter : undefined);
    },
  };
}
