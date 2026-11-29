import type { PostEffectSlot } from "../../core/channel.ts";
import type { PostEffect } from "../../post-effect.ts";
import { createClassToggle, createText, h } from "./views.ts";

/** A box in the row of the UI. */
export type Box = {
  readonly element: HTMLElement;
  /** Updates the box to the current state. */
  readonly update: () => void;
};

/** Creates a row of a box, which shows `value` labeled with `label`. */
export function row(label: string, ...value: ReadonlyArray<Node | string>): HTMLElement {
  return h("div", "ui-row", h("span", "ui-label", label), h("span", "ui-value", ...value));
}

export type PostEffectSlotRow = {
  readonly element: HTMLElement;
  readonly set: (slot: Readonly<PostEffectSlot> | undefined) => void;
};

export function createPostEffectSlotRow(label: string): PostEffectSlotRow {
  const name = createText("", (postEffect: PostEffect | undefined) => postEffect?.name ?? "-");
  const indicator = h("span", "ui-slot-indicator");
  const lit = createClassToggle(indicator, "ui-slot-indicator-lit");
  return {
    element: h(
      "div",
      "ui-row",
      h("span", "ui-label", label, indicator),
      h("span", "ui-value", name.element),
    ),
    set: (slot) => {
      name.set(slot?.postEffect);
      lit.set(slot?.enabled ?? false);
    },
  };
}

/** Creates the element of a box with a header and a body of columns of rows. */
export function boxElement(
  className: string,
  header: ReadonlyArray<Node | string>,
  columns: ReadonlyArray<readonly HTMLElement[]>,
): HTMLElement {
  return h(
    "div",
    `ui-box ${className}`,
    h("div", "ui-row ui-header", ...header),
    h("div", "ui-body", ...columns.map((rows) => h("div", "ui-column", ...rows))),
  );
}
