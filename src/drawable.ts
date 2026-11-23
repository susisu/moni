/** Returns whether `device` can draw elements with HTML in Canvas. */
export function supportsHtmlInCanvas(device: GPUDevice): boolean {
  return "drawElementImageToTexture" in device.queue;
}

/**
 * Makes `element` drawable and appends it to `screen`. The returned promise resolves when the first
 * snapshot of the element is recorded, before which drawing it throws.
 */
export async function appendDrawable(screen: HTMLCanvasElement, element: Element): Promise<void> {
  element.setAttribute("drawable", "");
  await new Promise<void>((resolve) => {
    const onPaint = (event: CanvasPaintEvent): void => {
      if (event.changedElements.includes(element)) {
        screen.removeEventListener("paint", onPaint);
        resolve();
      }
    };
    screen.addEventListener("paint", onPaint);
    screen.append(element);
  });
}
