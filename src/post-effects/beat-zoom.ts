import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./helpers/fullscreen-shader.ts";

const BEAT_ZOOM_WGSL = /* wgsl */ `
// The source is enlarged by up to this ratio.
const ZOOM = 0.1;
// The source gets larger for ATTACK_BEATS and returns to the original size for DECAY_BEATS. Their
// sum must not exceed 1 so that it returns within the beat.
const ATTACK_BEATS = 0.05;
const DECAY_BEATS = 0.95;

struct Params {
  t: f32,
  loopCount: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

fn pulse(u: f32) -> f32 {
  if (u < ATTACK_BEATS) {
    let v = u / ATTACK_BEATS;
    return v * (2.0 - v);
  }
  let v = clamp(1.0 - (u - ATTACK_BEATS) / DECAY_BEATS, 0.0, 1.0);
  return v * v * v;
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(source));
  let center = size / 2.0;
  let scale = 1.0 + ZOOM * pulse(fract(params.t));
  let p = center + (position.xy - center) / scale;
  return textureSample(source, source_sampler, p / size);
}
`;

export const beatZoom: PostEffect = fullscreenShaderPostEffect({
  id: "beat-zoom",
  name: "beatZoom",
  fragmentWgsl: BEAT_ZOOM_WGSL,
  sampler: {
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
    magFilter: "linear",
    minFilter: "linear",
  },
});
