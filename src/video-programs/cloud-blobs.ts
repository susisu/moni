import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const LOOP_BEATS = 32;

const CLOUD_BLOBS_WGSL = /* wgsl */ `
const PI = 3.14159265;
const TAU = 6.28318531;

const SIZE = vec2f(1920.0, 1080.0);
const LOOP_BEATS = ${LOOP_BEATS}.0;

// The sky is bands on a ceiling seen from below, which come toward the camera by a band in
// BAND_BEATS. A point y px from the top of the screen is DEPTH / (HORIZON - y) bands ahead of the
// camera.
const BAND_BEATS = 8.0;
const HORIZON = 2000.0;
const DEPTH = 8500.0;
const LIGHT = 0xffffffu;
const SHADOW = 0xe3d9b8u;

// The balls are spread over the width of the screen, each going around a Lissajous curve that turns
// once or twice on each axis in a loop, with its center between TOP and BOTTOM px from the top.
const BALLS = 10u;
const TOP = 80.0;
const BOTTOM = 1000.0;
const JITTER = 80.0;
const MIN_ORBIT = 100.0;
const MAX_ORBIT = 250.0;
// A ball adds (1 - d^2 / R^2)^2 to the field at a distance d less than its radius R, which is a
// random size from MIN_RADIUS to MAX_RADIUS px times a scale. The scale goes from SMALL_SCALE with
// size = 0 to LARGE_SCALE with size = 1. The clouds are where the field is above THRESHOLD.
const MIN_RADIUS = 250.0;
const MAX_RADIUS = 400.0;
const SMALL_SCALE = 0.7;
const LARGE_SCALE = 1.2;
const THRESHOLD = 0.25;
// A point of a cloud is in the shadow if the point SHADOW_OFFSET px away is out of the clouds.
const SHADOW_OFFSET = vec2f(28.0, 28.0);
// On each beat, the threshold goes down by up to SWELL times itself and comes back by the end of
// the beat.
const SWELL = 0.5;

struct Params {
  t: f32,
  size: f32,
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

fn rgb(c: u32) -> vec3f {
  return vec3f(f32((c >> 16u) & 255u), f32((c >> 8u) & 255u), f32(c & 255u)) / 255.0;
}

// The color of a band is that of a gradient from the top of the screen to the bottom at its center.
fn sky(y: f32) -> vec3f {
  var colors = array(0x2a63c4u, 0x3f7fd6u, 0x5d9be3u, 0x82b8eeu);
  let offset = params.t / BAND_BEATS;
  let center = floor(DEPTH / (HORIZON - y) + offset) + 0.5 - offset;
  let s = 3.0 * clamp((HORIZON - DEPTH / center) / SIZE.y, 0.0, 1.0);
  let i = min(u32(s), 2u);
  return mix(rgb(colors[i]), rgb(colors[i + 1u]), s - f32(i));
}

fn turns(ball: u32, seed: u32) -> f32 {
  return select(1.0, 2.0, random(ball, seed) < 0.5);
}

fn field(p: vec2f) -> f32 {
  let t = params.t;
  let scale = mix(SMALL_SCALE, LARGE_SCALE, params.size);
  var sum = 0.0;
  for (var i = 0u; i < BALLS; i++) {
    let anchor = vec2f(
      SIZE.x * (f32(i) + 0.5) / f32(BALLS) + JITTER * (2.0 * random(i, 0u) - 1.0),
      mix(TOP, BOTTOM, random(i, 1u)),
    );
    let phases = TAU * (vec2f(random(i, 2u), random(i, 3u))
      + vec2f(turns(i, 4u), turns(i, 5u)) * t / LOOP_BEATS);
    let center = anchor + mix(MIN_ORBIT, MAX_ORBIT, random(i, 6u)) * sin(phases);
    let radius = mix(MIN_RADIUS, MAX_RADIUS, random(i, 7u)) * scale;
    let d = p - center;
    let k = max(1.0 - dot(d, d) / (radius * radius), 0.0);
    sum += k * k;
  }
  return sum;
}

// How much of the pixel is in the clouds, from the field f at its center and the threshold.
fn coverage(f: f32, threshold: f32) -> f32 {
  return clamp((f - threshold) / max(fwidth(f), 1e-6) + 0.5, 0.0, 1.0);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = position.xy;
  let u = params.t - floor(params.t);
  let threshold = THRESHOLD * (1.0 - SWELL * sin(PI * sqrt(u)));

  let cloud = coverage(field(p), threshold);
  let lit = coverage(field(p + SHADOW_OFFSET), threshold);
  let c = mix(sky(p.y), mix(rgb(SHADOW), rgb(LIGHT), lit), cloud);
  return vec4f(c, 1.0);
}
`;

/**
 * Blobs of white clouds that keep merging and parting in place, with shadows on their lower right
 * edges, over a sky in bands of blue that come from the bottom like a ceiling seen from below. On
 * each beat, all the blobs swell and shrink back. The macro is how large the blobs are.
 */
export const cloudBlobs: VideoProgram = fullscreenShaderProgram({
  id: "cloud-blobs",
  name: "cloudBlobs",
  loopBeats: LOOP_BEATS,
  fragmentWgsl: CLOUD_BLOBS_WGSL,
});
