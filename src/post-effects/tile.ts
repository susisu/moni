import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./helpers/fullscreen-shader.ts";

const TILE_WGSL = /* wgsl */ `
struct Params {
  t: f32,
  loopCount: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = textureDimensions(source);
  // Must divide both the width and the height of the source so that the texels averaged for a pixel
  // do not go over the edge of a tile.
  let divisions = 1u << (u32(params.t) % 4u);
  let first = (vec2u(position.xy) * divisions) % size;
  // Each sample is at the corner shared by 2x2 texels, so that the linear filter averages them. With
  // no divisions, the only sample is at the center of the texel.
  let samples = max(divisions / 2u, 1u);
  let spacing = f32(divisions) / f32(samples);
  var sum = vec4f(0.0);
  for (var y = 0u; y < samples; y++) {
    for (var x = 0u; x < samples; x++) {
      let p = vec2f(first) + (vec2f(vec2u(x, y)) + 0.5) * spacing;
      sum += textureSampleLevel(source, source_sampler, p / vec2f(size), 0.0);
    }
  }
  return sum / f32(samples * samples);
}
`;

export const tile: PostEffect = fullscreenShaderPostEffect({
  id: "tile",
  name: "tile",
  fragmentWgsl: TILE_WGSL,
  sampler: {
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
    magFilter: "linear",
    minFilter: "linear",
  },
});
