import type { PostEffect } from "../post-effect.ts";
import { blockAveragePostEffect } from "./helpers/block-average.ts";

const MOSAIC_WGSL = /* wgsl */ `
@group(0) @binding(0) var averages: texture_2d<f32>;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  return textureLoad(averages, vec2u(position.xy) / BLOCK_SIZE, 0);
}
`;

export const mosaic: PostEffect = blockAveragePostEffect({
  id: "mosaic",
  name: "mosaic",
  blockSize: 24,
  drawWgsl: MOSAIC_WGSL,
});
