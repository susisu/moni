import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./fullscreen-shader.ts";

const TILE_WGSL = /* wgsl */ `
struct Params {
  t: f32,
  loopCount: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var source: texture_2d<f32>;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = textureDimensions(source);
  // Must divide both the width and the height of the source so that the texels averaged for a pixel
  // do not go over the edge of a tile.
  let divisions = 1u << (u32(params.t) % 4u);
  let first = (vec2u(position.xy) * divisions) % size;
  var sum = vec4f(0.0);
  for (var y = 0u; y < divisions; y++) {
    for (var x = 0u; x < divisions; x++) {
      sum += textureLoad(source, first + vec2u(x, y), 0);
    }
  }
  return sum / f32(divisions * divisions);
}
`;

export const tile: PostEffect = fullscreenShaderPostEffect({
  id: "tile",
  name: "tile",
  fragmentWgsl: TILE_WGSL,
});
