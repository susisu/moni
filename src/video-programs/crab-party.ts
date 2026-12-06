import type { VideoProgram } from "../video-program.ts";
import { triangleMeshProgram } from "./helpers/triangle-mesh.ts";

const LOOP_BEATS = 16;
const CRAB_VERTICES = 264;
const BACKGROUND_VERTICES = 6;

// The world is in m, with x to the right, y up, and z ahead. The sand is at y = 0, and the camera
// is CAMERA_HEIGHT m above the origin and looks down by PITCH rad, with a vertical field of view of
// FOV rad.
const ASPECT = 1920 / 1080;
const CAMERA_HEIGHT = 5;
const PITCH = 1;
const FOV = 0.8;

type Vec2 = readonly [number, number];
type Vec4 = readonly [number, number, number, number];

function hash(n: number): number {
  const x = (Math.imul(n, 747796405) + 2891336453) >>> 0;
  const y = Math.imul(((x >>> ((x >>> 28) + 4)) ^ x) >>> 0, 277803737) >>> 0;
  return ((y >>> 22) ^ y) >>> 0;
}

/** A pseudo-random value in [0, 1) for a pair of numbers. */
function random(n: number, seed: number): number {
  return hash((n + hash(seed)) >>> 0) / 4294967296;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** A WGSL float literal, so that a whole number does not become an integer in WGSL. */
function wgslFloat(x: number): string {
  return Number.isInteger(x) ? x.toFixed(1) : String(x);
}

function wgslVec4Array(values: readonly Vec4[]): string {
  const items = values.map((v) => `vec4f(${v.map((x) => x.toFixed(4)).join(", ")})`);
  return `array<vec4f, ${values.length}>(${items.join(", ")})`;
}

// The places of the crabs are fixed, so they are made here once. A crab is placed from NEAR_PLACE
// to FAR_PLACE m ahead, within the width of the screen at that distance, faces the point FACING on
// the sand in front of the screen, turned by up to MAX_YAW rad. Of the places tried, CENTERED of
// them are around the middle of the screen in a normal distribution of CENTER_SPREAD m along x and
// z, and the others are anywhere, so that the crabs crowd in the middle. A place is kept only if
// the crab never runs into the ones kept before it, as long as there are fewer than MAX_CRABS. A
// crab is CRAB_WIDTH m wide and CRAB_DEPTH m deep on each side, with its legs and claws.
//
// So that the crabs crowd more in the middle and are fewer toward the edges of the screen, a crab
// walks sideways within MIN_WALK to CENTER_WALK m from its place in the middle and MIN_WALK to
// MAX_WALK m at the edges, and keeps up to EDGE_GAP m more away from the others at the edges. Both
// change by the square of how far it is from the middle, which is 1 at the middle of each edge.
const NEAR_PLACE = 1.3;
const FAR_PLACE = 6.8;
const FACING: Vec2 = [0, -2];
const MAX_YAW = 0.3;
const MIN_WALK = 0.05;
const CENTER_WALK = 0.15;
const MAX_WALK = 0.7;
const CENTERED = 0.8;
const CENTER_SPREAD: Vec2 = [2.2, 1.4];
const MAX_CRABS = 40;
const PLACE_TRIES = 3000;
const CRAB_WIDTH = 0.55;
const CRAB_DEPTH = 0.3;
const EDGE_GAP = 0.3;

/** How far the screen reaches to each side on the sand at z m ahead. */
function halfWidth(z: number): number {
  return (z * Math.cos(PITCH) + CAMERA_HEIGHT * Math.sin(PITCH)) * Math.tan(FOV / 2) * ASPECT;
}

/** A random point on the sand within the screen, from two random values in [0, 1). */
function anywhere(u: number, v: number): Vec2 {
  const z = lerp(NEAR_PLACE, FAR_PLACE, v);
  return [halfWidth(z) * (2 * u - 1), z];
}

/**
 * A random point around the middle of the screen in a normal distribution, from two random values
 * in [0, 1).
 */
function aroundCenter(u: number, v: number): Vec2 {
  const r = Math.sqrt(-2 * Math.log(1 - u));
  return [
    CENTER_SPREAD[0] * r * Math.cos(2 * Math.PI * v),
    CAMERA_HEIGHT / Math.tan(PITCH) + CENTER_SPREAD[1] * r * Math.sin(2 * Math.PI * v),
  ];
}

/** The distance from the point p to the segment from a to b. */
function pointSegmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const ab: Vec2 = [b[0] - a[0], b[1] - a[1]];
  const ap: Vec2 = [p[0] - a[0], p[1] - a[1]];
  const s = Math.min(Math.max((ap[0] * ab[0] + ap[1] * ab[1]) / (ab[0] ** 2 + ab[1] ** 2), 0), 1);
  return Math.hypot(ap[0] - s * ab[0], ap[1] - s * ab[1]);
}

/**
 * The distance between two segments that do not cross. Two walks short enough to keep crabs apart
 * cannot cross without an end of one being closer to the other than the crabs are wide.
 */
function segmentDistance(a: readonly [Vec2, Vec2], b: readonly [Vec2, Vec2]): number {
  return Math.min(
    pointSegmentDistance(a[0], b[0], b[1]),
    pointSegmentDistance(a[1], b[0], b[1]),
    pointSegmentDistance(b[0], a[0], a[1]),
    pointSegmentDistance(b[1], a[0], a[1]),
  );
}

/**
 * The segment that the center of a crab at place moves along, with z stretched so that a crab is
 * as deep as it is wide. Two crabs run into each other only if their segments are closer than
 * twice the width.
 */
function walkSegment(place: Vec4): readonly [Vec2, Vec2] {
  const [x, z, yaw, walk] = place;
  const stretch = CRAB_WIDTH / CRAB_DEPTH;
  const dx = walk * Math.cos(yaw);
  const dz = walk * Math.sin(yaw) * stretch;
  return [
    [x - dx, z * stretch - dz],
    [x + dx, z * stretch + dz],
  ];
}

function isOnScreen([x, z]: Vec2): boolean {
  return z >= NEAR_PLACE && z <= FAR_PLACE && Math.abs(x) <= halfWidth(z);
}

/** The square of how far a point on the sand is from the middle of the screen, up to 1. */
function fromCenter([x, z]: Vec2): number {
  const depth = z * Math.cos(PITCH) + CAMERA_HEIGHT * Math.sin(PITCH);
  const up = z * Math.sin(PITCH) - CAMERA_HEIGHT * Math.cos(PITCH);
  const across = x / halfWidth(z);
  const along = up / (depth * Math.tan(FOV / 2));
  return Math.min(across ** 2 + along ** 2, 1);
}

/** How much more a crab at place keeps away from the others than its size. */
function edgeGap([x, z]: Vec4): number {
  return EDGE_GAP * fromCenter([x, z]);
}

// The x and z of the place, the yaw, and how far it walks of each crab. A crab with a yaw of 0
// faces straight toward the camera.
const PLACES = Array.from({ length: PLACE_TRIES }, (_, i): Vec4 | undefined => {
  const point =
    random(i, 2) < CENTERED
      ? aroundCenter(random(i, 4), random(i, 5))
      : anywhere(random(i, 4), random(i, 5));
  if (!isOnScreen(point)) {
    return undefined;
  }
  const [x, z] = point;
  return [
    x,
    z,
    Math.atan2(FACING[0] - x, z - FACING[1]) + MAX_YAW * (2 * random(i, 6) - 1),
    lerp(MIN_WALK, lerp(CENTER_WALK, MAX_WALK, fromCenter(point)), random(i, 7)),
  ];
}).reduce<readonly Vec4[]>((kept, place) => {
  if (place === undefined || kept.length >= MAX_CRABS) {
    return kept;
  }
  const segment = walkSegment(place);
  const isClear = kept.every(
    (other) =>
      segmentDistance(segment, walkSegment(other))
      >= 2 * CRAB_WIDTH + edgeGap(place) + edgeGap(other),
  );
  return isClear ? [...kept, place] : kept;
}, []);

const CRAB_PARTY_WGSL = /* wgsl */ `
const TAU = 6.28318531;
const PI = 3.14159265;

const ASPECT = ${wgslFloat(ASPECT)};
const LOOP_BEATS = ${LOOP_BEATS}.0;
const CRABS = ${PLACES.length}u;
const CRAB_VERTICES = ${CRAB_VERTICES}u;
const CRABS_VERTICES = CRABS * CRAB_VERTICES;
const PLACES = ${wgslVec4Array(PLACES)};
const NEAR_PLACE = ${wgslFloat(NEAR_PLACE)};
const FAR_PLACE = ${wgslFloat(FAR_PLACE)};

const SAND = 0xe6d2a6u;
const SHADOW = 0xcfb98cu;
const SHELL = 0xd9442fu;
const LIMB = 0xa82c1fu;
const EYE = 0xffffffu;
// DULL of the crabs have the duller colors DULL_SHELL and DULL_LIMB.
const DULL = 0.2;
const DULL_SHELL = 0xa8675au;
const DULL_LIMB = 0x7d463cu;

const CAMERA = vec3f(0.0, ${wgslFloat(CAMERA_HEIGHT)}, 0.0);
const PITCH = ${wgslFloat(PITCH)};
const FOV = ${wgslFloat(FOV)};
const NEAR = 0.5;
const FAR = 30.0;

// A place has a crab with a probability from MIN_CRABS with the macro = 0 to 1 with the macro = 1.
const MIN_CRABS = 0.2;

// A crab dashes sideways and stops, MIN_DASHES to MAX_DASHES times in a loop. Each dash goes to a
// random point within how far it walks from its place, at SPEED m per beat, speeding up and slowing
// down in RAMP of its time at each end, and takes up to MAX_DASH of the time until the next one.
// Its legs go around a step for each STRIDE m that it walks, by STEP m to the sides and LIFT m up.
const MIN_DASHES = 4.0;
const MAX_DASHES = 8.0;
const SPEED = 1.2;
const RAMP = 0.2;
const MAX_DASH = 0.8;
const STRIDE = 0.3;
const STEP = 0.06;
const LIFT = 0.05;

// A crab has a big claw on the side BIG_SIDE, as in clawVertex, and a small one on the other. It
// opens its big claw to the side in RAISE_OPEN beats and raises it until RAISE_UP beats, holds it
// until RAISE_HOLD beats, and lowers it straight until RAISE_DOWN beats, so that the claw is fully
// up on each beat shifted by a delay. The delay goes by WAVE_DELAY beats from the nearest places to
// the farthest, so that the crabs raise their claws in a wave from near to far, plus a random delay
// by up to MAX_JITTER beats for each crab. Both are centered on the beat, so that the crabs are up
// around the beat, some before it and some after it.
const BIG_SIDE = 1u;
const WAVE_DELAY = 0.15;
const MAX_JITTER = 0.15;
const RAISE_OPEN = 0.06;
const RAISE_UP = 0.12;
const RAISE_HOLD = 0.22;
const RAISE_DOWN = 0.39;
// The arm of the big claw is BIG_ARM times as long and thick as that of a small one, and its hand
// is BIG_HAND times as large. The pincers are open by PINCER_OPEN rad, and the big one opens up to
// RAISED_OPEN rad as it is raised.
const BIG_ARM = 1.3;
const BIG_HAND = 1.8;
const PINCER_OPEN = 0.25;
const RAISED_OPEN = 0.9;
// As the big claw is raised, the body rises by up to BODY_LIFT m and leans by up to BODY_TILT rad
// with the side of the big claw up, while the tips of the legs stay on the sand.
const BODY_LIFT = 0.04;
const BODY_TILT = 0.12;

// In the coordinates of a crab, x is to its side along which it walks, y up, and z to its front.
// Its shell is BODY m wide and deep on each side of its center, BODY_Y m above the sand, and its
// shadow is SHADOW_SIZE m on each side.
const BODY = vec2f(0.26, 0.19);
const BODY_Y = 0.14;
const SHADOW_SIZE = vec2f(0.45, 0.32);

struct Params {
  t: f32,
  crowd: f32,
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

// How far a move at a constant acceleration for RAMP of its time, a constant speed, and a constant
// deceleration for RAMP of its time has gone at s of its time, from 0 to 1.
fn ramped(s: f32) -> f32 {
  let speed = 1.0 / (1.0 - RAMP);
  if (s < RAMP) {
    return 0.5 * speed * s * s / RAMP;
  }
  if (s > 1.0 - RAMP) {
    return 1.0 - 0.5 * speed * (1.0 - s) * (1.0 - s) / RAMP;
  }
  return speed * (s - 0.5 * RAMP);
}

struct Crab {
  // Where its center is on the sand.
  base: vec3f,
  side: vec3f,
  front: vec3f,
  // How far it has walked from the middle, in m.
  walk: f32,
  // How far its big claw is opened to the side on the way up, from 0 to 1. It is 0 while the claw
  // is held and lowered, so that the claw goes straight back down.
  open: f32,
  // How high its big claw is raised, from 0 to 1.
  raise: f32,
  shell: vec3f,
  limb: vec3f,
  shown: bool,
}

fn crab(slot: u32) -> Crab {
  let id = hash(slot + 100u);
  let t = params.t;
  var places = PLACES;
  let place = places[slot];
  let z = place.y;
  let yaw = place.z;
  let reach = place.w;

  let dashes = floor(mix(MIN_DASHES, MAX_DASHES + 1.0, random(id, 3u)));
  let u = fract(t / LOOP_BEATS + random(id, 5u)) * dashes;
  let k = floor(u);
  let start = reach * (2.0 * random(id, 10u + u32(k)) - 1.0);
  let end = reach * (2.0 * random(id, 10u + u32(select(k + 1.0, 0.0, k + 1.0 >= dashes))) - 1.0);
  let interval = LOOP_BEATS / dashes;
  let dash = min(abs(end - start) / SPEED, MAX_DASH * interval);
  let walk = mix(start, end, ramped(clamp((u - k) * interval / max(dash, 1e-3), 0.0, 1.0)));

  let wave = WAVE_DELAY * ((z - NEAR_PLACE) / (FAR_PLACE - NEAR_PLACE) - 0.5);
  let jitter = MAX_JITTER * (random(id, 6u) - 0.5);
  let since = fract(t + RAISE_UP - wave - jitter);
  let open = select(0.0, smoothstep(0.0, RAISE_OPEN, since), since < RAISE_HOLD);
  let raise =
    smoothstep(RAISE_OPEN, RAISE_UP, since) * (1.0 - smoothstep(RAISE_HOLD, RAISE_DOWN, since));
  // The golden ratio spreads the dull crabs evenly over the slots, so that close to DULL of the
  // crabs are dull even though there are few crabs.
  let dull = fract(f32(slot) * 0.618034) < DULL;

  return Crab(
    vec3f(place.x, 0.0, z),
    vec3f(cos(yaw), 0.0, sin(yaw)),
    vec3f(sin(yaw), 0.0, -cos(yaw)),
    walk,
    open,
    raise,
    rgb(select(SHELL, DULL_SHELL, dull)),
    rgb(select(LIMB, DULL_LIMB, dull)),
    random(id, 7u) < mix(MIN_CRABS, 1.0, params.crowd),
  );
}

fn toWorld(c: Crab, p: vec3f) -> vec3f {
  return c.base + (p.x + c.walk) * c.side + vec3f(0.0, p.y, 0.0) + p.z * c.front;
}

// The point p on the body of a crab in the world, as the body rises and leans with the big claw.
fn onBody(c: Crab, p: vec3f) -> vec3f {
  let s = select(-1.0, 1.0, BIG_SIDE == 1u);
  let tilt = s * BODY_TILT * c.raise;
  let y = p.y - BODY_Y;
  let x = p.x * cos(tilt) - y * sin(tilt);
  let lifted = p.x * sin(tilt) + y * cos(tilt) + BODY_Y + BODY_LIFT * c.raise;
  return toWorld(c, vec3f(x, lifted, p.z));
}

// Vertex k of a quad along a and b in the world, wa and wb m wide at them, facing the camera.
fn ribbon(a: vec3f, b: vec3f, wa: f32, wb: f32, k: u32) -> vec3f {
  let n = normalize(cross(b - a, CAMERA - a) + vec3f(0.0, 1e-6, 0.0));
  let atB = k == 2u || k == 4u || k == 5u;
  let sign = select(-0.5, 0.5, k == 1u || k == 2u || k == 4u);
  return select(a + sign * wa * n, b + sign * wb * n, atB);
}

// Vertex k of a fan of 12 triangles around the center, on a flat superellipse of radii r along u
// and v, with exponent e.
fn fan(center: vec3f, u: vec3f, v: vec3f, r: vec2f, e: f32, k: u32) -> vec3f {
  if (k % 3u == 0u) {
    return center;
  }
  let a = TAU * f32(k / 3u + k % 3u - 1u) / 12.0;
  let c = cos(a);
  let s = sin(a);
  let radius = pow(pow(abs(c), e) + pow(abs(s), e), -1.0 / e);
  return center + radius * (r.x * c * u + r.y * s * v);
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) color: vec3f,
}

fn vertex(world: vec3f, color: vec3f) -> VertexOutput {
  let r = world - CAMERA;
  let up = r.y * cos(PITCH) + r.z * sin(PITCH);
  let depth = r.z * cos(PITCH) - r.y * sin(PITCH);
  let focal = 1.0 / tan(0.5 * FOV);
  var output: VertexOutput;
  output.position = vec4f(
    r.x * focal / ASPECT,
    up * focal,
    (depth - NEAR) * FAR / (FAR - NEAR),
    depth,
  );
  output.color = color;
  return output;
}

fn hiddenVertex() -> VertexOutput {
  var output: VertexOutput;
  output.position = vec4f(0.0, 0.0, 2.0, 1.0);
  return output;
}

// A leg is two segments from the shell to the knee and to the tip on the sand. The legs on a side
// step in turn with the next ones, and opposite to those on the other side.
fn legVertex(c: Crab, leg: u32, w: u32) -> VertexOutput {
  let s = select(-1.0, 1.0, leg >= 4u);
  let i = leg % 4u;
  let z = 0.1 - 0.07 * f32(i);
  let spread = 0.08 - 0.08 * f32(i);
  let gait = TAU * c.walk / STRIDE + PI * f32((i + u32(leg >= 4u)) % 2u);
  let step = STEP * cos(gait);
  let lift = LIFT * max(sin(gait), 0.0);
  let attach = onBody(c, vec3f(s * 0.2, BODY_Y - 0.01, z));
  let knee = onBody(c, vec3f(s * 0.36 + 0.5 * step, BODY_Y + 0.1 + lift, z + 0.5 * spread));
  let tip = toWorld(c, vec3f(s * 0.52 + step, lift, z + spread));
  let k = w % 6u;
  let p = select(ribbon(attach, knee, 0.04, 0.035, k), ribbon(knee, tip, 0.035, 0.012, k), w >= 6u);
  return vertex(p, c.limb);
}

// A claw is an arm from the shell to the elbow, a short wrist, a palm, and two fingers that open
// from the end of the palm. It is held with the hand across the front of the shell at rest, out to
// the side when opened, and up beside the shell when raised.
fn clawVertex(c: Crab, side: u32, w: u32) -> VertexOutput {
  let s = select(-1.0, 1.0, side == 1u);
  let isBig = side == BIG_SIDE;
  let arm = select(1.0, BIG_ARM, isBig);
  let size = select(1.0, BIG_HAND, isBig);
  let open = select(0.0, c.open, isBig);
  let raise = select(0.0, c.raise, isBig);
  let scale = arm * vec3f(s, 1.0, 1.0);
  let shoulder = vec3f(s * 0.13, BODY_Y, 0.15);
  // When raised, the claw leans back, away from the camera, so that it shows up on the screen.
  let elbow = shoulder + scale * mix(
    mix(vec3f(0.12, 0.04, 0.12), vec3f(0.2, 0.08, 0.08), open),
    vec3f(0.12, 0.36, -0.08),
    raise,
  );
  let toward = scale * normalize(mix(
    mix(vec3f(-1.0, 0.1, 0.35), vec3f(1.0, 0.2, 0.1), open),
    vec3f(0.15, 1.0, -0.5),
    raise,
  ));
  let hand = elbow + 0.04 * toward;
  let wShoulder = onBody(c, shoulder);
  let wElbow = onBody(c, elbow);
  let wHand = onBody(c, hand);
  let u = normalize(wHand - wElbow);
  let n = normalize(cross(u, CAMERA - wHand) + vec3f(0.0, 1e-6, 0.0));
  let palm = wHand + size * 0.13 * u;
  let part = w / 6u;
  let k = w % 6u;
  if (part == 0u) {
    return vertex(ribbon(wShoulder, wElbow, arm * 0.05, arm * 0.045, k), c.limb);
  }
  if (part == 1u) {
    return vertex(ribbon(wElbow, wHand, arm * 0.045, arm * 0.05, k), c.limb);
  }
  if (part == 2u) {
    return vertex(ribbon(wHand, palm, size * 0.08, size * 0.1, k), c.shell);
  }
  // The fingers open away from each other by half of the angle each.
  let f = select(-1.0, 1.0, k < 3u);
  let a = 0.5 * f * mix(PINCER_OPEN, RAISED_OPEN, raise);
  var finger = array(
    palm + f * size * 0.05 * n,
    palm + f * size * 0.005 * n,
    palm + size * 0.13 * (cos(a) * u + sin(a) * n),
  );
  return vertex(finger[k % 3u], c.shell);
}

// An eye is a stalk and a disc on it that faces the camera.
fn eyeVertex(c: Crab, side: u32, w: u32) -> VertexOutput {
  let s = select(-1.0, 1.0, side == 1u);
  let root = onBody(c, vec3f(s * 0.06, BODY_Y, 0.16));
  let top = onBody(c, vec3f(s * 0.075, BODY_Y + 0.1, 0.18));
  if (w < 6u) {
    return vertex(ribbon(root, top, 0.02, 0.016, w), c.limb);
  }
  let view = normalize(CAMERA - top);
  let u = normalize(cross(vec3f(0.0, 1.0, 0.0), view));
  let v = cross(view, u);
  return vertex(fan(top + 0.01 * view, u, v, vec2f(0.03), 2.0, w - 6u), rgb(EYE));
}

// Each crab is its shadow (36 vertices), its shell (36), 8 legs (12 each), 2 claws (24 each), and
// 2 eyes (24 each).
fn crabVertex(slot: u32, v: u32) -> VertexOutput {
  let c = crab(slot);
  if (!c.shown) {
    return hiddenVertex();
  }
  let center = toWorld(c, vec3f(0.0));
  if (v < 36u) {
    let p = fan(center + vec3f(0.0, 0.002, 0.0), c.side, c.front, SHADOW_SIZE, 2.0, v);
    return vertex(p, rgb(SHADOW));
  }
  if (v < 72u) {
    let middle = onBody(c, vec3f(0.0, BODY_Y, 0.0));
    let side = onBody(c, vec3f(1.0, BODY_Y, 0.0)) - middle;
    let p = fan(middle, side, c.front, BODY, 3.0, v - 36u);
    return vertex(p, c.shell);
  }
  if (v < 168u) {
    return legVertex(c, (v - 72u) / 12u, (v - 72u) % 12u);
  }
  if (v < 216u) {
    return clawVertex(c, (v - 168u) / 24u, (v - 168u) % 24u);
  }
  return eyeVertex(c, (v - 216u) / 24u, (v - 216u) % 24u);
}

fn backgroundVertex(v: u32) -> VertexOutput {
  var corners = array(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0),
  );
  var output: VertexOutput;
  output.position = vec4f(corners[v], 0.9999, 1.0);
  output.color = rgb(SAND);
  return output;
}

@vertex fn vs(@builtin(vertex_index) v: u32) -> VertexOutput {
  if (v < CRABS_VERTICES) {
    return crabVertex(v / CRAB_VERTICES, v % CRAB_VERTICES);
  }
  return backgroundVertex(v - CRABS_VERTICES);
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  return vec4f(input.color, 1.0);
}
`;

/**
 * Red crabs on the sand, seen from above at an angle, crowded in the middle and mostly facing the
 * front, with a few duller ones among them. Each dashes sideways and stops at its own pace, less in
 * the crowd. Each has one big claw, and on each beat, all the crabs raise it with their bodies and
 * lower it, in a wave from the front to the back. The macro is how many crabs there are.
 */
export const crabParty: VideoProgram = triangleMeshProgram({
  id: "crab-party",
  name: "crabParty",
  loopBeats: LOOP_BEATS,
  wgsl: CRAB_PARTY_WGSL,
  vertexCount: PLACES.length * CRAB_VERTICES + BACKGROUND_VERTICES,
});
