import type { PostEffect } from "../../post-effect.ts";
import { createText, h, type View } from "./views.ts";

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

/** Creates a view that shows the name of the post effect in a slot, or `-` for an empty slot. */
export function createPostEffectText(): View<PostEffect | undefined> {
  return createText("", (postEffect: PostEffect | undefined) => postEffect?.name ?? "-");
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
