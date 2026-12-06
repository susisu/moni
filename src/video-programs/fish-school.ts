import type { VideoProgram } from "../video-program.ts";
import { triangleMeshProgram } from "./helpers/triangle-mesh.ts";

const LOOP_BEATS = 32;
const FISH = 600;
const BODY_SEGMENTS = 6;
const FISH_VERTICES = BODY_SEGMENTS * 6 * 3 + 6;
const PLANKTON = 1200;
const PLANKTON_SIDES = 8;
const BACKGROUND_VERTICES = 6;

const FISH_SCHOOL_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const ASPECT = 1920.0 / 1080.0;
const LOOP_BEATS = ${LOOP_BEATS}.0;
const FISH = ${FISH}u;
const BODY_SEGMENTS = ${BODY_SEGMENTS}u;
const FISH_VERTICES = ${FISH_VERTICES}u;
const PLANKTON = ${PLANKTON}u;
const PLANKTON_SIDES = ${PLANKTON_SIDES}u;
const FISHES_VERTICES = FISH * FISH_VERTICES;
const PLANKTON_VERTICES = PLANKTON * PLANKTON_SIDES * 3u;

const WATER_TOP = 0x2f8fc4u;
const WATER_BOTTOM = 0x0a2a4au;
const BACK = 0x1c3554u;
const BELLY = 0xb4c2cbu;
const ODD_BACK = 0x7a6a2eu;
const ODD_BELLY = 0xdcd2a6u;
const GLINT = 0xffffffu;
const PLANKTON_COLOR = 0xffffffu;

// The world is in m, with x to the right, y up, and z ahead. The camera is at the origin and looks
// ahead with a vertical field of view of FOV rad. Things fade into the water from FOG_START to
// FOG_END m ahead.
const FOV = 0.8;
const NEAR = 0.5;
const FAR = 60.0;
const FOG_START = 8.0;
const FOG_END = 30.0;

// The school goes around PATH_CENTER along a closed curve, which is a sum of waves along each axis.
const PATH_CENTER = vec3f(0.0, 0.0, 10.5);

// The fish are around the path, at most MIN_SPREAD to MAX_SPREAD m away as the macro goes from 0
// to 1. The school stretches up to STRETCH times as long along an axis that goes around once in a
// loop, twice in a loop. The axis is flattened along the view by AXIS_DEPTH, so that the fish do
// not come too near the camera. Each fish is up to LAG_BEATS behind the head of the school along
// the path, so that it follows the others. Each fish wobbles along each axis by up to how far the
// school goes in WOBBLE beats, MIN_WOBBLE_CYCLES to MAX_WOBBLE_CYCLES times in a loop, so that it
// heads off the way of the school by about as much whether the school is fast or slow.
const MIN_SPREAD = 2.0;
const MAX_SPREAD = 4.0;
const STRETCH = 2.5;
const AXIS_DEPTH = 0.4;
const LAG_BEATS = 0.3;
const WOBBLE = 0.15;
const MIN_WOBBLE_CYCLES = 8.0;
const MAX_WOBBLE_CYCLES = 15.0;

// A fish is FISH_LENGTH m long without its tail and FISH_HEIGHT of its length high, with a tail of
// TAIL of its length. It is flat, with a narrower flat body across it, WIDTH of its height wide.
const FISH_LENGTH = 0.35;
const FISH_HEIGHT = 0.28;
const TAIL = 0.25;
const WIDTH = 0.5;
// Fish ODD_FISH is of another kind, ODD_SIZE times as long as the others, ODD_HEIGHT of its length
// high, with a tail of ODD_TAIL of its length, and in ODD_BACK and ODD_BELLY.
const ODD_FISH = 0u;
const ODD_SIZE = 1.4;
const ODD_HEIGHT = 0.4;
const ODD_TAIL = 0.32;

// The light that the fish reflect comes from GLINT_LIGHT. The side of a fish glints as the cosine
// of the angle between its normal and the halfway direction between the light and the camera goes
// from GLINT_START to GLINT_END. A fish rolls by up to ROLL rad, so that its side can face up to
// the light.
const GLINT_LIGHT = vec3f(0.0, 0.8, -1.0);
const GLINT_START = 0.975;
const GLINT_END = 0.99;
const ROLL = 0.5;

// The plankton are in a box from PLANKTON_MIN to PLANKTON_MAX, and go up through the box once in a
// loop. Each is MIN_PLANKTON to MAX_PLANKTON m wide, and sways to the sides by PLANKTON_SWAY m. A
// plankton is PLANKTON_OPACITY over the water. On each beat, GLOW_FRACTION of them chosen at random
// glow fully and GLOW_GROWTH times as large, and fade back in GLOW_BEATS.
const PLANKTON_MIN = vec3f(-12.0, -7.0, 2.0);
const PLANKTON_MAX = vec3f(12.0, 7.0, 30.0);
const MIN_PLANKTON = 0.015;
const MAX_PLANKTON = 0.04;
const PLANKTON_SWAY = 0.15;
const PLANKTON_OPACITY = 0.45;
const GLOW_FRACTION = 0.2;
const GLOW_GROWTH = 2.0;
const GLOW_BEATS = 0.5;

struct Params {
  t: f32,
  spread: f32,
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

fn direction(turns: f32) -> vec2f {
  return vec2f(cos(TAU * turns), sin(TAU * turns));
}

// The center of the school at time t in beats.
fn path(t: f32) -> vec3f {
  let a = TAU * t / LOOP_BEATS;
  return PATH_CENTER + vec3f(
    2.6 * sin(2.0 * a) + 0.75 * sin(3.0 * a + 1.0),
    0.9 * sin(3.0 * a + 0.4) + 0.4 * sin(5.0 * a + 2.0),
    1.2 * sin(a + 0.8) + 0.6 * sin(4.0 * a + 2.5),
  );
}

struct Fish {
  home: vec3f,
  delay: f32,
  wobbleCycles: vec3f,
  phase: vec3f,
}

fn fish(i: u32) -> Fish {
  // A uniform point in a unit ball.
  let u = random(i, 0u);
  let v = 2.0 * random(i, 1u) - 1.0;
  let r = pow(random(i, 2u), 1.0 / 3.0);
  let side = sqrt(1.0 - v * v);
  let home = r * vec3f(side * direction(u).x, v, side * direction(u).y);
  let delay = LAG_BEATS * (0.5 + 0.5 * home.x);
  let cycles = vec3f(random(i, 6u), random(i, 7u), random(i, 8u));
  let wobbleCycles = floor(mix(vec3f(MIN_WOBBLE_CYCLES), vec3f(MAX_WOBBLE_CYCLES + 1.0), cycles));
  let phase = TAU * vec3f(random(i, 3u), random(i, 4u), random(i, 5u));
  return Fish(home, delay, wobbleCycles, phase);
}

fn fishPosition(f: Fish, t: f32) -> vec3f {
  let a = TAU * t / LOOP_BEATS;
  let axis = normalize(vec3f(cos(a), 0.0, AXIS_DEPTH * sin(a)));
  let stretch = mix(1.0, STRETCH, 0.5 - 0.5 * cos(2.0 * a));
  let spread = mix(MIN_SPREAD, MAX_SPREAD, params.spread);
  let along = dot(f.home, axis);
  let offset = (f.home - along * axis) / sqrt(stretch) + along * stretch * axis;
  let s = t - f.delay;
  let speed = length(path(s + 0.05) - path(s - 0.05)) / 0.1;
  let wobble = WOBBLE * speed * sin(f.wobbleCycles * a + f.phase);
  return path(s) + spread * offset + wobble;
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) color: vec3f,
  @location(1) depth: f32,
  @location(2) @interpolate(flat) isBackground: u32,
  @location(3) @interpolate(flat) opacity: f32,
}

fn vertex(world: vec3f, color: vec3f, opacity: f32) -> VertexOutput {
  let focal = 1.0 / tan(0.5 * FOV);
  var output: VertexOutput;
  output.position = vec4f(
    world.x * focal / ASPECT,
    world.y * focal,
    (world.z - NEAR) * FAR / (FAR - NEAR),
    world.z,
  );
  output.color = color;
  output.depth = world.z;
  output.opacity = opacity;
  return output;
}

// The height of the body of a fish at a point from its tail (0) to its nose (1), relative to the
// highest.
fn bodyHeight(u: f32) -> f32 {
  return pow(sin(3.14159265 * pow(u, 1.4)), 0.8);
}

// A fish is, in its own coordinates with x to its nose and y up, a body from x = -0.5 to 0.5 in
// strips of quads above and below y = 0, a body across it in the same way along z, and a forked
// tail of two triangles behind it. The coordinates are relative to the length.
fn fishPoint(v: u32, height: f32, tail: f32) -> vec3f {
  let strip = v / (BODY_SEGMENTS * 6u);
  if (strip < 3u) {
    let k = v % (BODY_SEGMENTS * 6u);
    let quad = k / 6u;
    var corners = array(
      vec2u(0u, 0u), vec2u(1u, 0u), vec2u(1u, 1u),
      vec2u(0u, 0u), vec2u(1u, 1u), vec2u(0u, 1u),
    );
    let corner = corners[k % 6u];
    let u = f32(quad + corner.x) / f32(BODY_SEGMENTS);
    let h = 0.5 * height * bodyHeight(u);
    let x = u - 0.5;
    // Strip 0 is the back, 1 the belly, and 2 the body across, from side to side.
    if (strip == 0u) {
      return vec3f(x, f32(corner.y) * h, 0.0);
    }
    if (strip == 1u) {
      return vec3f(x, -f32(corner.y) * h, 0.0);
    }
    return vec3f(x, 0.0, (2.0 * f32(corner.y) - 1.0) * WIDTH * h);
  }
  var fork = array(
    vec2f(0.0, 0.0), vec2f(-1.0, 1.0), vec2f(-0.7, 0.0),
    vec2f(0.0, 0.0), vec2f(-0.7, 0.0), vec2f(-1.0, -1.0),
  );
  let p = fork[v % 6u];
  return vec3f(-0.5 + tail * p.x, 0.5 * tail * p.y, 0.0);
}

fn fishVertex(i: u32, v: u32) -> VertexOutput {
  let f = fish(i);
  let t = params.t;
  let position = fishPosition(f, t);
  let toward = position - fishPosition(f, t - 0.01);
  let forward = select(vec3f(1.0, 0.0, 0.0), normalize(toward), dot(toward, toward) > 1e-12);
  let level = normalize(cross(vec3f(0.0, 1.0, 0.0), forward) + vec3f(0.0, 0.0, 1e-4));
  let roll = ROLL * sin(f.wobbleCycles.y * TAU * t / LOOP_BEATS + f.phase.z + 1.0);
  let side = cos(roll) * level + sin(roll) * cross(forward, level);
  let up = cross(forward, side);
  let isOdd = i == ODD_FISH;
  let local = fishPoint(v, select(FISH_HEIGHT, ODD_HEIGHT, isOdd), select(TAIL, ODD_TAIL, isOdd));
  let size = FISH_LENGTH * select(1.0, ODD_SIZE, isOdd);
  let world = position + size * (local.x * forward + local.y * up + local.z * side);

  // The body across shows its belly from below.
  let strip = v / (BODY_SEGMENTS * 6u);
  let isBelly = strip == 1u || (strip == 2u && position.y > 0.0);
  // The side of the fish glints when it is near the angle that reflects GLINT_LIGHT to the camera.
  let halfway = normalize(normalize(GLINT_LIGHT) - normalize(position));
  let facing = abs(dot(side, halfway));
  let glint = select(smoothstep(GLINT_START, GLINT_END, facing), 0.0, strip == 2u);
  let back = select(BACK, ODD_BACK, isOdd);
  let belly = select(BELLY, ODD_BELLY, isOdd);
  return vertex(world, mix(rgb(select(back, belly, isBelly)), rgb(GLINT), glint), 1.0);
}

fn planktonVertex(i: u32, v: u32) -> VertexOutput {
  let t = params.t;
  let a = TAU * t / LOOP_BEATS;
  let start = vec3f(random(i, 10u), random(i, 11u), random(i, 12u));
  let rising = vec3f(start.x, fract(start.y + t / LOOP_BEATS), start.z);
  let sway = PLANKTON_SWAY * sin(a * (1.0 + floor(3.0 * random(i, 13u))) + TAU * random(i, 14u));
  let center = mix(PLANKTON_MIN, PLANKTON_MAX, rising) + vec3f(sway, 0.0, 0.0);

  let beat = u32(floor(t)) % u32(LOOP_BEATS);
  let since = fract(t);
  let fade = smoothstep(0.0, 0.05, since) * (1.0 - smoothstep(0.1, GLOW_BEATS, since));
  let glow = select(0.0, fade, random(i, 100u + beat) < GLOW_FRACTION);

  let size = mix(MIN_PLANKTON, MAX_PLANKTON, random(i, 15u)) * mix(1.0, GLOW_GROWTH, glow);
  let k = v % 3u;
  let side = v / 3u + k - 1u;
  let offset = select(0.5 * size * direction(f32(side) / f32(PLANKTON_SIDES)), vec2f(0.0), k == 0u);
  let opacity = mix(PLANKTON_OPACITY, 1.0, glow);
  return vertex(center + vec3f(offset, 0.0), rgb(PLANKTON_COLOR), opacity);
}

fn backgroundVertex(v: u32) -> VertexOutput {
  var corners = array(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0),
  );
  var output: VertexOutput;
  output.position = vec4f(corners[v], 0.9999, 1.0);
  output.isBackground = 1u;
  return output;
}

@vertex fn vs(@builtin(vertex_index) v: u32) -> VertexOutput {
  if (v < FISHES_VERTICES) {
    return fishVertex(v / FISH_VERTICES, v % FISH_VERTICES);
  }
  let w = v - FISHES_VERTICES;
  if (w < PLANKTON_VERTICES) {
    return planktonVertex(w / (PLANKTON_SIDES * 3u), w % (PLANKTON_SIDES * 3u));
  }
  return backgroundVertex(w - PLANKTON_VERTICES);
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  let water = mix(rgb(WATER_TOP), rgb(WATER_BOTTOM), input.position.y / 1080.0);
  if (input.isBackground == 1u) {
    return vec4f(water, 1.0);
  }
  let fog = smoothstep(FOG_START, FOG_END, input.depth);
  let c = mix(water, input.color, input.opacity);
  return vec4f(mix(c, water, fog), 1.0);
}
`;

/**
 * A school of a few hundred small fish in the open blue water, which moves around the screen as a
 * whole, stretching and squeezing, with plankton drifting up around it. On each beat, some of the
 * plankton at random glow and fade back. The macro is how widely the fish spread.
 */
export const fishSchool: VideoProgram = triangleMeshProgram({
  id: "fish-school",
  name: "fishSchool",
  loopBeats: LOOP_BEATS,
  wgsl: FISH_SCHOOL_WGSL,
  vertexCount: FISH * FISH_VERTICES + PLANKTON * PLANKTON_SIDES * 3 + BACKGROUND_VERTICES,
});
