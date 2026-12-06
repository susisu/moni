import type { VideoProgram } from "../video-program.ts";
import { triangleMeshProgram } from "./helpers/triangle-mesh.ts";

const LOOP_BEATS = 16;
const SHRIMP_VERTICES = 435;
const BACKGROUND_VERTICES = 6;

// The world is in m, with x to the right, y up, and z ahead. The seafloor is at y = 0, and the
// camera is CAMERA_HEIGHT m above the origin and looks down by PITCH rad, with a vertical field of
// view of FOV rad.
const ASPECT = 1920 / 1080;
const CAMERA_HEIGHT = 2.2;
const PITCH = 0.32;
const FOV = 0.8;

// On each beat, a shrimp hops HOP m back, and swims forward the same distance until the next beat.
const HOP = 0.3;

type Vec2 = readonly [number, number];
type Vec3 = readonly [number, number, number];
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

// The places of the shrimps are fixed, so they are made here once. A shrimp is placed from
// NEAR_DEPTH to FAR_DEPTH m ahead of the camera along its view, within the screen and from MIN_Y
// to MAX_Y m above the seafloor, and faces to the left or the right across the view from the
// camera, turned by up to MAX_YAW rad. Of the places tried, CENTERED of them are around the middle
// of the screen in a normal distribution of CENTER_SPREAD of the half size of the screen, and the
// others are anywhere, so that the shrimps crowd in the middle. A place on the screen is tried only
// at the depths where it is in the range of heights, so that the low part of the screen, which is
// in the range only close to the camera, is tried as much as the rest. A place is kept only if the
// shrimp never runs into the ones kept before it, as long as there are fewer than MAX_SHRIMPS. A
// shrimp reaches HEAD_REACH m ahead of and TAIL_REACH m behind its place, and SHRIMP_WIDTH m
// around its middle line with its legs, not counting its antennae. It keeps up to EDGE_GAP m more
// away from the others by the square of how far it is from the middle of the screen, which is 1 at
// the middle of each edge, so that the shrimps are fewer toward the edges of the screen. The low
// part of the screen has room for only a few shrimps, and which side they are on depends on the
// random places, so PLACE_SEED picks the random places that put them on both.
const NEAR_DEPTH = 3;
const FAR_DEPTH = 8;
const MIN_Y = 0.3;
const MAX_Y = 1.8;
const MAX_YAW = 0.15;
const CENTERED = 0.8;
const CENTER_SPREAD = 0.45;
const MAX_SHRIMPS = 40;
const PLACE_TRIES = 3000;
const PLACE_SEED = 4000;
const HEAD_REACH = 0.34;
const TAIL_REACH = 0.53;
const SHRIMP_WIDTH = 0.15;
const EDGE_GAP = 0.3;

const tanHalfFov = Math.tan(FOV / 2);

/** The point at depth m ahead of the camera along its view, at the point (x, y) on the screen. */
function onView(x: number, y: number, depth: number): Vec3 {
  return [
    x * tanHalfFov * ASPECT * depth,
    CAMERA_HEIGHT - depth * Math.sin(PITCH) + y * tanHalfFov * depth * Math.cos(PITCH),
    depth * Math.cos(PITCH) + y * tanHalfFov * depth * Math.sin(PITCH),
  ];
}

/** The point on the screen, from -1 to 1 along each axis, where a point in the world is. */
function onScreen([x, y, z]: Vec3): Vec2 {
  const depth = z * Math.cos(PITCH) - (y - CAMERA_HEIGHT) * Math.sin(PITCH);
  const up = (y - CAMERA_HEIGHT) * Math.cos(PITCH) + z * Math.sin(PITCH);
  return [x / (depth * tanHalfFov * ASPECT), up / (depth * tanHalfFov)];
}

/**
 * The range of depths from NEAR_DEPTH to FAR_DEPTH at which the point (x, y) on the screen is from
 * MIN_Y to MAX_Y m above the seafloor, or undefined if there are none.
 */
function depthRange(x: number, y: number): readonly [number, number] | undefined {
  const rise = onView(x, y, 1)[1] - CAMERA_HEIGHT;
  const atMin = (MIN_Y - CAMERA_HEIGHT) / rise;
  const atMax = (MAX_Y - CAMERA_HEIGHT) / rise;
  const near = Math.max(NEAR_DEPTH, Math.min(atMin, atMax));
  const far = Math.min(FAR_DEPTH, Math.max(atMin, atMax));
  return near < far ? [near, far] : undefined;
}

/** A random value in a normal distribution of 1, from two random values in [0, 1). */
function normal(u: number, v: number): number {
  return Math.sqrt(-2 * Math.log(1 - u)) * Math.cos(2 * Math.PI * v);
}

/** The distance from the point p to the segment from a to b. */
function pointSegmentDistance(p: Vec3, a: Vec3, b: Vec3): number {
  const ab: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ap: Vec3 = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const dot = ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2];
  const s = Math.min(Math.max(dot / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2), 0), 1);
  return Math.hypot(ap[0] - s * ab[0], ap[1] - s * ab[1], ap[2] - s * ab[2]);
}

/**
 * The distance between two segments that do not cross. Two segments short enough to keep shrimps
 * apart cannot cross without an end of one being closer to the other than the shrimps are wide.
 */
function segmentDistance(a: readonly [Vec3, Vec3], b: readonly [Vec3, Vec3]): number {
  return Math.min(
    pointSegmentDistance(a[0], b[0], b[1]),
    pointSegmentDistance(a[1], b[0], b[1]),
    pointSegmentDistance(b[0], a[0], a[1]),
    pointSegmentDistance(b[1], a[0], a[1]),
  );
}

/**
 * The segment that the middle line of a shrimp at place covers, from the tip of its head to the
 * end of its tail after a hop. Two shrimps run into each other only if their segments are closer
 * than twice the width.
 */
function bodySegment([x, y, z, yaw]: Vec4): readonly [Vec3, Vec3] {
  const front: Vec2 = [Math.sin(yaw), -Math.cos(yaw)];
  const back = TAIL_REACH + HOP;
  return [
    [x + HEAD_REACH * front[0], y, z + HEAD_REACH * front[1]],
    [x - back * front[0], y, z - back * front[1]],
  ];
}

/** The square of how far a place is from the middle of the screen, up to 1. */
function fromCenter([x, y, z]: Vec4): number {
  const [across, along] = onScreen([x, y, z]);
  return Math.min(across ** 2 + along ** 2, 1);
}

/** How much more a shrimp at place keeps away from the others than its size. */
function edgeGap(place: Vec4): number {
  return EDGE_GAP * fromCenter(place);
}

// The x, y, and z of the place and the yaw of each shrimp. A shrimp with a yaw of 0 faces straight
// toward the camera.
const PLACES = Array.from({ length: PLACE_TRIES }, (_, n): Vec4 | undefined => {
  const i = PLACE_SEED + n;
  const isCentered = random(i, 2) < CENTERED;
  const across = isCentered
    ? CENTER_SPREAD * normal(random(i, 3), random(i, 4))
    : 2 * random(i, 3) - 1;
  const along = isCentered
    ? CENTER_SPREAD * normal(random(i, 5), random(i, 6))
    : 2 * random(i, 5) - 1;
  const depths = depthRange(across, along);
  if (Math.abs(across) > 1 || Math.abs(along) > 1 || depths === undefined) {
    return undefined;
  }
  const [x, y, z] = onView(across, along, lerp(depths[0], depths[1], random(i, 7)));
  const toCamera = Math.atan2(-x, z);
  const sideways = random(i, 9) < 0.5 ? Math.PI / 2 : -Math.PI / 2;
  const yaw = toCamera + sideways + MAX_YAW * (2 * random(i, 8) - 1);
  return [x, y, z, yaw];
}).reduce<readonly Vec4[]>((kept, place) => {
  if (place === undefined || kept.length >= MAX_SHRIMPS) {
    return kept;
  }
  const segment = bodySegment(place);
  const isClear = kept.every(
    (other) =>
      segmentDistance(segment, bodySegment(other))
      >= 2 * SHRIMP_WIDTH + edgeGap(place) + edgeGap(other),
  );
  return isClear ? [...kept, place] : kept;
}, []);

const SHRIMP_PARTY_WGSL = /* wgsl */ `
const TAU = 6.28318531;
const PI = 3.14159265;

const ASPECT = ${wgslFloat(ASPECT)};
const LOOP_BEATS = ${LOOP_BEATS}.0;
const SHRIMPS = ${PLACES.length}u;
const SHRIMP_VERTICES = ${SHRIMP_VERTICES}u;
const SHRIMPS_VERTICES = SHRIMPS * SHRIMP_VERTICES;
const PLACES = ${wgslVec4Array(PLACES)};
const NEAR_DEPTH = ${wgslFloat(NEAR_DEPTH)};
const FAR_DEPTH = ${wgslFloat(FAR_DEPTH)};

const SAND = 0xe6d2a6u;
const SHADOW = 0xcbb68au;
const WATER_TOP = 0x2f7fb8u;
const WATER_FAR = 0x74b6d8u;
const BODY = 0xd2ccc0u;
const STRIPE = 0xd9582fu;
const LIMB = 0x8f877cu;
const SWIMMERET_COLOR = 0xb5aea2u;
const EYE = 0x1c1a18u;
// CRIMSON of the shrimps have crimson stripes, with the colors CRIMSON_BODY, CRIMSON_STRIPE and
// CRIMSON_SWIMMERET.
const CRIMSON = 0.2;
const CRIMSON_BODY = 0xcac5c8u;
const CRIMSON_STRIPE = 0xb24d5au;
const CRIMSON_SWIMMERET = 0xb3adb1u;

const CAMERA = vec3f(0.0, ${wgslFloat(CAMERA_HEIGHT)}, 0.0);
const PITCH = ${wgslFloat(PITCH)};
const FOV = ${wgslFloat(FOV)};
const NEAR = 0.3;
const FAR = 60.0;

// Things fade into the water from FOG_START to FOG_END m away from the camera. The water above the
// horizon gets darker from WATER_FAR to WATER_TOP up to WATER_RISE of the direction up.
const FOG_START = 3.0;
const FOG_END = 16.0;
const WATER_RISE = 0.4;

// A place has a shrimp with a probability from MIN_SHRIMPS with the macro = 0 to 1 with the
// macro = 1.
const MIN_SHRIMPS = 0.2;

// On each beat, after a delay, a shrimp hops HOP m back in HOP_TIME beats, rising by up to
// HOP_RISE m, and swims forward the same distance until the next beat. It curls its tail in
// CURL_IN beats, holds it until CURL_HOLD beats, and stretches it out until CURL_OUT beats. The
// delay goes from 0 for the nearest places to WAVE_DELAY beats for the farthest, so that the
// shrimps hop in a wave from near to far, plus a random delay of up to MAX_JITTER beats for each
// shrimp. It also bobs up and down by BOB m, 1 to 3 times in a loop.
const HOP = ${wgslFloat(HOP)};
const HOP_TIME = 0.3;
const HOP_RISE = 0.04;
const CURL_IN = 0.06;
const CURL_HOLD = 0.25;
const CURL_OUT = 0.7;
const WAVE_DELAY = 0.15;
const MAX_JITTER = 0.15;
const BOB = 0.05;

// In the coordinates of a shrimp, x is to its side, y up, and z to its front. Its carapace is from
// the back at z = 0 to CARAPACE_LENGTH m ahead, BODY_Y m above its place. Its abdomen is SEGMENTS
// segments of SEGMENT m from the back of the carapace, from SEGMENT_WIDTH.x to SEGMENT_WIDTH.y m
// wide, with a stripe on the back STRIPE_SHARE of each. Each joint bends the abdomen down by ARCH
// rad, and by CURL rad more at most while it hops. Its tail is TAIL m long. Its shadow on the
// seafloor is SHADOW_SIZE m on each side.
const CARAPACE_LENGTH = 0.26;
const BODY_Y = 0.06;
const SEGMENTS = 6u;
const SEGMENT = 0.065;
const SEGMENT_WIDTH = vec2f(0.11, 0.06);
const STRIPE_SHARE = 0.35;
const ARCH = 0.05;
const CURL = 0.3;
const TAIL = 0.13;
const SHADOW_SIZE = vec2f(0.1, 0.4);

// Each antenna is ANTENNA_PARTS parts ANTENNA m long in all, sweeping from FIRST_SWEEP rad to
// LAST_SWEEP rad from the front toward the back. It sways by up to SWAY rad, 2 to 4 times in a
// loop, and is swept forward by up to FLICK rad while the shrimp hops.
const ANTENNA_PARTS = 4u;
const ANTENNA = 0.7;
const FIRST_SWEEP = 0.35;
const LAST_SWEEP = 2.4;
const SWAY = 0.15;
const FLICK = 0.5;

// The swimmerets under the abdomen paddle back and forth by up to PADDLE rad, PADDLES times in a
// loop, each a little after the one behind it.
const PADDLE = 0.6;
const PADDLES = 32.0;
const SWIMMERET = 0.08;
const SWIMMERET_WIDTH = 0.035;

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

struct Shrimp {
  // Where its place is, as it bobs and hops.
  base: vec3f,
  side: vec3f,
  front: vec3f,
  // How far it is behind its place, in m.
  back: f32,
  // How much its tail is curled, from 0 to 1.
  curl: f32,
  // How much its antennae sway, in rad.
  sway: f32,
  // Its colors.
  body: vec3f,
  stripe: vec3f,
  swimmeret: vec3f,
  shown: bool,
}

fn shrimp(slot: u32) -> Shrimp {
  let id = hash(slot + 100u);
  let t = params.t;
  var places = PLACES;
  let place = places[slot];
  let yaw = place.w;

  let depth = place.z * cos(PITCH) - (place.y - CAMERA.y) * sin(PITCH);
  let wave = WAVE_DELAY * (depth - NEAR_DEPTH) / (FAR_DEPTH - NEAR_DEPTH);
  let since = fract(t - wave - MAX_JITTER * random(id, 6u));
  let hop = clamp(since / HOP_TIME, 0.0, 1.0);
  let swim = clamp((since - HOP_TIME) / (1.0 - HOP_TIME), 0.0, 1.0);
  let back = HOP * select(1.0 - (1.0 - hop) * (1.0 - hop), 1.0 - swim, since > HOP_TIME);
  let up = sin(PI * hop);

  let bobs = floor(mix(1.0, 4.0, random(id, 2u)));
  let bob = BOB * sin(TAU * (bobs * t / LOOP_BEATS + random(id, 4u)));
  let swings = floor(mix(2.0, 5.0, random(id, 3u)));
  let sway = SWAY * sin(TAU * (swings * t / LOOP_BEATS + random(id, 5u))) - FLICK * up;
  // The golden ratio spreads the crimson shrimps evenly over the slots, so that close to CRIMSON of
  // the shrimps are crimson even though there are few shrimps.
  let crimson = fract(f32(slot) * 0.618034) < CRIMSON;

  return Shrimp(
    place.xyz + vec3f(0.0, bob + HOP_RISE * up, 0.0),
    vec3f(cos(yaw), 0.0, sin(yaw)),
    vec3f(sin(yaw), 0.0, -cos(yaw)),
    back,
    smoothstep(0.0, CURL_IN, since) * (1.0 - smoothstep(CURL_HOLD, CURL_OUT, since)),
    sway,
    rgb(select(BODY, CRIMSON_BODY, crimson)),
    rgb(select(STRIPE, CRIMSON_STRIPE, crimson)),
    rgb(select(SWIMMERET_COLOR, CRIMSON_SWIMMERET, crimson)),
    random(id, 7u) < mix(MIN_SHRIMPS, 1.0, params.crowd),
  );
}

fn toWorld(s: Shrimp, p: vec3f) -> vec3f {
  return s.base + p.x * s.side + vec3f(0.0, p.y, 0.0) + (p.z - s.back) * s.front;
}

// The direction across a line along d at p that faces the camera.
fn across(p: vec3f, d: vec3f) -> vec3f {
  return normalize(cross(d, CAMERA - p) + vec3f(0.0, 1e-6, 0.0));
}

// Vertex k of a quad along a and b in the world, wa and wb m wide at them, facing the camera.
fn ribbon(a: vec3f, b: vec3f, wa: f32, wb: f32, k: u32) -> vec3f {
  let n = across(a, b - a);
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
  // Where it is on the screen, from -1 to 1 along each axis, for the background.
  @location(1) screen: vec2f,
  @location(2) @interpolate(flat) isBackground: u32,
}

// The color c seen from the camera through the water, d m away.
fn fogged(c: vec3f, d: f32) -> vec3f {
  return mix(c, rgb(WATER_FAR), smoothstep(FOG_START, FOG_END, d));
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
  output.color = fogged(color, length(r));
  output.isBackground = 0u;
  return output;
}

fn hiddenVertex() -> VertexOutput {
  var output: VertexOutput;
  output.position = vec4f(0.0, 0.0, 2.0, 1.0);
  return output;
}

struct Joint {
  at: vec3f,
  // The direction of the segment after the joint.
  toward: vec3f,
}

// Joint i of the abdomen in the coordinates of a shrimp, from 0 at the back of the carapace to
// SEGMENTS at the tail.
fn joint(s: Shrimp, i: u32) -> Joint {
  let bend = ARCH + CURL * s.curl;
  var at = vec3f(0.0, BODY_Y, 0.0);
  for (var j = 0u; j < i; j++) {
    let a = bend * f32(j + 1u);
    at += SEGMENT * vec3f(0.0, -sin(a), -cos(a));
  }
  let a = bend * f32(i + 1u);
  return Joint(at, vec3f(0.0, -sin(a), -cos(a)));
}

fn segmentWidth(i: u32) -> f32 {
  return mix(SEGMENT_WIDTH.x, SEGMENT_WIDTH.y, f32(i) / f32(SEGMENTS));
}

// The carapace is two quads, tapering to the front, and the rostrum is a spike in front of it.
fn headVertex(s: Shrimp, w: u32) -> VertexOutput {
  let k = w % 6u;
  let back = toWorld(s, vec3f(0.0, BODY_Y, 0.0));
  let middle = toWorld(s, vec3f(0.0, BODY_Y + 0.01, 0.5 * CARAPACE_LENGTH));
  let front = toWorld(s, vec3f(0.0, BODY_Y + 0.012, CARAPACE_LENGTH));
  let tip = toWorld(s, vec3f(0.0, BODY_Y + 0.03, CARAPACE_LENGTH + 0.08));
  if (w < 6u) {
    return vertex(ribbon(back, middle, segmentWidth(0u) + 0.01, 0.11, k), s.body);
  }
  if (w < 12u) {
    return vertex(ribbon(middle, front, 0.11, 0.06, k), s.body);
  }
  return vertex(ribbon(front - 0.02 * s.front, tip, 0.03, 0.0, k), s.body);
}

// A segment is a quad of the body color and a quad of the stripe behind it.
fn segmentVertex(s: Shrimp, i: u32, w: u32) -> VertexOutput {
  let start = joint(s, i);
  let end = start.at + SEGMENT * start.toward;
  let middle = mix(start.at, end, 1.0 - STRIPE_SHARE);
  let width = segmentWidth(i);
  let next = segmentWidth(i + 1u);
  let narrow = mix(width, next, 1.0 - STRIPE_SHARE);
  let k = w % 6u;
  if (w < 6u) {
    let p = ribbon(toWorld(s, start.at), toWorld(s, middle), width, narrow, k);
    return vertex(p, s.body);
  }
  return vertex(ribbon(toWorld(s, middle), toWorld(s, end), narrow, next, k), s.stripe);
}

// The tail is a middle fan and two side fans spreading from the end of the abdomen, facing the
// camera.
fn tailVertex(s: Shrimp, w: u32) -> VertexOutput {
  let end = joint(s, SEGMENTS);
  let at = toWorld(s, end.at);
  let back = TAIL * (toWorld(s, end.at + end.toward) - at);
  let side = TAIL * across(at, back);
  var corners = array(
    at - 0.2 * side, at + 0.2 * side, at + back,
    at - 0.1 * side, at + 0.9 * back - 0.75 * side, at + back - 0.25 * side,
    at + 0.1 * side, at + 0.9 * back + 0.75 * side, at + back + 0.25 * side,
  );
  return vertex(corners[w], s.stripe);
}

// An eye is a disc facing the camera on a side of the front of the carapace.
fn eyeVertex(s: Shrimp, side: u32, w: u32) -> VertexOutput {
  let x = select(-1.0, 1.0, side == 1u);
  let center = toWorld(s, vec3f(x * 0.04, BODY_Y + 0.025, CARAPACE_LENGTH - 0.02));
  let view = normalize(CAMERA - center);
  let u = normalize(cross(vec3f(0.0, 1.0, 0.0), view));
  let v = cross(view, u);
  return vertex(fan(center + 0.02 * view, u, v, vec2f(0.022), 2.0, w), rgb(EYE));
}

// An antenna sweeps out and back from the front of the head, lower toward its tip.
fn antennaVertex(s: Shrimp, side: u32, w: u32) -> VertexOutput {
  let x = select(-1.0, 1.0, side == 1u);
  let part = w / 6u;
  var at = vec3f(x * 0.02, BODY_Y + 0.02, CARAPACE_LENGTH + 0.01);
  var start = at;
  for (var j = 0u; j <= part; j++) {
    let along = (f32(j) + 0.5) / f32(ANTENNA_PARTS);
    let a = mix(FIRST_SWEEP, LAST_SWEEP, along) + s.sway * along;
    start = at;
    at += ANTENNA / f32(ANTENNA_PARTS) * vec3f(x * sin(a), -0.05, cos(a));
  }
  let k = w % 6u;
  return vertex(ribbon(toWorld(s, start), toWorld(s, at), 0.005, 0.004, k), rgb(LIMB));
}

// A leg is two segments hanging down from under the carapace.
fn legVertex(s: Shrimp, leg: u32, w: u32) -> VertexOutput {
  let x = select(-1.0, 1.0, leg >= 5u);
  let z = 0.21 - 0.04 * f32(leg % 5u);
  let attach = toWorld(s, vec3f(x * 0.03, BODY_Y - 0.03, z));
  let knee = toWorld(s, vec3f(x * 0.07, BODY_Y - 0.07, z + 0.01));
  let tip = toWorld(s, vec3f(x * 0.08, BODY_Y - 0.13, z - 0.03));
  let k = w % 6u;
  let upper = ribbon(attach, knee, 0.007, 0.006, k);
  let p = select(upper, ribbon(knee, tip, 0.006, 0.003, k), w >= 6u);
  return vertex(p, rgb(LIMB));
}

// A swimmeret is a leaf of SWIMMERET m long and SWIMMERET_WIDTH m wide at its widest, hanging down
// from under a segment of the abdomen and paddling, facing the camera.
fn swimmeretVertex(s: Shrimp, i: u32, w: u32) -> VertexOutput {
  let segment = i % 5u;
  let x = select(-1.0, 1.0, i >= 5u);
  let start = joint(s, segment);
  let middle = start.at + 0.5 * SEGMENT * start.toward;
  let down = vec3f(0.0, start.toward.z, -start.toward.y);
  let a = PADDLE * sin(TAU * PADDLES * params.t / LOOP_BEATS - 0.9 * f32(segment));
  let attach = middle + vec3f(x * 0.02, 0.0, 0.0) + 0.4 * segmentWidth(segment) * down;
  let tip = attach + SWIMMERET * (cos(a) * down + sin(a) * start.toward);
  let a0 = toWorld(s, attach);
  let a1 = toWorld(s, tip);
  let n = 0.5 * SWIMMERET_WIDTH * across(a0, a1 - a0);
  let widest = mix(a0, a1, 0.55);
  var corners = array(a0, widest + n, a1, a0, a1, widest - n);
  return vertex(corners[w], s.swimmeret);
}

// Each shrimp is its shadow (36 vertices), its carapace and rostrum (18), 6 segments of its
// abdomen (12 each), its tail (9), 2 eyes (36 each), 2 antennae (24 each), 10 legs (12 each), and
// 10 swimmerets (6 each).
fn shrimpVertex(slot: u32, v: u32) -> VertexOutput {
  let s = shrimp(slot);
  if (!s.shown) {
    return hiddenVertex();
  }
  if (v < 36u) {
    let center = vec3f(s.base.x, 0.002, s.base.z) - (s.back + 0.1) * s.front;
    return vertex(fan(center, s.side, s.front, SHADOW_SIZE, 2.0, v), rgb(SHADOW));
  }
  if (v < 54u) {
    return headVertex(s, v - 36u);
  }
  if (v < 126u) {
    return segmentVertex(s, (v - 54u) / 12u, (v - 54u) % 12u);
  }
  if (v < 135u) {
    return tailVertex(s, v - 126u);
  }
  if (v < 207u) {
    return eyeVertex(s, (v - 135u) / 36u, (v - 135u) % 36u);
  }
  if (v < 255u) {
    return antennaVertex(s, (v - 207u) / 24u, (v - 207u) % 24u);
  }
  if (v < 375u) {
    return legVertex(s, (v - 255u) / 12u, (v - 255u) % 12u);
  }
  return swimmeretVertex(s, (v - 375u) / 6u, (v - 375u) % 6u);
}

fn backgroundVertex(v: u32) -> VertexOutput {
  var corners = array(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0),
  );
  var output: VertexOutput;
  output.position = vec4f(corners[v], 0.9999, 1.0);
  output.screen = corners[v];
  output.isBackground = 1u;
  return output;
}

@vertex fn vs(@builtin(vertex_index) v: u32) -> VertexOutput {
  if (v < SHRIMPS_VERTICES) {
    return shrimpVertex(v / SHRIMP_VERTICES, v % SHRIMP_VERTICES);
  }
  return backgroundVertex(v - SHRIMPS_VERTICES);
}

// The seafloor where the view at the point on the screen meets it, or the water above the horizon.
fn background(screen: vec2f) -> vec3f {
  let h = tan(0.5 * FOV);
  let forward = vec3f(0.0, -sin(PITCH), cos(PITCH));
  let up = vec3f(0.0, cos(PITCH), sin(PITCH));
  let view = forward + h * (screen.x * ASPECT * vec3f(1.0, 0.0, 0.0) + screen.y * up);
  if (view.y < 0.0) {
    return fogged(rgb(SAND), CAMERA.y / -view.y * length(view));
  }
  return mix(rgb(WATER_FAR), rgb(WATER_TOP), smoothstep(0.0, WATER_RISE, normalize(view).y));
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  if (input.isBackground == 1u) {
    return vec4f(background(input.screen), 1.0);
  }
  return vec4f(input.color, 1.0);
}
`;

/**
 * Striped shrimps swimming in the water over the seafloor, crowded in the middle and seen from the
 * side. On each beat, each shrimp curls its tail and hops back, in a wave from the front to the
 * back, and swims forward again until the next beat. The macro is how many shrimps there are.
 */
export const shrimpParty: VideoProgram = triangleMeshProgram({
  id: "shrimp-party",
  name: "shrimpParty",
  loopBeats: LOOP_BEATS,
  wgsl: SHRIMP_PARTY_WGSL,
  vertexCount: PLACES.length * SHRIMP_VERTICES + BACKGROUND_VERTICES,
});
