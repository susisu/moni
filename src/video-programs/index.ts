import type { VideoProgram } from "../video-program.ts";
import { triangleRing } from "./triangle-ring.ts";

export const videoPrograms = {
  triangleRing,
} satisfies { [key: string]: VideoProgram };
