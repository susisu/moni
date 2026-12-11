import type { PostEffect } from "../post-effect.ts";
import { blockAveragePostEffect } from "./helpers/block-average.ts";

// Glyphs of 5x7 dots, row by row from the top, with "#" for the dots. They are in order of the
// number of dots, and a cell is drawn with a later glyph the brighter it is.
const GLYPHS = [
  [".....", ".....", ".....", ".....", ".....", ".....", "....."],
  [".....", ".....", ".....", ".....", ".....", "..#..", "..#.."],
  [".....", "..#..", "..#..", ".....", "..#..", "..#..", "....."],
  [".....", ".....", ".....", "#####", ".....", ".....", "....."],
  [".....", "..#..", "..#..", "#####", "..#..", "..#..", "....."],
  [".....", ".....", "#####", ".....", "#####", ".....", "....."],
  ["##...", "##..#", "...#.", "..#..", ".#...", "#..##", "...##"],
  [".....", "#.#.#", ".###.", "#####", ".###.", "#.#.#", "....."],
  [".#.#.", ".#.#.", "#####", ".#.#.", "#####", ".#.#.", ".#.#."],
  [".###.", "#...#", "#.###", "#.#.#", "#.###", "#....", ".####"],
];

/** The dots in each row of all the glyphs, as bits from the left. */
function glyphMasks(): string {
  const rows = GLYPHS.flat().map((row) =>
    row.split("").reduce((mask, c, x) => (c === "#" ? mask | (1 << x) : mask), 0),
  );
  return `array<u32, ${rows.length}>(${rows.map((mask) => `${mask}u`).join(", ")})`;
}

const ASCII_ART_WGSL = /* wgsl */ `
// Rec. 709
const LUMINANCE_WEIGHTS = vec3f(0.2126, 0.7152, 0.0722);
const GLYPH_COUNT = ${GLYPHS.length}u;
const GLYPH_SIZE = vec2u(5u, 7u);
const GLYPH_MASKS = ${glyphMasks()};
// Each cell is two blocks stacked vertically.
const CELL_SIZE = vec2u(BLOCK_SIZE, BLOCK_SIZE * 2u);
// Each dot of a glyph is DOT_SIZE px square, and the glyph is at the center of the cell.
const DOT_SIZE = 2u;
const GLYPH_OFFSET = (CELL_SIZE - GLYPH_SIZE * DOT_SIZE) / 2u;
const BACKGROUND = vec4f(0.0, 0.0, 0.0, 1.0);

@group(0) @binding(0) var averages: texture_2d<f32>;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = vec2u(position.xy);
  let cell = p / CELL_SIZE;
  let top = textureLoad(averages, vec2u(cell.x, cell.y * 2u), 0);
  let bottom = textureLoad(averages, vec2u(cell.x, cell.y * 2u + 1u), 0);
  let average = (top + bottom) / 2.0;
  if (average.a < 0.5) {
    return vec4f(0.0);
  }
  let inCell = p % CELL_SIZE;
  if (any(inCell < GLYPH_OFFSET)) {
    return BACKGROUND;
  }
  let glyphDot = (inCell - GLYPH_OFFSET) / DOT_SIZE;
  if (any(glyphDot >= GLYPH_SIZE)) {
    return BACKGROUND;
  }
  let rgb = average.rgb / average.a;
  let luminance = dot(rgb, LUMINANCE_WEIGHTS);
  let glyph = min(u32(luminance * f32(GLYPH_COUNT)), GLYPH_COUNT - 1u);
  var masks = GLYPH_MASKS;
  if (((masks[glyph * GLYPH_SIZE.y + glyphDot.y] >> glyphDot.x) & 1u) == 0u) {
    return BACKGROUND;
  }
  return vec4f(rgb, 1.0);
}
`;

/**
 * Makes the source look like text in a terminal: each cell of 12x24 px is a glyph that is denser
 * the brighter the cell is, in the color of the cell on black. Cells are left transparent where the
 * source is mostly transparent.
 */
export const asciiArt: PostEffect = blockAveragePostEffect({
  id: "ascii-art",
  name: "asciiArt",
  blockSize: 12,
  drawWgsl: ASCII_ART_WGSL,
});
