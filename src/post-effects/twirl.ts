import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./helpers/fullscreen-shader.ts";

const TWIRL_WGSL = /* wgsl */ `
const TAU = 6.28318531;

// The rotation at the center swings between MAX_TURNS turns one way and the other once in
// PERIOD_BEATS. PERIOD_BEATS must divide 8 so that the rotation does not jump when t jumps back.
const MAX_TURNS = 1.5;
const PERIOD_BEATS = 8.0;

struct Params {
  t: f32,
  loopCount: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(source));
  let center = size / 2.0;
  let p = position.xy - center;
  let turns = MAX_TURNS * sin(TAU * params.t / PERIOD_BEATS);
  // Falls to 0 at the corners, without a kink.
  let falloff = pow(max(1.0 - length(p) / (length(size) / 2.0), 0.0), 2.0);
  let angle = TAU * turns * falloff;
  let c = cos(angle);
  let s = sin(angle);
  let q = center + vec2f(c * p.x - s * p.y, s * p.x + c * p.y);
  return textureSample(source, source_sampler, q / size);
}
`;

/** Twists the whole source around the center one way and the other, back and forth in 8 beats. */
export const twirl: PostEffect = fullscreenShaderPostEffect({
  id: "twirl",
  name: "twirl",
  fragmentWgsl: TWIRL_WGSL,
  sampler: {
    addressModeU: "mirror-repeat",
    addressModeV: "mirror-repeat",
    magFilter: "linear",
    minFilter: "linear",
  },
});
