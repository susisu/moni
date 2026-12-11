import type { PostEffect } from "../post-effect.ts";
import { blockAveragePostEffect } from "./helpers/block-average.ts";

const GAME_LCD_WGSL = /* wgsl */ `
// Rec. 709
const LUMINANCE_WEIGHTS = vec3f(0.2126, 0.7152, 0.0722);
// From the darkest to the lightest: #0f380f, #306230, #8bac0f, #9bbc0f.
const PALETTE = array<vec3f, 4>(
  vec3f(0.0588, 0.2196, 0.0588),
  vec3f(0.1882, 0.3843, 0.1882),
  vec3f(0.5451, 0.6745, 0.0588),
  vec3f(0.6078, 0.7373, 0.0588),
);
// The 4x4 Bayer matrix, row by row.
const BAYER = array<f32, 16>(0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
// Width in px of the gap at the right and bottom of each pixel, which is drawn in the lightest
// color.
const GAP = 1u;

@group(0) @binding(0) var averages: texture_2d<f32>;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = vec2u(position.xy);
  let cell = p / BLOCK_SIZE;
  let average = textureLoad(averages, cell, 0);
  if (average.a < 0.5) {
    return vec4f(0.0);
  }
  var palette = PALETTE;
  if (any(p % BLOCK_SIZE >= vec2u(BLOCK_SIZE - GAP))) {
    return vec4f(palette[3], 1.0);
  }
  var bayer = BAYER;
  let luminance = dot(average.rgb / average.a, LUMINANCE_WEIGHTS);
  let threshold = (bayer[cell.y % 4u * 4u + cell.x % 4u] + 0.5) / 16.0;
  let level = u32(clamp(floor(luminance * 3.0 + threshold), 0.0, 3.0));
  return vec4f(palette[level], 1.0);
}
`;

/**
 * Makes the source look like it is shown on the LCD of an old handheld game console: coarse pixels
 * in four shades of green with ordered dithering, and a grid of light gaps between them. The pixels
 * are either opaque or transparent.
 */
export const gameLcd: PostEffect = blockAveragePostEffect({
  id: "game-lcd",
  name: "gameLcd",
  blockSize: 8,
  drawWgsl: GAME_LCD_WGSL,
});
