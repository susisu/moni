/** Creates an element of `tag` with `className` and `children`. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: ReadonlyArray<Node | string>
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.append(...children);
  return element;
}

/** An element that shows a value. It is rewritten only when the value changes. */
export type View<T> = {
  readonly element: HTMLElement;
  readonly set: (value: T) => void;
};

const UNSET: unique symbol = Symbol("UNSET");

/** Creates a view that shows a value as the text returned by `format`. */
export function createText<T>(className: string, format: (value: T) => string): View<T> {
  const element = h("span", className);
  let shown: T | typeof UNSET = UNSET;
  return {
    element,
    set: (value) => {
      if (value !== shown) {
        shown = value;
        element.textContent = format(value);
      }
    },
  };
}

/** Creates a view that shows a value in [0, 1] as a bar filled by that ratio. */
export function createBar(): View<number> {
  const fill = h("span", "ui-bar-fill");
  const element = h("span", "ui-bar", fill);
  let shown: number | undefined = undefined;
  return {
    element,
    set: (value) => {
      if (value !== shown) {
        shown = value;
        fill.style.width = `${value * 100}%`;
      }
    },
  };
}

/**
 * Creates a view that shows the current beat in a loop as a pie divided into one slice for each
 * beat, filled up to the slice of the current beat. `time` is the time in beats from the start of
 * the loop.
 */
export function createBeatPie(): {
  readonly element: HTMLElement;
  readonly set: (time: number, loopBeats: number) => void;
} {
  const element = h("span", "ui-beat-pie");
  let shownFilled: number | undefined = undefined;
  let shownLoopBeats: number | undefined = undefined;
  return {
    element,
    set: (time, loopBeats) => {
      const filled = Math.floor(time) + 1;
      if (filled !== shownFilled) {
        shownFilled = filled;
        element.style.setProperty("--filled", String(filled));
      }
      if (loopBeats !== shownLoopBeats) {
        shownLoopBeats = loopBeats;
        element.style.setProperty("--count", String(loopBeats));
      }
    },
  };
}
