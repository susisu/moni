import type { VideoProgram } from "../video-program.ts";
import { helloWorld } from "./hello-world.ts";
import { tileWave } from "./tile-wave.ts";
import { triangleRing } from "./triangle-ring.ts";

/** The video programs that a channel switches between, in order. */
export const videoPrograms: readonly VideoProgram[] = [triangleRing, tileWave, helloWorld];
