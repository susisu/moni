import type { VideoProgram } from "../video-program.ts";
import { placeholder } from "./placeholder.ts";

export const videoPrograms = {
  placeholder,
} satisfies { [key: string]: VideoProgram };
