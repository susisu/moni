import "./text.css";
import { appendDrawable, supportsHtmlInCanvas } from "../drawable.ts";
import type { VideoProgram } from "../video-program.ts";

type TextProgramOptions = {
  readonly id: string;
  readonly name: string;
  readonly text: string;
  /** The value of the CSS `font` property of the text. */
  readonly font: string;
  /** The value of the CSS `color` property of the text. */
  readonly color: string;
};

/** Makes a program that shows `text` in the center of the screen, over a transparent background. */
function textProgram({ id, name, text, font, color }: TextProgramOptions): VideoProgram {
  return {
    id,
    name,
    loopBeats: 8,
    create: async ({ device, screen, target }) => {
      if (!supportsHtmlInCanvas(device)) {
        throw new Error("HTML in Canvas is not supported");
      }
      const element = document.createElement("div");
      element.className = "text";
      element.style.font = font;
      element.style.color = color;
      element.textContent = text;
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
}

export const text1 = textProgram({
  id: "text-1",
  name: "text1",
  text: "Text 1",
  font: "200px Futura",
  color: "#fff",
});

export const text2 = textProgram({
  id: "text-2",
  name: "text2",
  text: "Text 2",
  font: "200px Futura",
  color: "#fff",
});

export const text3 = textProgram({
  id: "text-3",
  name: "text3",
  text: "Text 3",
  font: "200px Futura",
  color: "#fff",
});
