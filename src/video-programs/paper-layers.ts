import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const LOOP_BEATS = 32;

const PAPER_LAYERS_WGSL = /* wgsl */ `
// The terrain is noise with lattice cells of CELL_SIZE px. Its third axis is time, along which the
// loop goes through TIME_CELLS cells and the noise repeats.
const CELL_SIZE = 700.0;
const TIME_CELLS = 4u;
const LOOP_BEATS = ${LOOP_BEATS}.0;
// Sheets of paper are stacked on the ground, the sheet k of LAYERS covering where the terrain is
// higher than the level of the sheet, which goes evenly from LOWEST for the bottom sheet to HIGHEST
// for the top one. The ground and the sheets are in tones from DARK to LIGHT, the lighter the
// higher.
const LAYERS = 5u;
const LOWEST = -0.4;
const HIGHEST = 0.4;
const DARK = vec3f(0.06, 0.08, 0.2);
const LIGHT = vec3f(0.6, 0.66, 0.9);
// On each beat, the levels go down by up to SWELL and come back, from the top sheet to the bottom
// one, each STAGGER_BEATS later than the one above. SWELL must be less than the gap between the
// levels, so that the sheets keep their order. The bottom sheet must have come back by the end of
// the beat.
const SWELL = 0.06;
const STAGGER_BEATS = 0.06;
const ATTACK_BEATS = 0.2;
const DECAY_BEATS = 0.55;
// Each sheet casts a shadow on what is under it, toward SHADOW_DIRECTION by length px, where
// length goes from SHORT_SHADOW with thickness = 0 to LONG_SHADOW with thickness = 1. The shadow
// darkens by SHADOW_STRENGTH at most, and blurs over SHADOW_BLUR times length plus MIN_BLUR px on
// either side of its edge.
const SHADOW_DIRECTION = vec2f(0.70710678, 0.70710678);
const SHORT_SHADOW = 6.0;
const LONG_SHADOW = 36.0;
const SHADOW_STRENGTH = 0.5;
const SHADOW_BLUR = 0.6;
const MIN_BLUR = 4.0;

struct Params {
  t: f32,
  thickness: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

fn hash(n: u32) -> u32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (x >> 22u) ^ x;
}

// The dot product of d and the gradient that h picks from the 12 directions toward the edges of a
// cube, as in Ken Perlin's improved noise.
fn grad(h: u32, d: vec3f) -> f32 {
  let k = h & 15u;
  let u = select(d.y, d.x, k < 8u);
  let v = select(select(d.z, d.x, k == 12u || k == 14u), d.y, k < 4u);
  return select(-u, u, (k & 1u) == 0u) + select(-v, v, (k & 2u) == 0u);
}

// Perlin noise that repeats every period cells along the z axis. p must not be negative.
fn perlin(p: vec3f, period: u32) -> f32 {
  let cell = vec3u(floor(p));
  let f = fract(p);
  let s = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  var corners: array<f32, 8>;
  for (var i = 0u; i < 8u; i++) {
    let offset = vec3u(i & 1u, (i >> 1u) & 1u, i >> 2u);
    let c = cell + offset;
    corners[i] = grad(hash(c.x + hash(c.y + hash(c.z % period))), f - vec3f(offset));
  }
  let z0 = mix(mix(corners[0], corners[1], s.x), mix(corners[2], corners[3], s.x), s.y);
  let z1 = mix(mix(corners[4], corners[5], s.x), mix(corners[6], corners[7], s.x), s.y);
  return mix(z0, z1, s.z);
}

// The height of the terrain at q px on the screen, which must not be far out of the screen.
fn terrain(q: vec2f, t: f32) -> f32 {
  let p = vec3f(q / CELL_SIZE + 1.0, t / LOOP_BEATS * f32(TIME_CELLS));
  return perlin(p, TIME_CELLS) + 0.5 * perlin(p * 2.0 + vec3f(0.5, 0.5, 0.0), TIME_CELLS * 2u);
}

fn pulse(age: f32) -> f32 {
  if (age < 0.0) {
    return 0.0;
  }
  if (age < ATTACK_BEATS) {
    let v = age / ATTACK_BEATS;
    return v * v * (3.0 - 2.0 * v);
  }
  let v = clamp(1.0 - (age - ATTACK_BEATS) / DECAY_BEATS, 0.0, 1.0);
  return v * v * (3.0 - 2.0 * v);
}

// The level of the sheet k at t.
fn level(k: u32, t: f32) -> f32 {
  let rest = mix(LOWEST, HIGHEST, f32(k) / f32(LAYERS - 1u));
  let delay = f32(LAYERS - 1u - k) * STAGGER_BEATS;
  return rest - SWELL * pulse(fract(t) - delay);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = position.xy;
  let t = params.t;
  let shadowLength = mix(SHORT_SHADOW, LONG_SHADOW, params.thickness);
  let blur = SHADOW_BLUR * shadowLength + MIN_BLUR;

  // Dividing by the gradient turns a difference in height into a distance in px. The shadow at p
  // is cast by the edge of a sheet at q.
  let h = terrain(p, t);
  let slope = max(length(vec2f(dpdx(h), dpdy(h))), 1e-6);
  let hq = terrain(p - SHADOW_DIRECTION * shadowLength, t);
  let slopeQ = max(length(vec2f(dpdx(hq), dpdy(hq))), 1e-6);

  // The ground and the sheets are painted from the bottom, each darkened by the shadow of the
  // sheet above it.
  var result = vec3f(0.0);
  for (var k = 0u; k <= LAYERS; k++) {
    var coverage = 1.0;
    if (k > 0u) {
      coverage = clamp((h - level(k - 1u, t)) / slope + 0.5, 0.0, 1.0);
    }
    var shadow = 0.0;
    if (k < LAYERS) {
      shadow = smoothstep(-blur, blur, (hq - level(k, t)) / slopeQ);
    }
    let tone = mix(DARK, LIGHT, f32(k) / f32(LAYERS)) * (1.0 - SHADOW_STRENGTH * shadow);
    result = mix(result, tone, coverage);
  }
  return vec4f(result, 1.0);
}
`;

/**
 * Sheets of paper in shades of indigo, stacked on the ground with soft shadows under their edges,
 * cut along the contours of a terrain that keeps changing its shape. On each beat, the sheets swell
 * and shrink back, from the top one to the bottom one. The macro is how long the shadows are, as if
 * the sheets were farther apart.
 */
export const paperLayers: VideoProgram = fullscreenShaderProgram({
  id: "paper-layers",
  name: "paperLayers",
  loopBeats: LOOP_BEATS,
  fragmentWgsl: PAPER_LAYERS_WGSL,
});
