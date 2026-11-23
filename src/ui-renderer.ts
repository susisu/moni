import "./ui-renderer.css";
import { appendDrawable, supportsHtmlInCanvas } from "./drawable.ts";

export type UiRenderer = {
  /** The element whose contents are drawn as the UI, of the same size as the screen. */
  readonly container: HTMLElement;
  /**
   * Resolves when the container can be drawn. Never resolves if HTML in Canvas is not supported.
   */
  readonly ready: Promise<void>;
  /**
   * Returns the rectangle of `element` in the container, in pixels of the target. Call this after
   * `ready` resolves.
   */
  readonly measure: (element: Element) => DOMRectReadOnly;
  /** Draws the container to the target. Draws nothing until the container can be drawn. */
  readonly encode: () => void;
};

/**
 * Creates a renderer that draws a container element in `screen` to `target`, with premultiplied
 * alpha. It does not know what the contents of the container are.
 */
export function createUiRenderer(
  device: GPUDevice,
  screen: HTMLCanvasElement,
  target: GPUTexture,
): UiRenderer {
  const container = document.createElement("div");
  container.className = "ui";

  const ready = appendContainer(device, screen, container);
  let drawable = false;
  // oxlint-disable-next-line typescript/no-floating-promises -- `ready` never rejects.
  ready.then(() => {
    drawable = true;
  });

  const source: GPUDrawElementImageSource = { source: container };
  const destination: GPUDrawElementImageDestination = {
    texture: target,
    size: [target.width, target.height],
    premultipliedAlpha: true,
  };

  return {
    container,
    ready,
    measure: (element) => {
      const origin = container.getBoundingClientRect();
      const rect = element.getBoundingClientRect();
      const scaleX = target.width / origin.width;
      const scaleY = target.height / origin.height;
      return new DOMRectReadOnly(
        (rect.x - origin.x) * scaleX,
        (rect.y - origin.y) * scaleY,
        rect.width * scaleX,
        rect.height * scaleY,
      );
    },
    encode: () => {
      if (drawable) {
        device.queue.drawElementImageToTexture(source, destination);
      }
    },
  };
}

async function appendContainer(
  device: GPUDevice,
  screen: HTMLCanvasElement,
  container: HTMLElement,
): Promise<void> {
  if (supportsHtmlInCanvas(device)) {
    await appendDrawable(screen, container);
    return;
  }
  // oxlint-disable-next-line no-console
  console.error("HTML in Canvas is not supported, so the UI is not drawn");
  await new Promise<never>(() => {});
}
