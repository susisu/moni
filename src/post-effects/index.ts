import type { PostEffect } from "../post-effect.ts";
import { wave } from "./wave.ts";

/** The post effects that a slot of a channel or the output switches between, in order. */
export const postEffects: readonly PostEffect[] = [wave];
