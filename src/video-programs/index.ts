import type { VideoProgram } from "../video-program.ts";
import { tileWave } from "./tile-wave.ts";
import { triangleRing } from "./triangle-ring.ts";

export const videoPrograms = {
  triangleRing,
  tileWave,
} satisfies { [key: string]: VideoProgram };
