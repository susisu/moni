import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./helpers/fullscreen-shader.ts";

const HUE_ROTATE_WGSL = /* wgsl */ `
// The hue makes a turn in TURN_BEATS. Must divide 8 so that the colors do not jump when t jumps
// back.
const TURN_BEATS = 8.0;

struct Params {
  t: f32,
  loopCount: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

// https://lolengine.net/blog/2013/07/27/rgb-to-hsv-in-glsl
fn rgbToHsv(c: vec3f) -> vec3f {
  let k = vec4f(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  let p = select(vec4f(c.bg, k.wz), vec4f(c.gb, k.xy), c.g >= c.b);
  let q = select(vec4f(p.xyw, c.r), vec4f(c.r, p.yzx), c.r >= p.x);
  let d = q.x - min(q.w, q.y);
  let e = 1.0e-10;
  return vec3f(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}

fn hsvToRgb(c: vec3f) -> vec3f {
  let k = vec4f(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  let p = abs(fract(c.xxx + k.xyz) * 6.0 - k.www);
  return c.z * mix(k.xxx, clamp(p - k.xxx, vec3f(0.0), vec3f(1.0)), c.y);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(source));
  let color = textureSample(source, source_sampler, position.xy / size);
  if (color.a <= 0.0) {
    return color;
  }
  let hsv = rgbToHsv(color.rgb / color.a);
  let rgb = hsvToRgb(vec3f(fract(hsv.x + params.t / TURN_BEATS), hsv.yz));
  return vec4f(rgb * color.a, color.a);
}
`;

export const hueRotate: PostEffect = fullscreenShaderPostEffect({
  id: "hue-rotate",
  name: "hueRotate",
  fragmentWgsl: HUE_ROTATE_WGSL,
  sampler: {
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
    magFilter: "nearest",
    minFilter: "nearest",
  },
});
