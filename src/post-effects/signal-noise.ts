import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./helpers/fullscreen-shader.ts";
import { RANDOM_WGSL } from "./helpers/random-wgsl.ts";

const SIGNAL_NOISE_WGSL = /* wgsl */ `
${RANDOM_WGSL}

// The noise changes this many times per beat.
const STEPS_PER_BEAT = 16.0;
// Each row has the same height as the scanline pitch of crt, and is centered on the brightest part
// of a scanline.
const ROW_HEIGHT = 4.0;
// Each row is shifted horizontally by up to JITTER px in either direction.
const JITTER = 2.0;
const GRAIN_WIDTH = 6.0;
// Each grain is brightened or darkened by up to this amount.
const GRAIN = 0.15;
// A dropout is a bright line of MIN_DROPOUT_LENGTH to MAX_DROPOUT_LENGTH px that fades out to the
// right. Each row has one with DROPOUT_CHANCE.
const DROPOUT_CHANCE = 0.01;
const MIN_DROPOUT_LENGTH = 60.0;
const MAX_DROPOUT_LENGTH = 400.0;
const DROPOUT_BRIGHTNESS = 0.7;

struct Params {
  t: f32,
  loopCount: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(source));
  let noiseStep = u32(params.t * STEPS_PER_BEAT);
  let seed = hash(hash(params.loopCount) + noiseStep);
  let row = u32(position.y / ROW_HEIGHT + 0.5);
  let rowSeed = hash(seed + row);

  let shift = JITTER * signedRandom(rowSeed);
  let color = textureSample(source, source_sampler, (position.xy + vec2f(shift, 0.0)) / size);

  let column = u32(position.x / GRAIN_WIDTH);
  let grain = GRAIN * signedRandom(hash(rowSeed) + column);

  var dropout = 0.0;
  if (random(rowSeed + 1u) < DROPOUT_CHANCE) {
    let dropoutLength = mix(MIN_DROPOUT_LENGTH, MAX_DROPOUT_LENGTH, random(rowSeed + 2u));
    let start = mix(-dropoutLength, size.x, random(rowSeed + 3u));
    let progress = (position.x - start) / dropoutLength;
    if (progress >= 0.0 && progress < 1.0) {
      dropout = DROPOUT_BRIGHTNESS * (1.0 - progress);
    }
  }

  // The alpha is kept, and the color is kept in the range valid for it.
  let rgb = color.rgb + color.a * (grain + dropout);
  return vec4f(clamp(rgb, vec3f(0.0), vec3f(color.a)), color.a);
}
`;

/**
 * Adds the noise of a bad analog signal: grains, rows jittered sideways, and occasional bright
 * lines. Transparent parts of the source stay transparent.
 */
export const signalNoise: PostEffect = fullscreenShaderPostEffect({
  id: "signal-noise",
  name: "signalNoise",
  fragmentWgsl: SIGNAL_NOISE_WGSL,
  sampler: {
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
    magFilter: "linear",
    minFilter: "linear",
  },
});
