import type { VideoProgram } from "../video-program.ts";
import { triangleMeshProgram } from "./helpers/triangle-mesh.ts";

const LOOP_BEATS = 16;
const GROUND_VERTICES = 6;
const COLUMNS = 24;
const ROWS = 16;
const LEAF_SIDES = 40;

const FALLEN_LEAVES_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const ASPECT = 1920.0 / 1080.0;
const LOOP_BEATS = ${LOOP_BEATS}u;
const GROUND_VERTICES = ${GROUND_VERTICES}u;

const GROUND = 0x2b2b2bu;
// The veins are the color of the leaf mixed with black by VEIN_SHADE.
const VEIN_SHADE = 0.25;

// The leaves are on the ground on a grid of cells of size 1 with x to the right and z ahead, one in
// each cell at a random place. The camera moves SPEED rows per beat, and the leaves repeat every
// PERIOD rows so that they loop with the beats. The leaves in a period are numbered, and each leaf
// is LAYER times its number above the ground, which decides how the leaves overlap.
const COLUMNS = ${COLUMNS}u;
const SPEED = 0.5;
const PERIOD = i32(f32(LOOP_BEATS) * SPEED);
const LAYER = 0.0001;
// Rows are drawn from FIRST_ROW rows ahead of the camera, which is behind it so that the bottom of
// the screen is always covered.
const FIRST_ROW = -1;
// The camera looks down by PITCH rad, with a vertical field of view of FOV rad.
const CAMERA_HEIGHT = 6.0;
const PITCH = 0.96;
const FOV = 0.87;
const NEAR = 1.0;
const FAR = 40.0;
// Leaves fade into the ground from FOG_START to FOG_END rows ahead of the camera.
const FOG_START = 7.0;
const FOG_END = 12.0;

// A leaf has LOBES pointed lobes. A point of its outline is INNER to 1 times LEAF_RADIUS away from
// its center, farther toward the tips of the lobes. The lobe that points along the y axis of the
// leaf is the longest, and the outline falls off from the tip of a lobe in LOBE_WIDTH turns.
const LEAF_SIDES = ${LEAF_SIDES}u;
const LEAF_RADIUS = 0.8;
const LOBES = 5u;
const INNER = 0.35;
const LOBE_WIDTH = 0.1;
// The veins go from the center to the tips of the lobes, VEIN_WIDTH times LEAF_RADIUS wide at the
// center and narrower toward the tips.
const VEIN_WIDTH = 0.03;

// On each beat, some of the leaves change to random colors, and the rest change to their own base
// colors. The changes spread from FRONT_START to FOG_END rows ahead of the camera in WAVE_BEATS.
// The leaves that change to random colors are LOW_FRACTION of all with turning = 0 and
// HIGH_FRACTION with turning = 1.
const FRONT_START = -2.0;
const WAVE_BEATS = 0.5;
const LOW_FRACTION = 0.25;
const HIGH_FRACTION = 1.0;

struct Params {
  t: f32,
  turning: f32,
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

fn palette(i: u32) -> vec3f {
  var colors = array(0xc8402eu, 0x9e2a22u, 0xe5a82eu, 0xedc65au);
  return rgb(colors[i % 4u]);
}

// The color of the leaf on the beat, which is from 0 to LOOP_BEATS - 1.
fn leafColor(leaf: u32, beat: u32) -> vec3f {
  let fraction = mix(LOW_FRACTION, HIGH_FRACTION, params.turning);
  let changed = random(leaf, 100u + beat) < fraction;
  return palette(hash(leaf + hash(select(300u, 200u + beat, changed))));
}

// The direction of a lobe in turns, and its length relative to the longest one.
fn lobe(i: u32) -> vec2f {
  var lobes = array(
    vec2f(0.25, 1.0), vec2f(0.1, 0.85), vec2f(0.4, 0.85), vec2f(0.95, 0.6), vec2f(0.55, 0.6),
  );
  return lobes[i];
}

// The distance from the center of a leaf to its outline in the direction of a turns, relative to
// LEAF_RADIUS.
fn leafRadius(a: f32) -> f32 {
  var peak = 0.0;
  for (var i = 0u; i < LOBES; i++) {
    let l = lobe(i);
    let d = abs(fract(a - l.x + 0.5) - 0.5);
    peak = max(peak, l.y * max(1.0 - d / LOBE_WIDTH, 0.0));
  }
  return mix(INNER, 1.0, peak);
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) color: vec3f,
  @location(1) @interpolate(flat) veinColor: vec3f,
  // The position in the leaf relative to LEAF_RADIUS.
  @location(2) local: vec2f,
}

fn groundVertex(v: u32) -> VertexOutput {
  var corners = array(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0),
  );
  var output: VertexOutput;
  output.position = vec4f(corners[v], 0.9999, 1.0);
  output.color = rgb(GROUND);
  output.veinColor = rgb(GROUND);
  output.local = vec2f(0.0);
  return output;
}

// Each leaf is a fan of triangles, each of which is 3 vertices: the center and 2 points of the
// outline.
fn leafVertex(v: u32) -> VertexOutput {
  let cell = v / (LEAF_SIDES * 3u);
  let side = v / 3u % LEAF_SIDES;
  let k = v % 3u;
  let t = params.t;
  let cameraZ = SPEED * t;

  let column = cell % COLUMNS;
  let row = i32(floor(cameraZ)) + FIRST_ROW + i32(cell / COLUMNS);
  let wrapped = u32(((row % PERIOD) + PERIOD) % PERIOD);
  let leaf = wrapped * COLUMNS + column;
  let center = vec3f(
    f32(column) - f32(COLUMNS / 2u) + random(leaf, 0u),
    LAYER * f32(leaf),
    f32(row) + random(leaf, 1u),
  );
  let yaw = TAU * random(leaf, 2u);

  let i = (side + k - 1u) % LEAF_SIDES;
  let a = f32(i) / f32(LEAF_SIDES);
  let local = select(leafRadius(a) * vec2f(cos(TAU * a), sin(TAU * a)), vec2f(0.0), k == 0u);
  let c = cos(yaw);
  let s = sin(yaw);
  let p = center + vec3f(local.x * c - local.y * s, 0.0, local.x * s + local.y * c) * LEAF_RADIUS;

  let ahead = center.z - cameraZ;
  let beat = u32(floor(t));
  let front = mix(FRONT_START, FOG_END, (t - floor(t)) / WAVE_BEATS);
  let previous = (beat + LOOP_BEATS - 1u) % LOOP_BEATS;
  let color = leafColor(leaf, select(previous, beat, ahead < front));
  let fog = smoothstep(FOG_START, FOG_END, ahead);

  let r = p - vec3f(0.0, CAMERA_HEIGHT, cameraZ);
  let up = r.y * cos(PITCH) + r.z * sin(PITCH);
  let depth = r.z * cos(PITCH) - r.y * sin(PITCH);
  let focal = 1.0 / tan(FOV / 2.0);

  var output: VertexOutput;
  output.position = vec4f(
    r.x * focal / ASPECT,
    up * focal,
    (depth - NEAR) * FAR / (FAR - NEAR),
    depth,
  );
  output.color = mix(color, rgb(GROUND), fog);
  output.veinColor = mix(mix(color, vec3f(0.0), VEIN_SHADE), rgb(GROUND), fog);
  output.local = local;
  return output;
}

@vertex fn vs(@builtin(vertex_index) v: u32) -> VertexOutput {
  if (v < GROUND_VERTICES) {
    return groundVertex(v);
  }
  return leafVertex(v - GROUND_VERTICES);
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  let q = input.local;
  let pixel = length(fwidth(q));
  var vein = 0.0;
  for (var i = 0u; i < LOBES; i++) {
    let l = lobe(i);
    let direction = vec2f(cos(TAU * l.x), sin(TAU * l.x));
    let tip = mix(INNER, 1.0, l.y);
    let s = clamp(dot(q, direction), 0.0, tip);
    let width = VEIN_WIDTH * (1.0 - 0.7 * s / tip);
    let d = length(q - direction * s);
    vein = max(vein, clamp((width / 2.0 - d) / max(pixel, 1e-6) + 0.5, 0.0, 1.0));
  }
  return vec4f(mix(input.color, input.veinColor, vein), 1.0);
}
`;

/**
 * Fallen maple leaves in shades of red and yellow on the ground, seen from above at an angle while
 * the camera slowly moves ahead. On each beat, the leaves change their colors from near to far.
 * The macro is how many of the leaves change to random colors rather than their own base colors.
 */
export const fallenLeaves: VideoProgram = triangleMeshProgram({
  id: "fallen-leaves",
  name: "fallenLeaves",
  loopBeats: LOOP_BEATS,
  wgsl: FALLEN_LEAVES_WGSL,
  vertexCount: GROUND_VERTICES + COLUMNS * ROWS * LEAF_SIDES * 3,
});
