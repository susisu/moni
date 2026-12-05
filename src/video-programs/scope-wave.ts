import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const SCOPE_WAVE_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const WIDTH = 1920.0;
const BASELINE = 540.0;
const COLOR = vec3f(0.3, 1.0, 0.5);
const STROKE_WIDTH = 6.0;
// The line fades as exp(-AFTERGLOW_RATE * age), where age is the time in beats since it was drawn.
const AFTERGLOW_RATE = 2.0;
// The wave is a sum of sine waves. The first one has LOWEST_FREQUENCY to twice of it cycles across
// the screen and the largest height, up to HIGHEST_HEIGHT px. Each of the others has FREQUENCY_RATIO
// times the frequency and HEIGHT_RATIO times the height of the previous one.
const COMPONENTS = 5u;
const LOWEST_FREQUENCY = 1.0;
const FREQUENCY_RATIO = 2.0;
const HIGHEST_HEIGHT = 160.0;
const HEIGHT_RATIO = 0.6;
// The line is approximated by segments between points sampled every SAMPLE_STEP px. A pixel looks
// at the segments within SAMPLE_REACH steps on each side, which must cover half the stroke width.
const SAMPLE_STEP = 2.0;
const SAMPLE_REACH = 3;

struct Params {
  t: f32,
  complexity: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

fn hash(n: u32) -> f32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  x = (x >> 22u) ^ x;
  return f32(x) / 4294967295.0;
}

// The frequency, phase, and height of each sine wave of the beat. The height is already weighted by
// the complexity, which adds the sine waves one by one from the second.
fn components(beat: u32) -> array<vec3f, COMPONENTS> {
  var result: array<vec3f, COMPONENTS>;
  var frequency = LOWEST_FREQUENCY;
  var height = HIGHEST_HEIGHT;
  for (var i = 0u; i < COMPONENTS; i++) {
    let seed = beat * 16u + i * 3u;
    let weight = clamp(params.complexity * f32(COMPONENTS - 1u) - f32(i) + 1.0, 0.0, 1.0);
    result[i] = vec3f(
      frequency * (1.0 + hash(seed)),
      TAU * hash(seed + 1u),
      height * mix(0.6, 1.0, hash(seed + 2u)) * weight,
    );
    frequency *= FREQUENCY_RATIO;
    height *= HEIGHT_RATIO;
  }
  return result;
}

fn linePoint(x: f32, c: ptr<function, array<vec3f, COMPONENTS>>) -> vec2f {
  let s = x / WIDTH;
  var height = 0.0;
  for (var i = 0u; i < COMPONENTS; i++) {
    let component = (*c)[i];
    height += component.z * sin(TAU * component.x * s + component.y);
  }
  return vec2f(x, BASELINE - height);
}

fn sdSegment(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

// Coverage of the pixel at p by the line of the beat.
fn lineCoverage(p: vec2f, beat: u32) -> f32 {
  var c = components(beat);
  // The sample points are on a fixed grid so that neighboring pixels see the same segments.
  let first = (floor(p.x / SAMPLE_STEP) - f32(SAMPLE_REACH)) * SAMPLE_STEP;
  var a = linePoint(first, &c);
  var d = 1e9;
  for (var i = 1; i <= 2 * SAMPLE_REACH + 1; i++) {
    let b = linePoint(first + f32(i) * SAMPLE_STEP, &c);
    d = min(d, sdSegment(p, a, b));
    a = b;
  }
  return clamp(STROKE_WIDTH / 2.0 + 0.5 - d, 0.0, 1.0);
}

fn afterglow(age: f32) -> f32 {
  return exp(-AFTERGLOW_RATE * age);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let u = fract(params.t);
  let s = position.x / WIDTH;
  // t can round up to 8 when converted to f32.
  let beat = u32(params.t) % 8u;

  // Left of the head is the line of the current beat, and right of it is the line of the previous
  // beat.
  let current = clamp((u - s) * WIDTH + 0.5, 0.0, 1.0);
  var alpha = 0.0;
  if (current > 0.0) {
    alpha += current * afterglow(u - s) * lineCoverage(position.xy, beat);
  }
  if (current < 1.0) {
    alpha += (1.0 - current) * afterglow(u + 1.0 - s) * lineCoverage(position.xy, (beat + 7u) % 8u);
  }
  return vec4f(COLOR, 1.0) * alpha;
}
`;

/**
 * A wave like on an oscilloscope, drawn from the left edge to the right edge of the screen during
 * each beat. The line fades after it is drawn, and the line of the previous beat remains faintly
 * ahead of the head. The wave is random and differs from beat to beat. It is a smooth swell with a
 * macro of 0, and gets more jagged as the macro gets larger.
 */
export const scopeWave: VideoProgram = fullscreenShaderProgram({
  id: "scope-wave",
  name: "scopeWave",
  loopBeats: 8,
  fragmentWgsl: SCOPE_WAVE_WGSL,
});
