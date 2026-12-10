import type { VideoProgram } from "../video-program.ts";
import { triangleMeshProgram } from "./helpers/triangle-mesh.ts";

const LOOP_BEATS = 16;

// Each part is a tube made of a grid of RINGS along it by SEGMENTS around it.
const RINGS = 16;
const SEGMENTS = 16;
const PART_VERTICES = RINGS * SEGMENTS * 6;

// The instances are the pieces of the body, the spines, the legs, the claws, the tentacles, and
// the room behind them, in this order.
const BODY_PIECES = 8;
const PAIRS = 7;
const TENTACLE_PAIRS = 3;
const SPINES = BODY_PIECES;
const LEGS = SPINES + PAIRS * 2;
const CLAWS = LEGS + PAIRS * 2;
const TENTACLES = CLAWS + PAIRS * 2 * 2;
const ROOM = TENTACLES + TENTACLE_PAIRS * 2;

const HALLUCIGENIA_WGSL = /* wgsl */ `
const TAU = 6.28318531;
const PI = 3.14159265;

const WHITE = vec3f(1.0, 1.0, 1.0);
const INK = vec3f(0.08, 0.06, 0.08);
const FLOOR = vec3f(0.87, 0.87, 0.88);
const CEILING = vec3f(0.8, 0.8, 0.81);
const PANEL_OFF = vec3f(0.85, 0.85, 0.86);
const HAZE = vec3f(0.92, 0.92, 0.93);
const BODY_LIGHT = vec3f(1.0, 0.84, 0.9);
const BODY = vec3f(0.97, 0.64, 0.76);
const BODY_DARK = vec3f(0.97, 0.6, 0.5);
const BODY_DEEP = vec3f(0.88, 0.42, 0.3);

const LOOP_BEATS = ${LOOP_BEATS}.0;
const RINGS = ${RINGS}u;
const SEGMENTS = ${SEGMENTS}u;
const BODY_PIECES = ${BODY_PIECES}u;
const PAIRS = ${PAIRS}u;
const SPINES = ${SPINES}u;
const LEGS = ${LEGS}u;
const CLAWS = ${CLAWS}u;
const TENTACLES = ${TENTACLES}u;
const ROOM = ${ROOM}u;

// The camera is DISTANCE in front of the middle of the room, and looks into it with a vertical
// field of view of FOV radians.
const ASPECT = ${1920 / 1080};
const DISTANCE = 4.4;
const FOV = 0.7;
const NEAR = 0.1;
const FAR = 30.0;

// The floor and the ceiling are ROOM_HALF below and above the middle of the room. The ceiling has
// panels of lights of PANEL_SIZE every PANEL_CELL, which the floor reflects by REFLECTION. The
// floor has a grid of GRID_CELL with lines of GRID_PX px, darker by GRID_DARKEN. They fade into the
// haze over FADE beyond FADE_FROM away from the camera.
const ROOM_HALF = 3.0;
const PANEL_CELL = vec2f(2.5, 2.5);
const PANEL_SIZE = vec2f(1.4, 0.7);
const REFLECTION = 0.6;
const GRID_CELL = 1.0;
const GRID_PX = 0.5;
const GRID_DARKEN = 0.8;
const FADE = 0.12;
const FADE_FROM = 8.0;

// The lights flicker for FLICKER_BEATS before every FLICKER_EVERY beats, switching FLICKERS times
// a beat, and are off by the chance OFF each time. The room darkens to ROOM_DIM with them off, and
// the hallucigenia to BODY_DIM.
const FLICKER_EVERY = 8.0;
const FLICKER_BEATS = 1.0;
const FLICKERS = 12.0;
const OFF = 0.45;
const ROOM_DIM = 0.55;
const BODY_DIM = 0.7;

// The body goes from its rear at s = 0 to its head at s = 1, LENGTH long, and tumbles around PIVOT
// of its length in the middle of the room. It is TRUNK_RADIUS thick up to NECK_FROM, NECK_RADIUS
// thick from NECK_TO, and swells to HEAD_RADIUS from HEAD_FROM. Its ends are rounded over REAR_CAP
// and HEAD_CAP of its length. Its rear curls down by REAR_CURL toward s = 0 from REAR_TO, and its
// head droops by HEAD_DROOP from DROOP_FROM.
const LENGTH = 4.0;
const PIVOT = 0.45;
const TRUNK_RADIUS = 0.11;
const NECK_RADIUS = 0.06;
const HEAD_RADIUS = 0.085;
const NECK_FROM = 0.52;
const NECK_TO = 0.64;
const HEAD_FROM = 0.9;
const REAR_CAP = 0.03;
const HEAD_CAP = 0.045;
const REAR_CURL = 0.3;
const REAR_TO = 0.12;
const HEAD_DROOP = 0.15;
const DROOP_FROM = 0.82;
// The body waves up and down from MIN_WAVE with the macro at 0 to MAX_WAVE with the macro at 1,
// in WAVES waves along it that go back WAVE_CYCLES times a loop, and sideways by SIDEWAYS of that.
const MIN_WAVE = 0.05;
const MAX_WAVE = 0.2;
const WAVES = 1.2;
const WAVE_CYCLES = 5.0;
const SIDEWAYS = 0.6;
// The body has rings every 1 / RING_COUNT of its length between RINGS_FROM and RINGS_TO, RING_PX
// px wide and darker by RING_DARKEN. The head has a pair of eyes of EYE_RADIUS at EYE_S, EYE_ANGLE
// radians from its top.
const RING_COUNT = 60.0;
const RINGS_FROM = 0.03;
const RINGS_TO = 0.9;
const RING_PX = 1.5;
const RING_DARKEN = 0.85;
const EYE_S = 0.96;
const EYE_ANGLE = 0.6;
const EYE_RADIUS = 0.022;

// The pairs of spines and legs are at PAIR_FROM + PAIR_STEP * i along the body, the two of a pair
// SPREAD radians apart.
const PAIR_FROM = 0.1;
const PAIR_STEP = 0.07;
const SPINE_SPREAD = 0.3;
const LEG_SPREAD = 0.35;
// Spines are SPINE_LENGTHS long and SPINE_RADIUS thick at their roots. They lean back by
// SPINE_LEAN radians and curve back by SPINE_CURVE.
const SPINE_LENGTHS = array(0.78, 0.86, 0.9, 0.9, 0.88, 0.84, 0.78);
const SPINE_RADIUS = 0.04;
const SPINE_LEAN = 0.4;
const SPINE_CURVE = 0.15;
// Legs are LEG_LENGTH long and thin from LEG_ROOT to LEG_TIP. They swing back and forth by STRIDE
// radians WALK_CYCLES times a loop, a pair after another by PAIR_DELAY of a cycle and the two of a
// pair half a cycle apart, and spread out by up to LIFT radians as they swing forward. They curve
// forward by LEG_CURVE, and have two claws at their tips, CLAW_LENGTH long, CLAW_RADIUS thick at
// their roots and CLAW_APART apart, bent forward by CLAW_BEND radians.
const LEG_LENGTH = 0.45;
const LEG_ROOT = 0.05;
const LEG_TIP = 0.024;
const STRIDE = 0.45;
const WALK_CYCLES = 12.0;
const PAIR_DELAY = 0.12;
const LIFT = 0.3;
const LEG_CURVE = 0.12;
const CLAW_LENGTH = 0.07;
const CLAW_RADIUS = 0.013;
const CLAW_APART = 0.012;
const CLAW_BEND = 1.1;
// Tentacles hang from the neck at TENTACLE_S, TENTACLE_LENGTH long and thinning from
// TENTACLE_ROOT to TENTACLE_TIP, leaning forward by TENTACLE_LEAN. They sway by TENTACLE_SWAY
// TENTACLE_CYCLES times a loop.
const TENTACLE_S = array(0.63, 0.7, 0.77);
const TENTACLE_LENGTH = 0.38;
const TENTACLE_ROOT = 0.018;
const TENTACLE_TIP = 0.006;
const TENTACLE_LEAN = 0.4;
const TENTACLE_SWAY = 0.3;
const TENTACLE_CYCLES = 7.0;
// The tips of appendages are rounded over TIP of their length.
const TIP = 0.15;

// The light comes from LIGHT, from the ceiling. The body is in four shades, which change at the
// cosines SHADES of the angle between the surface and the light.
const LIGHT = vec3f(0.0, 1.0, 0.0);
const SHADES = vec3f(0.35, -0.25, -0.65);

const KIND_BODY = 0u;
const KIND_CLAW = 1u;
const KIND_OTHER = 2u;
const KIND_ROOM = 3u;

struct Params {
  t: f32,
  wave: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) normal: vec3f,
  // On the body, how far along it, and the cosine and sine of the angle around it from its top.
  @location(1) surface: vec3f,
  @location(2) @interpolate(flat) kind: u32,
}

struct Frame {
  center: vec3f,
  along: vec3f,
  up: vec3f,
  side: vec3f,
}

struct Surface {
  position: vec3f,
  normal: vec3f,
}

fn hash(n: u32) -> u32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (x >> 22u) ^ x;
}

// 1 when the lights are on at t, and 0 when off.
fn lights(t: f32) -> f32 {
  let before = FLICKER_EVERY - (t % FLICKER_EVERY);
  let off = f32(hash(u32(floor(t * FLICKERS))) & 0xffu) / 256.0 < OFF;
  return select(1.0, 0.0, before <= FLICKER_BEATS && before > 1.0 / FLICKERS && off);
}

fn middle(s: f32, t: f32) -> vec3f {
  let rear = 1.0 - smoothstep(0.0, REAR_TO, s);
  let nose = smoothstep(DROOP_FROM, 1.0, s);
  let wave = mix(MIN_WAVE, MAX_WAVE, params.wave);
  let phase = TAU * (s * WAVES - WAVE_CYCLES * t / LOOP_BEATS);
  return vec3f(
    (s - PIVOT) * LENGTH,
    wave * sin(phase) - REAR_CURL * rear * rear - HEAD_DROOP * nose * nose,
    wave * SIDEWAYS * sin(0.7 * phase + 1.3),
  );
}

fn frame(s: f32, t: f32) -> Frame {
  let along = normalize(middle(s + 0.005, t) - middle(s - 0.005, t));
  let up = normalize(vec3f(0.0, 1.0, 0.0) - along * along.y);
  return Frame(middle(s, t), along, up, cross(along, up));
}

fn bodyRadius(s: f32) -> f32 {
  var r = mix(TRUNK_RADIUS, NECK_RADIUS, smoothstep(NECK_FROM, NECK_TO, s));
  r = mix(r, HEAD_RADIUS, smoothstep(HEAD_FROM, HEAD_FROM + 0.04, s));
  let rear = 1.0 - clamp(s / REAR_CAP, 0.0, 1.0);
  let head = 1.0 - clamp((1.0 - s) / HEAD_CAP, 0.0, 1.0);
  return r * sqrt(1.0 - rear * rear) * sqrt(1.0 - head * head);
}

// A point on a tube from root toward direction, curving by curve, that thins from r0 to r1, at u
// along it and theta around it from a side that is perpendicular to across.
fn tube(
  root: vec3f, direction: vec3f, curve: vec3f, len: f32, r0: f32, r1: f32,
  across: vec3f, u: f32, theta: f32,
) -> Surface {
  let center = root + len * (direction * u + curve * u * u);
  let tangent = normalize(direction + 2.0 * curve * u);
  let n1 = normalize(cross(tangent, across));
  let n2 = cross(tangent, n1);
  let tip = max(u - (1.0 - TIP), 0.0) / TIP;
  let r = mix(r0, r1, u) * sqrt(1.0 - tip * tip);
  let normal = cos(theta) * n1 + sin(theta) * n2;
  return Surface(center + r * normal, normal);
}

// How far the leg swings forward, and how far it spreads out.
fn legPose(pair: u32, side: f32, t: f32) -> vec2f {
  let phase = TAU * (WALK_CYCLES * t / LOOP_BEATS + PAIR_DELAY * f32(pair)) + PI * step(0.0, side);
  return vec2f(STRIDE * sin(phase), LIFT * max(cos(phase), 0.0));
}

fn legDirection(f: Frame, side: f32, pose: vec2f) -> vec3f {
  let spread = LEG_SPREAD / 2.0 + pose.y;
  let down = -f.up * cos(spread) + side * f.side * sin(spread);
  return down * cos(pose.x) + f.along * sin(pose.x);
}

fn rotateX(p: vec3f, a: f32) -> vec3f {
  return vec3f(p.x, cos(a) * p.y - sin(a) * p.z, sin(a) * p.y + cos(a) * p.z);
}

fn rotateY(p: vec3f, a: f32) -> vec3f {
  return vec3f(cos(a) * p.x + sin(a) * p.z, p.y, cos(a) * p.z - sin(a) * p.x);
}

fn rotateZ(p: vec3f, a: f32) -> vec3f {
  return vec3f(cos(a) * p.x - sin(a) * p.y, sin(a) * p.x + cos(a) * p.y, p.z);
}

// The hallucigenia turns around the vertical once a loop and around itself once a loop, wobbling,
// and then all of it is tilted by TILT radians on the screen.
const TILT = 0.52;

fn tumble(p: vec3f, t: f32) -> vec3f {
  let u = TAU * t / LOOP_BEATS;
  let yaw = u + 0.2 * sin(2.0 * u + 0.7);
  let pitch = 0.15 * sin(3.0 * u + 1.3);
  let roll = u + 0.25 * sin(2.0 * u + 2.1);
  return rotateZ(rotateY(rotateZ(rotateX(p, roll), pitch), yaw), TILT);
}

// How much of the ceiling at p is covered by a panel, where px is how far p moves across a pixel.
fn panelAt(p: vec2f, px: vec2f) -> f32 {
  let panels = abs(fract(p / PANEL_CELL) * PANEL_CELL - PANEL_CELL / 2.0) - PANEL_SIZE / 2.0;
  return clamp(0.5 - max(panels.x / px.x, panels.y / px.y), 0.0, 1.0);
}

fn project(p: vec3f) -> vec4f {
  let depth = p.z + DISTANCE;
  let focal = 1.0 / tan(0.5 * FOV);
  return vec4f(p.x * focal / ASPECT, p.y * focal, (depth - NEAR) * FAR / (FAR - NEAR), depth);
}

const QUAD = array(
  vec2u(0u, 0u), vec2u(1u, 0u), vec2u(1u, 1u), vec2u(0u, 0u), vec2u(1u, 1u), vec2u(0u, 1u),
);

const SCREEN = array(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));

@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VertexOutput {
  var output: VertexOutput;
  if (i == ROOM) {
    output.kind = KIND_ROOM;
    output.position = select(
      vec4f(0.0, 0.0, 2.0, 1.0),
      vec4f(SCREEN[min(v, 2u)], 0.9999, 1.0),
      v < 3u,
    );
    return output;
  }

  let t = params.t;
  let quad = v / 6u;
  let corner = QUAD[v % 6u];
  let u = f32(quad / SEGMENTS + corner.y) / f32(RINGS);
  let theta = TAU * f32(quad % SEGMENTS + corner.x) / f32(SEGMENTS);
  // For a spine or a leg, which pair it is in and which side of the pair it is on.
  let k = i - SPINES;
  let pair = (k % (PAIRS * 2u)) / 2u;
  let side = f32(k % 2u) * 2.0 - 1.0;
  let at = PAIR_FROM + PAIR_STEP * f32(pair);

  var surface: Surface;
  output.kind = KIND_OTHER;
  if (i < SPINES) {
    let s = (f32(i) + u) / f32(BODY_PIECES);
    let f = frame(s, t);
    let normal = cos(theta) * f.up + sin(theta) * f.side;
    surface = Surface(f.center + bodyRadius(s) * normal, normal);
    output.kind = KIND_BODY;
    output.surface = vec3f(s, cos(theta), sin(theta));
  } else if (i < LEGS) {
    let f = frame(at, t);
    let up = f.up * cos(SPINE_SPREAD / 2.0) + side * f.side * sin(SPINE_SPREAD / 2.0);
    let direction = up * cos(SPINE_LEAN) - f.along * sin(SPINE_LEAN);
    let root = f.center + bodyRadius(at) * 0.5 * up;
    surface = tube(
      root, direction, -f.along * SPINE_CURVE, SPINE_LENGTHS[pair], SPINE_RADIUS, 0.0,
      f.along, u, theta,
    );
  } else if (i < CLAWS) {
    let f = frame(at, t);
    let direction = legDirection(f, side, legPose(pair, side, t));
    let root = f.center + bodyRadius(at) * 0.5 * direction;
    surface = tube(
      root, direction, f.along * LEG_CURVE, LEG_LENGTH, LEG_ROOT, LEG_TIP, f.side, u, theta,
    );
  } else if (i < TENTACLES) {
    let leg = (i - CLAWS) / 2u;
    let claw = f32((i - CLAWS) % 2u) * 2.0 - 1.0;
    let legPair = leg / 2u;
    let legSide = f32(leg % 2u) * 2.0 - 1.0;
    let legAt = PAIR_FROM + PAIR_STEP * f32(legPair);
    let f = frame(legAt, t);
    let direction = legDirection(f, legSide, legPose(legPair, legSide, t));
    let curve = f.along * LEG_CURVE;
    let root = f.center + bodyRadius(legAt) * 0.5 * direction
      + LEG_LENGTH * 0.95 * (direction + curve * 0.95) + claw * CLAW_APART * f.side;
    let tipward = normalize(direction + 2.0 * curve);
    let clawward = normalize(tipward * cos(CLAW_BEND) + f.along * sin(CLAW_BEND));
    surface = tube(
      root, clawward, tipward * 0.3, CLAW_LENGTH, CLAW_RADIUS, 0.0, f.side, u, theta,
    );
    output.kind = KIND_CLAW;
  } else {
    let n = i - TENTACLES;
    let s = TENTACLE_S[n / 2u];
    let f = frame(s, t);
    let tentacleSide = f32(n % 2u) * 2.0 - 1.0;
    let down = -f.up * cos(LEG_SPREAD / 2.0) + tentacleSide * f.side * sin(LEG_SPREAD / 2.0);
    let direction = normalize(down + f.along * TENTACLE_LEAN);
    let sway = sin(TAU * (TENTACLE_CYCLES * t / LOOP_BEATS + 0.2 * f32(n)));
    let root = f.center + bodyRadius(s) * 0.5 * down;
    surface = tube(
      root, direction, f.along * TENTACLE_SWAY * sway, TENTACLE_LENGTH, TENTACLE_ROOT,
      TENTACLE_TIP, f.side, u, theta,
    );
  }

  output.position = project(tumble(surface.position, t));
  output.normal = tumble(surface.normal, t);
  return output;
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  let t = params.t;
  let on = lights(t);

  // The floor below the horizon and the ceiling above it, hit at hit by the ray through the pixel
  // at the distance far along it. The ray reflected on the floor hits the ceiling at mirrored, at
  // the distance 3 * far along it in all, since it goes up twice as high as it came down.
  let ndc = vec2f(input.position.x / 960.0 - 1.0, 1.0 - input.position.y / 540.0);
  let ray = vec3f(vec2f(ndc.x * ASPECT, ndc.y) * tan(0.5 * FOV), 1.0);
  let far = ROOM_HALF / max(abs(ray.y), 1e-4);
  let hit = vec2f(far * ray.x, far - DISTANCE);
  let mirrored = vec2f(3.0 * far * ray.x, 3.0 * far - DISTANCE);
  let px = max(fwidth(hit), vec2f(1e-6));
  let mirroredPx = max(fwidth(mirrored), vec2f(1e-6));
  let fade = exp(-max(far - FADE_FROM, 0.0) * FADE);
  let cells = abs(fract(hit / GRID_CELL + 0.5) - 0.5) * GRID_CELL / px;
  let grid = clamp(GRID_PX / 2.0 + 0.5 - min(cells.x, cells.y), 0.0, 1.0);
  let ceiling = mix(CEILING, mix(PANEL_OFF, WHITE, on), panelAt(hit, px));
  let reflected = panelAt(mirrored, mirroredPx) * on * REFLECTION;
  let ground = mix(FLOOR, WHITE, reflected) * mix(1.0, GRID_DARKEN, grid);
  let room = mix(HAZE, select(ceiling, ground, ray.y < 0.0), fade) * mix(ROOM_DIM, 1.0, on);

  let light = dot(normalize(input.normal), normalize(LIGHT));
  let lightPx = max(fwidth(light), 1e-4);
  var c = BODY_DEEP;
  c = mix(c, BODY_DARK, clamp(0.5 + (light - SHADES.z) / lightPx, 0.0, 1.0));
  c = mix(c, BODY, clamp(0.5 + (light - SHADES.y) / lightPx, 0.0, 1.0));
  c = mix(c, BODY_LIGHT, clamp(0.5 + (light - SHADES.x) / lightPx, 0.0, 1.0));

  let s = input.surface.x;
  let rings = abs(fract(s * RING_COUNT + 0.5) - 0.5) / max(fwidth(s * RING_COUNT), 1e-6);
  let ring = clamp(RING_PX / 2.0 + 0.5 - rings, 0.0, 1.0) * step(RINGS_FROM, s) * step(s, RINGS_TO);
  let angle = abs(atan2(input.surface.z, input.surface.y));
  let eye = length(vec2f((s - EYE_S) * LENGTH, (angle - EYE_ANGLE) * HEAD_RADIUS)) - EYE_RADIUS;
  let eyes = clamp(0.5 - eye / max(fwidth(eye), 1e-6), 0.0, 1.0);
  let body = mix(mix(c, c * RING_DARKEN, ring), INK, eyes);

  c = select(c, body, input.kind == KIND_BODY);
  c = select(c, BODY_DEEP, input.kind == KIND_CLAW);
  c *= mix(BODY_DIM, 1.0, on);
  return vec4f(select(c, room, input.kind == KIND_ROOM), 1.0);
}
`;

/**
 * A hallucigenia, an animal of the Cambrian period with pairs of spines on its back and clawed legs
 * below, in pink with orange shadows, floating in the middle of an endless pale room with panels of
 * lights on its ceiling, which its glossy floor reflects. It keeps walking its legs in place and
 * waving its body as it tumbles around, regardless of the beats. Every 8 beats, the lights flicker.
 * The macro is how much its body waves.
 */
export const hallucigenia: VideoProgram = triangleMeshProgram({
  id: "hallucigenia",
  name: "hallucigenia",
  loopBeats: LOOP_BEATS,
  wgsl: HALLUCIGENIA_WGSL,
  vertexCount: PART_VERTICES,
  instanceCount: ROOM + 1,
});
