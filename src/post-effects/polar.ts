import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./helpers/fullscreen-shader.ts";

const POLAR_WGSL = /* wgsl */ `
const PI = 3.14159265;
const TAU = 6.28318531;

// The height of the source is mapped to this distance from the center.
const RADIUS = 540.0;
// The pattern makes a turn around the center in TURN_BEATS. Must divide 8 so that the pattern does
// not jump when t jumps back.
const TURN_BEATS = 8.0;

struct Params {
  t: f32,
  loopCount: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(source));
  let p = position.xy - size / 2.0;
  // At the start of a loop, the middle of the source is upright above the center, and the seam
  // between its left and right edges is below the center.
  let u = (atan2(p.y, p.x) + PI / 2.0) / TAU + 0.5 - params.t / TURN_BEATS;
  let v = 1.0 - length(p) / RADIUS;
  return textureSample(source, source_sampler, vec2f(u, v));
}
`;

/**
 * Wraps the source around the center: its bottom edge shrinks to the center, and its top edge
 * becomes a circle. Outside the circle, the source repeats in rings. The pattern makes a turn in 8
 * beats.
 */
export const polar: PostEffect = fullscreenShaderPostEffect({
  id: "polar",
  name: "polar",
  fragmentWgsl: POLAR_WGSL,
  sampler: {
    addressModeU: "repeat",
    addressModeV: "repeat",
    magFilter: "linear",
    minFilter: "linear",
  },
});
