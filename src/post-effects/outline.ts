import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./helpers/fullscreen-shader.ts";

const OUTLINE_WGSL = /* wgsl */ `
// The distance in px between the samples of the Sobel filter, which sets the width of the lines.
const SPREAD = 2.0;
// The lines fade in as the strength of the edge goes from EDGE_MIN to EDGE_MAX.
const EDGE_MIN = 0.1;
const EDGE_MAX = 0.3;

@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(source));
  var samples: array<vec4f, 9>;
  var brightest = vec4f(0.0);
  for (var i = 0; i < 9; i++) {
    let offset = vec2f(f32(i % 3 - 1), f32(i / 3 - 1)) * SPREAD;
    samples[i] = textureSample(source, source_sampler, (position.xy + offset) / size);
    brightest = max(brightest, samples[i]);
  }
  if (brightest.a <= 0.0) {
    return vec4f(0.0);
  }

  let gx = (samples[2] + 2.0 * samples[5] + samples[8])
    - (samples[0] + 2.0 * samples[3] + samples[6]);
  let gy = (samples[6] + 2.0 * samples[7] + samples[8])
    - (samples[0] + 2.0 * samples[1] + samples[2]);
  // Divided by 4 so that a sharp step of 1 has a strength of 1.
  let g = sqrt(gx * gx + gy * gy) / 4.0;
  let strength = max(max(g.r, g.g), max(g.b, g.a));
  let coverage = smoothstep(EDGE_MIN, EDGE_MAX, strength);
  return vec4f(brightest.rgb / brightest.a, 1.0) * coverage;
}
`;

export const outline: PostEffect = fullscreenShaderPostEffect({
  id: "outline",
  name: "outline",
  fragmentWgsl: OUTLINE_WGSL,
  sampler: {
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
    magFilter: "linear",
    minFilter: "linear",
  },
});
