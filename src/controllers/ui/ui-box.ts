import type { BlendMode } from "../../core/channel.ts";
import type { UiChannel } from "../../core/ui.ts";
import { boxElement, type Box, row } from "./box.ts";
import { createBar, createText } from "./views.ts";

/** Creates a box that shows the parameters of the UI channel. */
export function createUiBox(ui: Readonly<UiChannel>): Box {
  const opacity = createBar();
  const blendMode = createText("", (mode: BlendMode) => mode);
  return {
    element: boxElement(
      "ui-ui-box",
      ["UI"],
      [[row("opa", opacity.element), row("blend", blendMode.element)]],
    ),
    update: () => {
      opacity.set(ui.opacity);
      blendMode.set(ui.blendMode);
    },
  };
}
