import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./helpers/fullscreen-shader.ts";

const KALEIDOSCOPE_WGSL = /* wgsl */ `
const PI = 3.14159265;
const TAU = 6.28318531;

// The pattern consists of FOLDS pairs of a wedge of the source and its mirror image.
const FOLDS = 6.0;
// The wedge of the source makes a turn around the center in TURN_BEATS. Must divide 8 so that the
// pattern does not jump when t jumps back.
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
  let center = size / 2.0;
  let p = position.xy - center;
  let wedge = PI / FOLDS;
  let angle = atan2(p.y, p.x);
  let folded = wedge * abs(fract(angle / (2.0 * wedge)) * 2.0 - 1.0);
  let sourceAngle = folded - wedge / 2.0 + TAU * params.t / TURN_BEATS;
  let q = center + length(p) * vec2f(cos(sourceAngle), sin(sourceAngle));
  return textureSample(source, source_sampler, q / size);
}
`;

export const kaleidoscope: PostEffect = fullscreenShaderPostEffect({
  id: "kaleidoscope",
  name: "kaleidoscope",
  fragmentWgsl: KALEIDOSCOPE_WGSL,
  sampler: {
    addressModeU: "mirror-repeat",
    addressModeV: "mirror-repeat",
    magFilter: "linear",
    minFilter: "linear",
  },
});
