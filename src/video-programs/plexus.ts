import type { VideoProgram } from "../video-program.ts";
import { triangleMeshProgram } from "./helpers/triangle-mesh.ts";

const LOOP_BEATS = 32;
const POINTS = 80;
const POINT_SIDES = 12;

const PLEXUS_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const SIZE = vec2f(1920.0, 1080.0);
const LOOP_BEATS = ${LOOP_BEATS}u;
const POINTS = ${POINTS}u;
const POINT_SIDES = ${POINT_SIDES}u;
// The points are in a cylinder of the radius SPREAD_RADIUS px and the height SPREAD_HEIGHT px
// around the vertical axis, which turns once in a loop. Each point drifts by up to DRIFT px along each axis, making 1
// or 2 rounds in a loop.
const SPREAD_RADIUS = 1100.0;
const SPREAD_HEIGHT = 1300.0;
const DRIFT = 200.0;
// The camera looks down by TILT rad at the center of the cylinder from CAMERA_DISTANCE px away, so
// that a length there appears as the same number of px. Things are dimmed from 1 at NEAR to
// FAR_BRIGHTNESS at FAR, which must enclose the points.
const TILT = 0.2;
const CAMERA_DISTANCE = 2000.0;
const NEAR = 500.0;
const FAR = 3500.0;
const FAR_BRIGHTNESS = 0.25;
// Points nearer than link px are joined by lines, which dim to nothing as they get to link px,
// starting from LINK_FADE times link px. link goes from SHORT_LINK with link = 0 to LONG_LINK with
// link = 1.
const SHORT_LINK = 320.0;
const LONG_LINK = 520.0;
const LINK_FADE = 0.6;
// The sizes in px at CAMERA_DISTANCE.
const POINT_RADIUS = 5.0;
const LINE_WIDTH = 1.5;
const LINE_GRAY = 0.8;
// On each beat, light spreads out from a random point at LIGHT_SPEED px per beat, and what it has
// passed is lit in LIGHT_COLOR, which fades out over LIGHT_TRAIL px behind the front.
const LIGHT_SPEED = 2500.0;
const LIGHT_TRAIL = 1500.0;
const LIGHT_COLOR = vec3f(0.2, 0.85, 1.0);

struct Params {
  t: f32,
  link: f32,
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

// Where the point i is in the space of the camera, with x right, y down and z away from the camera.
fn point(i: u32, t: f32) -> vec3f {
  let angle = TAU * random(i, 0u);
  let r = SPREAD_RADIUS * sqrt(random(i, 1u));
  let base = vec3f(r * cos(angle), SPREAD_HEIGHT * (random(i, 2u) - 0.5), r * sin(angle));
  var drift = vec3f(0.0);
  for (var k = 0u; k < 3u; k++) {
    let rounds = 1.0 + floor(random(i, 3u + k) * 2.0);
    drift[k] = DRIFT * sin(TAU * (rounds * t / f32(LOOP_BEATS) + random(i, 6u + k)));
  }
  let p = base + drift;
  let turn = TAU * t / f32(LOOP_BEATS);
  let turned = vec3f(p.x * cos(turn) - p.z * sin(turn), p.y, p.x * sin(turn) + p.z * cos(turn));
  let tilted = vec3f(
    turned.x,
    turned.y * cos(TILT) - turned.z * sin(TILT),
    turned.y * sin(TILT) + turned.z * cos(TILT),
  );
  return tilted + vec3f(0.0, 0.0, CAMERA_DISTANCE);
}

// How much the light lights the place p at t. The light of the last beat may still be there.
fn light(p: vec3f, t: f32) -> f32 {
  let beat = u32(floor(t)) + LOOP_BEATS;
  var lit = 0.0;
  for (var k = 0u; k < 2u; k++) {
    let source = point(hash((beat - k) % LOOP_BEATS + 1000u) % POINTS, t);
    let behind = LIGHT_SPEED * (fract(t) + f32(k)) - distance(p, source);
    if (behind >= 0.0 && behind < LIGHT_TRAIL) {
      lit = max(lit, 1.0 - behind / LIGHT_TRAIL);
    }
  }
  return lit;
}

// The color at p, which the light turns from white to LIGHT_COLOR, dimmed with the depth.
fn color(p: vec3f, white: f32, t: f32) -> vec3f {
  let brightness = mix(1.0, FAR_BRIGHTNESS, clamp((p.z - NEAR) / (FAR - NEAR), 0.0, 1.0));
  return mix(vec3f(white), LIGHT_COLOR, light(p, t)) * brightness;
}

fn clip(screen: vec2f, depth: f32) -> vec4f {
  return vec4f(screen / (SIZE / 2.0), (depth - NEAR) / (FAR - NEAR), 1.0);
}

fn project(p: vec3f) -> vec2f {
  return vec2f(1.0, -1.0) * p.xy * CAMERA_DISTANCE / p.z;
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) color: vec3f,
}

// The first POINTS * POINTS instances are lines, one for each ordered pair of points, of which
// only the pairs in increasing order are drawn, as 2 triangles. The rest are the points, each of
// whose triangles is 3 vertices: the center and 2 corners. The vertices that make no triangle are
// put at the same place.
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VertexOutput {
  let t = params.t;
  var output: VertexOutput;
  output.position = vec4f(0.0, 0.0, 0.0, 1.0);
  output.color = vec3f(0.0);

  if (i < POINTS * POINTS) {
    let a = i / POINTS;
    let b = i % POINTS;
    if (a >= b || v >= 6u) {
      return output;
    }
    let pa = point(a, t);
    let pb = point(b, t);
    let link = mix(SHORT_LINK, LONG_LINK, params.link);
    let fade = clamp((link - distance(pa, pb)) / (link * (1.0 - LINK_FADE)), 0.0, 1.0);
    if (fade == 0.0) {
      return output;
    }
    // The end and the side of each corner of the quad, in the order of 2 triangles.
    var ends = array(0u, 1u, 0u, 0u, 1u, 1u);
    var sides = array(-1.0, -1.0, 1.0, 1.0, -1.0, 1.0);
    let sa = project(pa);
    let sb = project(pb);
    let d = sb - sa;
    let normal = vec2f(-d.y, d.x) / max(length(d), 1e-3);
    let p = select(pa, pb, ends[v] == 1u);
    let screen = select(sa, sb, ends[v] == 1u);
    let width = LINE_WIDTH * CAMERA_DISTANCE / p.z;
    output.position = clip(screen + normal * sides[v] * width / 2.0, p.z);
    output.color = color(p, LINE_GRAY, t) * fade;
    return output;
  }

  let p = point(i - POINTS * POINTS, t);
  let k = v % 3u;
  let angle = TAU * f32(v / 3u + k - 1u) / f32(POINT_SIDES);
  let corner = select(vec2f(cos(angle), sin(angle)), vec2f(0.0), k == 0u);
  let radius = POINT_RADIUS * CAMERA_DISTANCE / p.z;
  // The points are put a little nearer than the lines that end at them, so that they cover them.
  output.position = clip(project(p) + corner * radius, p.z - POINT_RADIUS * 2.0);
  output.color = color(p, 1.0, t);
  return output;
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  return vec4f(input.color, 1.0);
}
`;

/**
 * Points drifting in a turning space over a black background, with lines joining the points near
 * each other, dimmer as they get longer and farther. On each beat, light spreads out from one of
 * the points, turning the points and the lines it passes cyan. The macro is how far apart points
 * can be to be joined.
 */
export const plexus: VideoProgram = triangleMeshProgram({
  id: "plexus",
  name: "plexus",
  loopBeats: LOOP_BEATS,
  wgsl: PLEXUS_WGSL,
  vertexCount: POINT_SIDES * 3,
  instanceCount: POINTS * POINTS + POINTS,
});
