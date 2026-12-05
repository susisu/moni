import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./helpers/fullscreen-shader.ts";

const WAVE_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const AMPLITUDE = 40.0;
const WAVELENGTH = 270.0;
// Must divide 8 so that the wave does not jump when t jumps back.
const PERIOD_BEATS = 2.0;

struct Params {
  t: f32,
  loopCount: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let offset = AMPLITUDE * sin(TAU * (position.y / WAVELENGTH - params.t / PERIOD_BEATS));
  let size = vec2f(textureDimensions(source));
  return textureSample(source, source_sampler, (position.xy + vec2f(offset, 0.0)) / size);
}
`;

/**
 * Shifts each row horizontally along a sine wave that travels down the screen. What is shifted out
 * of one side comes in from the other.
 */
export const wave: PostEffect = fullscreenShaderPostEffect({
  id: "wave",
  name: "wave",
  fragmentWgsl: WAVE_WGSL,
  sampler: {
    addressModeU: "repeat",
    addressModeV: "clamp-to-edge",
    magFilter: "linear",
    minFilter: "linear",
  },
});
