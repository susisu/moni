import "./hello-world.css";
import { appendDrawable, supportsHtmlInCanvas } from "../drawable.ts";
import type { VideoProgram } from "../video-program.ts";

/** "Hello, world!" in the center of the screen, over a transparent background. */
export const helloWorld: VideoProgram = {
  id: "hello-world",
  name: "helloWorld",
  loopBeats: 8,
  create: async ({ device, screen, target }) => {
    if (!supportsHtmlInCanvas(device)) {
      throw new Error("HTML in Canvas is not supported");
    }
    const element = document.createElement("div");
    element.className = "hello-world";
    element.textContent = "Hello, world!";
    await appendDrawable(screen, element);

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
