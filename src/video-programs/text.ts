import "./text.css";
import * as v from "valibot";

import { appendDrawable, supportsHtmlInCanvas } from "../drawable.ts";
import type { VideoProgram } from "../video-program.ts";
import * as textParams from "./text/params.ts";
import type { TextParams } from "./text/params.ts";

/** Holds the params of a program. */
type ParamsCell = {
  current: TextParams;
};

type TextProgramOptions = {
  readonly id: string;
  readonly name: string;
  readonly params: ParamsCell;
};

/** Makes a program that shows a text in the center of the screen, over a transparent background. */
function textProgram({ id, name, params }: TextProgramOptions): VideoProgram {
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
      const apply = ({ text, font, color }: TextParams): void => {
        element.style.font = font;
        element.style.color = color;
        element.textContent = text;
      };
      let applied = params.current;
      apply(applied);
      await appendDrawable(screen, element);

      const source: GPUDrawElementImageSource = { source: element };
      const destination: GPUDrawElementImageDestination = {
        texture: target,
        size: [target.width, target.height],
        premultipliedAlpha: true,
      };

      return {
        encode: () => {
          if (params.current !== applied) {
            applied = params.current;
            apply(applied);
          }
          device.queue.drawElementImageToTexture(source, destination);
        },
        destroy: () => {
          element.remove();
        },
      };
    },
  };
}

const text1Params: ParamsCell = { current: textParams.text1 };
const text2Params: ParamsCell = { current: textParams.text2 };
const text3Params: ParamsCell = { current: textParams.text3 };

export const text1 = textProgram({ id: "text-1", name: "text1", params: text1Params });
export const text2 = textProgram({ id: "text-2", name: "text2", params: text2Params });
export const text3 = textProgram({ id: "text-3", name: "text3", params: text3Params });

const textParamsSchema: v.GenericSchema<TextParams> = v.object({
  text: v.string(),
  font: v.string(),
  color: v.string(),
});

const textParamsModuleSchema = v.object({
  text1: textParamsSchema,
  text2: textParamsSchema,
  text3: textParamsSchema,
});

// On the Vite dev server, applies changes to `./text/params.ts` without reloading the page.
import.meta.hot?.accept("./text/params.ts", (module) => {
  const result = v.safeParse(textParamsModuleSchema, module);
  if (!result.success) {
    import.meta.hot?.invalidate(
      "The exports of ./text/params.ts do not match those of the text programs",
    );
    return;
  }
  text1Params.current = result.output.text1;
  text2Params.current = result.output.text2;
  text3Params.current = result.output.text3;
});
