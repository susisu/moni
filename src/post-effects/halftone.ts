import type { PostEffect } from "../post-effect.ts";
import { blockAveragePostEffect } from "./helpers/block-average.ts";

const HALFTONE_WGSL = /* wgsl */ `
@group(0) @binding(0) var averages: texture_2d<f32>;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let cell = vec2u(position.xy) / BLOCK_SIZE;
  let average = textureLoad(averages, cell, 0);
  if (average.a <= 0.0) {
    return vec4f(0.0);
  }
  // The area of the dot is proportional to the largest of the color components over black, so that
  // saturated colors make dots as large as white does.
  let value = max(average.r, max(average.g, average.b));
  let radius = f32(BLOCK_SIZE) / 2.0 * sqrt(value);
  let center = (vec2f(cell) + 0.5) * f32(BLOCK_SIZE);
  let coverage = clamp(radius - distance(position.xy, center) + 0.5, 0.0, 1.0);
  return vec4f(average.rgb / average.a, 1.0) * coverage;
}
`;

export const halftone: PostEffect = blockAveragePostEffect({
  id: "halftone",
  name: "halftone",
  blockSize: 20,
  drawWgsl: HALFTONE_WGSL,
});
