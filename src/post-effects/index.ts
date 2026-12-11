import type { PostEffect } from "../post-effect.ts";
import { asciiArt } from "./ascii-art.ts";
import { beatGlitch } from "./beat-glitch.ts";
import { beatShake } from "./beat-shake.ts";
import { beatZoom } from "./beat-zoom.ts";
import { crt } from "./crt.ts";
import { duotone } from "./duotone.ts";
import { gameLcd } from "./game-lcd.ts";
import { halftone } from "./halftone.ts";
import { hueRotate } from "./hue-rotate.ts";
import { invert } from "./invert.ts";
import { kaleidoscope } from "./kaleidoscope.ts";
import { mirror } from "./mirror.ts";
import { mosaic } from "./mosaic.ts";
import { outline } from "./outline.ts";
import { polar } from "./polar.ts";
import { posterize } from "./posterize.ts";
import { randomGlitch } from "./random-glitch.ts";
import { signalNoise } from "./signal-noise.ts";
import { tile } from "./tile.ts";
import { twirl } from "./twirl.ts";

/** The post effects that a slot of a channel or the output switches between, in order. */
export const postEffects: readonly PostEffect[] = [
  beatZoom,
  beatShake,
  beatGlitch,
  randomGlitch,
  signalNoise,
  crt,
  mirror,
  kaleidoscope,
  tile,
  twirl,
  polar,
  invert,
  hueRotate,
  duotone,
  posterize,
  mosaic,
  halftone,
  outline,
  gameLcd,
  asciiArt,
];
