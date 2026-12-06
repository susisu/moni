import type { VideoProgram } from "../video-program.ts";
import { triangleMeshProgram } from "./helpers/triangle-mesh.ts";

const LOOP_BEATS = 16;
const BACKGROUND_VERTICES = 6;
const STREAKS = 5;
const STREAK_SEGMENTS = 48;
const PETALS = 800;
const PETAL_SIDES = 24;

const PETAL_WIND_WGSL = /* wgsl */ `
const PI = 3.14159265;
const TAU = 6.28318531;

const SIZE = vec2f(1920.0, 1080.0);
const LOOP_BEATS = ${LOOP_BEATS}.0;
// The camera is at the origin and looks along the z axis with y up, where a point at depth z is
// FOCAL / z times as large on the screen as in the world.
const FOCAL = 1000.0;
const NEAR = 100.0;
const FAR = 4000.0;

const BACKGROUND_TOP = 0xd9879fu;
const BACKGROUND_BOTTOM = 0xf6dbe3u;
const PETAL_FRONT = 0xfff4f7u;
const PETAL_BACK = 0xf2a7bdu;
const STREAK_COLOR = vec3f(1.0);

// Everything flows to the right along wavy paths. The path that would be at y0 px from the center
// of the screen is moved up and down by a sine wave of WAVELENGTH px, which is shifted by
// PHASE_PER_PX times y0 and goes WAVE_TURNS times across a loop. Its amplitude goes from
// LOW_AMPLITUDE px with turbulence = 0 to HIGH_AMPLITUDE px with turbulence = 1.
const WAVELENGTH = 1800.0;
const PHASE_PER_PX = TAU / 2000.0;
const WAVE_TURNS = 2.0;
const LOW_AMPLITUDE = 40.0;
const HIGH_AMPLITUDE = 160.0;
// The flow moves by GUST of each beat at the start of the beat and the rest steadily.
const GUST = 0.6;

const BACKGROUND_VERTICES = ${BACKGROUND_VERTICES}u;

// On each beat, STREAKS streaks run along the paths from left to right and are gone after
// STREAK_BEATS. Only the streaks of the current and the last beats are drawn, so STREAK_BEATS must
// be at most 2.
const STREAKS = ${STREAKS}u;
const STREAK_SEGMENTS = ${STREAK_SEGMENTS}u;
const STREAK_VERTICES = 2u * STREAKS * STREAK_SEGMENTS * 6u;
const STREAK_BEATS = 1.5;
const STREAK_WIDTH = 4.0;

// A petal is PETAL_LENGTH long from its base to the corners of its tip and turns around its point
// PIVOT of the way from the base to the tip.
const PETAL_SIDES = ${PETAL_SIDES}u;
const PETAL_LENGTH = 60.0;
const PETAL_WIDTH = 44.0;
const NOTCH_DEPTH = 9.0;
const PIVOT = 0.55;
// The outline from the base to a corner of the tip is EDGE_SEGMENTS segments on each side.
const EDGE_SEGMENTS = 10u;
// The petals are between NEAR_PETAL and FAR_PETAL from the camera. They go around a field that is
// FIELD_MARGIN px wider than the screen on each side, once or twice in a loop. Their paths are
// spread over a field that is PATH_MARGIN px taller than the screen on each side.
const NEAR_PETAL = 600.0;
const FAR_PETAL = 2500.0;
const FIELD_MARGIN = 400.0;
const PATH_MARGIN = 300.0;
// A petal turns MIN_TURNS to MAX_TURNS times in a loop, faster at the start of each beat with the
// flow.
const MIN_TURNS = 2u;
const MAX_TURNS = 4u;
// A petal also goes around a circle EDDY_TURNS times in a loop. Its radius is up to eddy px, which
// goes from LOW_EDDY with turbulence = 0 to HIGH_EDDY with turbulence = 1, and shrinks to
// EDDY_REST times that at the end of each beat.
const EDDY_TURNS = 8.0;
const LOW_EDDY = 30.0;
const HIGH_EDDY = 120.0;
const EDDY_REST = 0.25;
// A petal that is edge-on to the camera is darkened by SHADE. The farthest petals are mixed with
// the background by FAR_FADE.
const SHADE = 0.15;
const FAR_FADE = 0.5;

struct Params {
  t: f32,
  turbulence: f32,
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

// Rotates v around the unit vector axis by angle.
fn rotate(v: vec3f, axis: vec3f, angle: f32) -> vec3f {
  let c = cos(angle);
  return v * c + cross(axis, v) * sin(angle) + axis * dot(axis, v) * (1.0 - c);
}

fn project(p: vec3f) -> vec4f {
  return vec4f(p.xy * FOCAL / (SIZE / 2.0), (p.z - NEAR) * FAR / (FAR - NEAR), p.z);
}

// The point at depth z that appears at s px from the center of the screen.
fn unproject(s: vec2f, z: f32) -> vec3f {
  return vec3f(s * z / FOCAL, z);
}

fn backgroundColor(y: f32) -> vec3f {
  return mix(rgb(BACKGROUND_BOTTOM), rgb(BACKGROUND_TOP), clamp(y / SIZE.y + 0.5, 0.0, 1.0));
}

fn amplitude() -> f32 {
  return mix(LOW_AMPLITUDE, HIGH_AMPLITUDE, params.turbulence);
}

// The offset of the path at x and its slope.
fn path(x: f32, y0: f32) -> vec2f {
  let phase = TAU * x / WAVELENGTH + PHASE_PER_PX * y0 + TAU * WAVE_TURNS * params.t / LOOP_BEATS;
  return amplitude() * vec2f(sin(phase), TAU / WAVELENGTH * cos(phase));
}

// How far the flow has moved in beats.
fn progress(t: f32) -> f32 {
  let u = t - floor(t);
  return mix(t, floor(t) + 1.0 - (1.0 - u) * (1.0 - u), GUST);
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) color: vec3f,
}

fn backgroundVertex(v: u32) -> VertexOutput {
  var corners = array(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0),
  );
  let c = corners[v];
  var output: VertexOutput;
  output.position = vec4f(c, 0.9999, 1.0);
  output.color = backgroundColor(c.y * SIZE.y / 2.0);
  return output;
}

// Each streak is a strip of quads, each of which is 6 vertices.
fn streakVertex(v: u32) -> VertexOutput {
  let streak = v / (STREAK_SEGMENTS * 6u);
  let segment = v / 6u % STREAK_SEGMENTS;
  var ends = array(0.0, 1.0, 1.0, 0.0, 1.0, 0.0);
  var sides = array(-1.0, -1.0, 1.0, -1.0, 1.0, 1.0);
  let k = v % 6u;

  let t = params.t;
  let ago = streak / STREAKS;
  let beat = (u32(floor(t)) + u32(LOOP_BEATS) - ago) % u32(LOOP_BEATS);
  let n = beat * STREAKS + streak % STREAKS;
  let start = mix(-1300.0, -500.0, random(n, 100u));
  let end = start + mix(1800.0, 2400.0, random(n, 101u));
  let y0 = mix(-450.0, 450.0, random(n, 102u));
  let z = mix(800.0, 2000.0, random(n, 103u));

  // The head runs ahead and the tail catches up with it at the end.
  let q = clamp((t - floor(t) + f32(ago)) / STREAK_BEATS, 0.0, 1.0);
  let head = mix(start, end, 1.0 - (1.0 - q) * (1.0 - q) * (1.0 - q));
  let tail = mix(start, end, q * q * q);
  let along = (f32(segment) + ends[k]) / f32(STREAK_SEGMENTS);
  let x = mix(tail, head, along);
  let p = path(x, y0);
  let normal = normalize(vec2f(-p.y, 1.0));
  let s = vec2f(x, y0 + p.x) + normal * sides[k] * STREAK_WIDTH / 2.0 * sin(PI * along);

  var output: VertexOutput;
  output.position = project(unproject(s, z));
  output.color = STREAK_COLOR;
  return output;
}

// The point i of the outline of a petal, with its base at the origin and its tip along the y axis.
// The outline goes up the right edge from the base, into the notch, and down the left edge.
fn petalOutline(i: u32) -> vec2f {
  let left = i > PETAL_SIDES / 2u;
  let j = select(i, PETAL_SIDES - i, left);
  let corner = vec2f(PETAL_WIDTH / 2.0 * sin(PI * 0.85), PETAL_LENGTH);
  var p: vec2f;
  if (j <= EDGE_SEGMENTS) {
    let q = f32(j) / f32(EDGE_SEGMENTS);
    p = vec2f(PETAL_WIDTH / 2.0 * sin(PI * 0.85 * q), PETAL_LENGTH * q);
  } else {
    let notch = vec2f(0.0, PETAL_LENGTH - NOTCH_DEPTH);
    p = mix(corner, notch, f32(j - EDGE_SEGMENTS) / f32(PETAL_SIDES / 2u - EDGE_SEGMENTS));
  }
  return vec2f(select(p.x, -p.x, left), p.y);
}

// Each petal is a fan of triangles, each of which is 3 vertices: the pivot and 2 points of the
// outline.
fn petalVertex(v: u32) -> VertexOutput {
  let petal = v / (PETAL_SIDES * 3u);
  let side = v / 3u % PETAL_SIDES;
  let k = v % 3u;
  let t = params.t;
  let flow = progress(t);

  let z = mix(NEAR_PETAL, FAR_PETAL, random(petal, 0u));
  let nearness = (FAR_PETAL - z) / (FAR_PETAL - NEAR_PETAL);
  let rounds = select(1.0, 2.0, random(petal, 1u) < nearness);
  let fieldWidth = SIZE.x + 2.0 * FIELD_MARGIN;
  let x = fieldWidth * (fract(random(petal, 2u) + rounds * flow / LOOP_BEATS) - 0.5);
  let y0 = (SIZE.y / 2.0 + PATH_MARGIN) * (2.0 * random(petal, 3u) - 1.0);

  let u = t - floor(t);
  let eddy = mix(LOW_EDDY, HIGH_EDDY, params.turbulence)
    * mix(EDDY_REST, 1.0, sin(PI * pow(u, 0.4)));
  let direction = select(-1.0, 1.0, random(petal, 4u) < 0.5);
  let eddyAngle = TAU * (random(petal, 5u) + direction * EDDY_TURNS * t / LOOP_BEATS);
  let center = unproject(
    vec2f(x, y0 + path(x, y0).x) + eddy * vec2f(cos(eddyAngle), sin(eddyAngle)),
    z,
  );

  let axisZ = 2.0 * random(petal, 6u) - 1.0;
  let axisAngle = TAU * random(petal, 7u);
  let axis = vec3f(sqrt(1.0 - axisZ * axisZ) * vec2f(cos(axisAngle), sin(axisAngle)), axisZ);
  let turns = f32(MIN_TURNS + hash(petal + hash(8u)) % (MAX_TURNS - MIN_TURNS + 1u));
  let angle = TAU * (random(petal, 9u) + turns * flow / LOOP_BEATS);
  let pivot = vec2f(0.0, PIVOT * PETAL_LENGTH);
  let local = select(petalOutline((side + k - 1u) % PETAL_SIDES), pivot, k == 0u) - pivot;
  let p = center + rotate(vec3f(local, 0.0), axis, angle);

  let facing = dot(rotate(vec3f(0.0, 0.0, 1.0), axis, angle), normalize(-center));
  let base = select(rgb(PETAL_BACK), rgb(PETAL_FRONT), facing > 0.0)
    * mix(1.0 - SHADE, 1.0, abs(facing));
  let fade = FAR_FADE * smoothstep(NEAR_PETAL, FAR_PETAL, z);

  var output: VertexOutput;
  output.position = project(p);
  output.color = mix(base, backgroundColor(center.y * FOCAL / z), fade);
  return output;
}

@vertex fn vs(@builtin(vertex_index) v: u32) -> VertexOutput {
  if (v < BACKGROUND_VERTICES) {
    return backgroundVertex(v);
  }
  if (v < BACKGROUND_VERTICES + STREAK_VERTICES) {
    return streakVertex(v - BACKGROUND_VERTICES);
  }
  return petalVertex(v - BACKGROUND_VERTICES - STREAK_VERTICES);
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  return vec4f(input.color, 1.0);
}
`;

/**
 * Cherry blossom petals that tumble in the wind across a pink background, flowing to the right
 * along wavy paths. On each beat, a gust speeds up the petals, which swirl around, and white
 * streaks run along the wind. The macro is how much the paths wave and the petals swirl.
 */
export const petalWind: VideoProgram = triangleMeshProgram({
  id: "petal-wind",
  name: "petalWind",
  loopBeats: LOOP_BEATS,
  wgsl: PETAL_WIND_WGSL,
  vertexCount: BACKGROUND_VERTICES + 2 * STREAKS * STREAK_SEGMENTS * 6 + PETALS * PETAL_SIDES * 3,
});
