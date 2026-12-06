import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const VORONOI_CELLS_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const LOOP_BEATS = 8u;
// The screen is divided into COLUMNS x ROWS boxes of BOX px, and each box has the center of a cell
// somewhere in it.
const COLUMNS = 5u;
const ROWS = 3u;
const CELLS = COLUMNS * ROWS;
const BOX = vec2f(384.0, 360.0);
// The centers are within SPREAD / 2 of the box from the middle of their boxes.
const SPREAD = 0.9;
// Each center goes around a circle of DRIFT_RADIUS px in a loop.
const DRIFT_RADIUS = 30.0;
// On each beat, the centers jump to their new places in JUMP_BEATS, going past them and coming
// back.
const JUMP_BEATS = 0.4;
// The gaps between the cells are gap px wide, where gap goes from NARROW_GAP with gapWidth = 0 to
// WIDE_GAP with gapWidth = 1.
const NARROW_GAP = 4.0;
const WIDE_GAP = 40.0;
const COLOR = vec3f(0.18, 0.7, 0.42);

struct Params {
  t: f32,
  gapWidth: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

fn hash(n: u32) -> u32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (x >> 22u) ^ x;
}

fn random(n: u32, seed: u32) -> f32 {
  return f32(hash(n + hash(seed)) >> 8u) / 16777216.0;
}

fn easeOutBack(x: f32) -> f32 {
  let c1 = 1.70158;
  let y = x - 1.0;
  return 1.0 + (c1 + 1.0) * y * y * y + c1 * y * y;
}

// Where the center of the cell i is on the beat, before it drifts.
fn place(i: u32, beat: u32) -> vec2f {
  let box = vec2f(f32(i % COLUMNS), f32(i / COLUMNS));
  let seed = beat % LOOP_BEATS;
  let offset = vec2f(random(i * 2u, seed), random(i * 2u + 1u, seed)) - 0.5;
  return (box + 0.5 + offset * SPREAD) * BOX;
}

fn center(i: u32, t: f32) -> vec2f {
  let beat = u32(floor(t));
  let jump = easeOutBack(clamp(fract(t) / JUMP_BEATS, 0.0, 1.0));
  let p = mix(place(i, beat + LOOP_BEATS - 1u), place(i, beat), jump);
  // The drift starts at a random angle, by a seed that no beat uses for the places.
  let angle = TAU * (random(i, LOOP_BEATS) + t / f32(LOOP_BEATS));
  return p + DRIFT_RADIUS * vec2f(cos(angle), sin(angle));
}

// The color of the cell i on the beat, which is one of 4 shades of COLOR.
fn shade(i: u32, beat: u32) -> vec3f {
  var shades = array(
    COLOR * 0.4,
    COLOR * 0.7,
    COLOR,
    mix(COLOR, vec3f(1.0), 0.35),
  );
  return shades[u32(random(CELLS * 2u + i, beat % LOOP_BEATS) * 4.0)];
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = position.xy;
  let t = params.t;

  var centers: array<vec2f, CELLS>;
  var nearest = 0u;
  var nearestDistance = 1e9;
  for (var i = 0u; i < CELLS; i++) {
    centers[i] = center(i, t);
    let d = distance(p, centers[i]);
    if (d < nearestDistance) {
      nearest = i;
      nearestDistance = d;
    }
  }
  // The distance from p to the nearest border of the cell, which is on the perpendicular bisector
  // between the center of the cell and another center.
  let a = centers[nearest];
  var border = 1e9;
  for (var i = 0u; i < CELLS; i++) {
    if (i == nearest) {
      continue;
    }
    let b = centers[i];
    border = min(border, dot((a + b) / 2.0 - p, normalize(b - a)));
  }

  let gap = mix(NARROW_GAP, WIDE_GAP, params.gapWidth);
  let coverage = clamp(border - gap / 2.0 + 0.5, 0.0, 1.0);
  return vec4f(shade(nearest, u32(floor(t))) * coverage, 1.0);
}
`;

/**
 * Cells of a Voronoi diagram covering the screen in shades of green, with black gaps between them.
 * Their centers keep drifting, and on each beat they jump to new places and the cells change their
 * shades. The macro is how wide the gaps are.
 */
export const voronoiCells: VideoProgram = fullscreenShaderProgram({
  id: "voronoi-cells",
  name: "voronoiCells",
  loopBeats: 8,
  fragmentWgsl: VORONOI_CELLS_WGSL,
});
