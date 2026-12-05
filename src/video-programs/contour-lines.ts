import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const CONTOUR_LINES_WGSL = /* wgsl */ `
const COLOR = vec3f(1.0, 1.0, 1.0);
// The terrain is noise with lattice cells of CELL_SIZE px. Its third axis is time, along which the
// loop of 8 beats goes through TIME_CELLS cells and the noise repeats.
const CELL_SIZE = 500.0;
const TIME_CELLS = 4u;
// There are levels contours per unit of height, where levels goes from SPARSE_LEVELS with
// density = 0 to DENSE_LEVELS with density = 1.
const SPARSE_LEVELS = 6.0;
const DENSE_LEVELS = 18.0;
const STROKE_WIDTH = 2.0;
const OPACITY = 0.35;
const LIT_STROKE_WIDTH = 4.0;
// On each beat, a wave of light goes up the contours from height LOWEST to HIGHEST in WAVE_BEATS.
// Most of the terrain is between them. The sum of WAVE_BEATS, ATTACK_BEATS, and DECAY_BEATS should
// be less than 1 so that the light is gone by the end of the beat.
const LOWEST = -0.8;
const HIGHEST = 0.8;
const WAVE_BEATS = 0.5;
const ATTACK_BEATS = 0.03;
const DECAY_BEATS = 0.3;

struct Params {
  t: f32,
  density: f32,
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

fn pulse(age: f32) -> f32 {
  if (age < 0.0) {
    return 0.0;
  }
  if (age < ATTACK_BEATS) {
    let v = age / ATTACK_BEATS;
    return v * (2.0 - v);
  }
  let v = clamp(1.0 - (age - ATTACK_BEATS) / DECAY_BEATS, 0.0, 1.0);
  return v * v * (3.0 - 2.0 * v);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = vec3f(position.xy / CELL_SIZE, params.t / 8.0 * f32(TIME_CELLS));
  // The second octave is shifted so that its lattice points are off those of the first. Otherwise,
  // at a shared lattice point, the height can be exactly at a contour and flat at times, which
  // breaks the stroke there.
  let second = perlin(p * 2.0 + vec3f(0.5, 0.5, 0.0), TIME_CELLS * 2u);
  let height = perlin(p, TIME_CELLS) + 0.5 * second;

  // Dividing by the gradient turns the distance in f into the distance in px, so that the stroke
  // width stays the same where the slope changes.
  let levels = mix(SPARSE_LEVELS, DENSE_LEVELS, params.density);
  let f = height * levels;
  let level = round(f);
  let d = abs(f - level) / max(length(vec2f(dpdx(f), dpdy(f))), 1e-6);

  let arrival = (level / levels - LOWEST) / (HIGHEST - LOWEST) * WAVE_BEATS;
  let light = pulse(fract(params.t) - arrival);
  let width = mix(STROKE_WIDTH, LIT_STROKE_WIDTH, light);
  let alpha = mix(OPACITY, 1.0, light) * clamp(width / 2.0 + 0.5 - d, 0.0, 1.0);
  return vec4f(COLOR * alpha, 1.0);
}
`;

/**
 * Contour lines of a terrain that keeps changing its shape, over a black background. On each beat,
 * the contours light up one after another from the lowest to the highest. The macro is how dense
 * the contours are.
 */
export const contourLines: VideoProgram = fullscreenShaderProgram({
  id: "contour-lines",
  name: "contourLines",
  loopBeats: 8,
  fragmentWgsl: CONTOUR_LINES_WGSL,
});
