import "./hello-world.css";
import type { VideoProgram } from "../video-program.ts";

/** "Hello, world!" in the center of the screen, over a transparent background. */
export const helloWorld: VideoProgram = {
  loopBeats: 8,
  create: async ({ device, screen, target }) => {
    if (!("drawElementImageToTexture" in device.queue)) {
      throw new Error("HTML in Canvas is not supported");
    }
    const element = document.createElement("div");
    element.className = "hello-world";
    element.setAttribute("drawable", "");
    element.textContent = "Hello, world!";
    // Drawing the element throws until its first snapshot is recorded, so waits for the snapshot
    // before returning the instance.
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

    const source: GPUDrawElementImageSource = { source: element };
    const destination: GPUDrawElementImageDestination = {
      texture: target,
      size: [target.width, target.height],
      premultipliedAlpha: true,
    };

    return {
      encode: () => {
        device.queue.drawElementImageToTexture(source, destination);
      },
      destroy: () => {
        element.remove();
      },
    };
  },
};
