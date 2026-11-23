import "./ui-renderer.css";
import { appendDrawable, supportsHtmlInCanvas } from "./drawable.ts";

export type UiRenderer = {
  /** The element whose contents are drawn as the UI, of the same size as the screen. */
  readonly container: HTMLElement;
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

  let ready = false;
  if (supportsHtmlInCanvas(device)) {
    // oxlint-disable-next-line typescript/no-floating-promises -- `appendDrawable` never rejects.
    appendDrawable(screen, container).then(() => {
      ready = true;
    });
  } else {
    // oxlint-disable-next-line no-console
    console.error("HTML in Canvas is not supported, so the UI is not drawn");
  }

  const source: GPUDrawElementImageSource = { source: container };
  const destination: GPUDrawElementImageDestination = {
    texture: target,
    size: [target.width, target.height],
    premultipliedAlpha: true,
  };

  return {
    container,
    encode: () => {
      if (ready) {
        device.queue.drawElementImageToTexture(source, destination);
      }
    },
  };
}
