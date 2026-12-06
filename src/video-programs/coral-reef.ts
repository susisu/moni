import type { VideoProgram } from "../video-program.ts";
import { triangleMeshProgram } from "./helpers/triangle-mesh.ts";

const LOOP_BEATS = 32;
const CORAL_COLUMNS = 29;
const CORAL_ROWS = 16;
const CORAL_SEGMENTS = 63;
const SEGMENT_VERTICES = 18;
const GROUND_COLUMNS = 64;
const GROUND_ROWS = 48;
const BACKGROUND_VERTICES = 6;
const SHAFTS = 9;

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

function wgslVec4Array(values: readonly Vec4[]): string {
  const items = values.map((v) => `vec4f(${v.map((x) => x.toFixed(4)).join(", ")})`);
  return `array<vec4f, ${values.length}>(${items.join(", ")})`;
}

// The values of the light shafts are fixed, so they are made here once rather than for each pixel.
// A shaft is centered MIN_CENTER to MAX_CENTER px from the left at the top, MIN_SHAFT_WIDTH to
// MAX_SHAFT_WIDTH px wide there, slants by MIN_TILT to MAX_TILT px to the right for each px down,
// and is MIN_SHAFT_STRENGTH to 1 times as bright as the brightest. It sways and gets brighter and
// darker 1 to MAX_CYCLES times in a loop.
const MIN_CENTER = -300;
const MAX_CENTER = 2020;
const MIN_SHAFT_WIDTH = 40;
const MAX_SHAFT_WIDTH = 160;
const MIN_TILT = 0.2;
const MAX_TILT = 0.45;
const MIN_SHAFT_STRENGTH = 0.4;
const MAX_CYCLES = 4;

const shaftIndices = Array.from({ length: SHAFTS }, (_, i) => i);
// The center at the top, the width at the top, the tilt, and the strength of each shaft.
const SHAFT_SHAPES = shaftIndices.map((i): Vec4 => [
  lerp(MIN_CENTER, MAX_CENTER, random(i, 0)),
  lerp(MIN_SHAFT_WIDTH, MAX_SHAFT_WIDTH, random(i, 1)),
  lerp(MIN_TILT, MAX_TILT, random(i, 2)),
  lerp(MIN_SHAFT_STRENGTH, 1, random(i, 7)),
]);
// How many times in a loop each shaft sways, its phase, how many times it gets brighter and darker,
// and its phase.
const SHAFT_MOTIONS = shaftIndices.map((i): Vec4 => [
  1 + Math.floor(MAX_CYCLES * random(i, 3)),
  2 * Math.PI * random(i, 4),
  1 + Math.floor(MAX_CYCLES * random(i, 5)),
  2 * Math.PI * random(i, 6),
]);

const CORAL_REEF_WGSL = /* wgsl */ `
const TAU = 6.28318531;
const PI = 3.14159265;

const WIDTH = 1920.0;
const HEIGHT = 1080.0;
const ASPECT = WIDTH / HEIGHT;
const LOOP_BEATS = ${LOOP_BEATS}.0;
const CORAL_COLUMNS = ${CORAL_COLUMNS}u;
const CORAL_ROWS = ${CORAL_ROWS}u;
const CORAL_SEGMENTS = ${CORAL_SEGMENTS}u;
const SEGMENT_VERTICES = ${SEGMENT_VERTICES}u;
const GROUND_COLUMNS = ${GROUND_COLUMNS}u;
const GROUND_ROWS = ${GROUND_ROWS}u;
const CORAL_VERTICES = CORAL_SEGMENTS * SEGMENT_VERTICES;
const CORALS_VERTICES = CORAL_COLUMNS * CORAL_ROWS * CORAL_VERTICES;
const GROUND_VERTICES = GROUND_COLUMNS * GROUND_ROWS * 6u;

const WATER_TOP = 0x3c9fd2u;
const WATER_BOTTOM = 0x0b2f55u;
const GROUND_DARK = 0x0e2136u;
const GROUND_LIGHT = 0x2f6595u;

const BACKGROUND_KIND = 0u;
const GROUND_KIND = 1u;
const CORAL_KIND = 2u;

// The world is in m, with x to the right, y up, and z ahead. The seafloor is around y = 0, and the
// camera is CAMERA_HEIGHT m above it and looks down by PITCH rad, with a vertical field of view of
// FOV rad. Things fade into the water from FOG_START to FOG_END m ahead of the camera.
const CAMERA_HEIGHT = 2.2;
const PITCH = 0.12;
const FOV = 0.8;
const NEAR = 0.5;
const FAR = 60.0;
const FOG_START = 4.0;
const FOG_END = 30.0;

// The camera drifts by up to DRIFT m along each axis, DRIFT_CYCLES times in a loop, and turns by up
// to YAW rad to the sides once and by up to ROLL rad around its view twice in a loop.
const DRIFT = vec3f(0.6, 0.25, 0.4);
const DRIFT_CYCLES = vec3f(1.0, 4.0, 2.0);
const YAW = 0.03;
const ROLL = 0.015;

// The ground is a grid from GROUND_NEAR to GROUND_FAR m ahead and GROUND_HALF m to each side. Its
// hills are a noise of cells of HILL_CELL m, HILL_HEIGHT m high from HILL_RAMP m ahead, and lower
// toward the camera to NEAR_HILLS times as high. It is shaded in GROUND_STEPS steps from
// GROUND_DARK to GROUND_LIGHT as it faces from SHADE_MIN of the way to fully toward SUN.
const GROUND_NEAR = 2.0;
const GROUND_FAR = 36.0;
const GROUND_HALF = 32.0;
const HILL_CELL = 7.0;
const HILL_HEIGHT = 1.8;
const NEAR_HILLS = 0.3;
const HILL_RAMP = 10.0;
const SUN = vec3f(-0.4, 1.0, -0.5);
const SHADE_MIN = 0.6;
const GROUND_STEPS = 4.0;

// The corals are on a grid of cells of CORAL_CELL m from CORAL_NEAR m ahead, one in each cell at
// most, placed up to CORAL_JITTER of a cell from its center. A coral stands SINK m deep in the
// ground. A cell has a coral if a random value is below the density, which is MIN_DENSITY to 1,
// and the coral grows to its full size as the density goes GROW_RANGE above the value. A coral is a
// branching coral with a probability of BRANCHING, and otherwise a sea fan.
const CORAL_CELL = 1.8;
const CORAL_NEAR = 3.5;
const CORAL_JITTER = 0.35;
const SINK = 0.1;
const MIN_DENSITY = 0.4;
const GROW_RANGE = 0.08;
const BRANCHING = 2.0 / 3.0;

// The light shafts fade out by SHAFT_DEPTH px from the top, and sway by up to SHAFT_SWAY px. Things
// are lit by the shafts NEAR_SHAFTS times as much as the water when they are near, and as much when
// they are in the fog.
const SHAFTS = ${SHAFTS}u;
const SHAFT_SHAPES = ${wgslVec4Array(SHAFT_SHAPES)};
const SHAFT_MOTIONS = ${wgslVec4Array(SHAFT_MOTIONS)};
const SHAFT_STRENGTH = 0.35;
const SHAFT_DEPTH = 900.0;
const SHAFT_SWAY = 40.0;
const NEAR_SHAFTS = 0.25;

// The caustics are cast along LIGHT, and are two layers of nets of lines, brighter where they
// cross. Each layer is made of cells of CAUSTIC_CELLS m, each of which has a point that goes around
// CAUSTIC_TURNS times in a loop, and its lines run along the borders between the points, bent by
// waves of CAUSTIC_WARP of a cell. The lines are CAUSTIC_EDGE of a cell wide on average, and get
// wider and narrower by WIDTH_WAVE times along waves of WIDTH_CELL m. The layers go around in
// circles of CAUSTIC_DRIFT m in opposite ways once in a loop.
const LIGHT = vec2f(0.4, 0.6);
const CAUSTIC_CELLS = vec2f(1.0, 1.4);
const CAUSTIC_RADIUS = 0.3;
const CAUSTIC_TURNS = 4.0;
const CAUSTIC_WARP = 0.25;
const CAUSTIC_EDGE = 0.07;
const WIDTH_CELL = 2.0;
const WIDTH_WAVE = 0.8;
const CAUSTIC_DRIFT = 0.6;
const CAUSTIC_STRENGTH = 0.3;
const CAUSTIC_CROSSING = 0.7;

// On each beat, the shafts and the caustics get brighter in PULSE_ATTACK beats, and back in
// PULSE_RELEASE beats from the beat.
const PULSE_ATTACK = 0.08;
const PULSE_RELEASE = 0.7;
const PULSE_SHAFTS = 0.6;
const PULSE_CAUSTICS = 0.8;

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

fn random(n: u32, seed: u32) -> f32 {
  return f32(hash(n + hash(seed)) >> 8u) / 16777216.0;
}

fn rgb(c: u32) -> vec3f {
  return vec3f(f32((c >> 16u) & 255u), f32((c >> 8u) & 255u), f32(c & 255u)) / 255.0;
}

fn cellId(cell: vec2i, seed: u32) -> u32 {
  return hash(bitcast<u32>(cell.x) + hash(bitcast<u32>(cell.y) + hash(seed)));
}

fn perlin(p: vec2f, seed: u32) -> f32 {
  let cell = vec2i(floor(p));
  let f = fract(p);
  let s = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  var corners: array<f32, 4>;
  for (var i = 0; i < 4; i++) {
    let offset = vec2i(i & 1, i >> 1);
    let angle = TAU * f32(cellId(cell + offset, seed) >> 8u) / 16777216.0;
    corners[i] = dot(vec2f(cos(angle), sin(angle)), f - vec2f(offset));
  }
  return mix(mix(corners[0], corners[1], s.x), mix(corners[2], corners[3], s.x), s.y);
}

// Branching corals have any of the colors, and sea fans the first, deeper ones.
fn coralColor(id: u32, branching: bool) -> vec3f {
  var colors = array(0xe8577eu, 0xd94a6au, 0xff6b6bu, 0xff8e72u, 0xf7a072u, 0xffb4a2u);
  return rgb(colors[hash(id) % select(3u, 6u, branching)]);
}

fn groundHeight(x: f32, z: f32) -> f32 {
  let p = vec2f(x, z) / HILL_CELL;
  let hills = perlin(p, 40u) + 0.5 * perlin(2.0 * p, 41u);
  return HILL_HEIGHT * hills * mix(NEAR_HILLS, 1.0, smoothstep(GROUND_NEAR, HILL_RAMP, z));
}

fn pulse() -> f32 {
  let f = fract(params.t);
  return smoothstep(0.0, PULSE_ATTACK, f) * (1.0 - smoothstep(PULSE_ATTACK, PULSE_RELEASE, f));
}

struct Camera {
  position: vec3f,
  yaw: f32,
  roll: f32,
}

fn camera() -> Camera {
  let a = TAU * params.t / LOOP_BEATS;
  let drift = DRIFT * sin(DRIFT_CYCLES * a + vec3f(0.0, 1.3, 2.1));
  return Camera(
    vec3f(0.0, CAMERA_HEIGHT, 0.0) + drift,
    YAW * sin(a + 0.7),
    ROLL * sin(2.0 * a + 2.5),
  );
}

struct Tree {
  rootLength: f32,
  rootWidth: f32,
  minSpread: f32,
  maxSpread: f32,
  narrowing: f32,
  upright: f32,
  minShrink: f32,
  maxShrink: f32,
  taper: f32,
  prune: f32,
  levels: u32,
}

// A branching coral and a sea fan are binary trees of segments, of the sizes in m. Each segment
// branches into two at angles of minSpread to maxSpread rad on the first level, narrowing times as
// much on each next level, which are pulled toward the vertical by upright. The branches are
// minShrink to maxShrink times as long and taper times as wide. Branches from the third level on
// are pruned with a probability of prune. A sea fan spreads its branches wide near its root and
// narrow farther out, so that they fill a fan.
const BRANCHING_TREE = Tree(0.28, 0.16, 0.35, 0.65, 1.0, 0.3, 0.8, 0.95, 0.85, 0.2, 5u);
const FAN_TREE = Tree(0.25, 0.1, 0.55, 0.8, 0.65, 0.0, 0.85, 0.95, 0.8, 0.0, 6u);

struct Segment {
  a: vec2f,
  b: vec2f,
  startWidth: f32,
  endWidth: f32,
  shown: bool,
}

fn direction(angle: f32) -> vec2f {
  return vec2f(cos(angle), sin(angle));
}

// The segments of a tree are numbered level by level from the root, so that segment s is on level
// floor(log2(s + 1)).
fn treeSegment(tree: Tree, size: f32, id: u32, s: u32) -> Segment {
  let depth = firstLeadingBit(s + 1u);
  if (depth >= tree.levels) {
    return Segment(vec2f(0.0), vec2f(0.0), 0.0, 0.0, false);
  }
  let j = s + 1u - (1u << depth);
  var shown = true;
  var angle = 0.5 * PI + 0.25 * (2.0 * random(id, 10u) - 1.0);
  var segmentLength = tree.rootLength * size * mix(0.9, 1.1, random(id, 11u));
  var a = vec2f(0.0);
  var b = vec2f(0.0);
  for (var level = 0u; level <= depth; level++) {
    let k = j >> (depth - level);
    let node = (1u << level) - 1u + k;
    if (level > 0u) {
      if (level >= 2u && random(id, 1000u + node) < tree.prune) {
        shown = false;
      }
      let spread = mix(tree.minSpread, tree.maxSpread, random(id, 2000u + node))
        * pow(tree.narrowing, f32(level - 1u));
      angle += select(spread, -spread, (k & 1u) == 1u);
      angle = mix(angle, 0.5 * PI, tree.upright);
      segmentLength *= mix(tree.minShrink, tree.maxShrink, random(id, 3000u + node));
      a = b;
    }
    b = a + segmentLength * direction(angle);
  }
  let startWidth = tree.rootWidth * size * pow(tree.taper, f32(depth));
  return Segment(a, b, startWidth, startWidth * tree.taper, shown);
}

// Each segment is a quad and a half circle of 4 triangles at its end.
fn segmentPoint(s: Segment, v: u32) -> vec2f {
  let toEnd = s.b - s.a;
  let d = select(vec2f(0.0, 1.0), normalize(toEnd), dot(toEnd, toEnd) > 1e-12);
  let n = vec2f(-d.y, d.x);
  let triangle = v / 3u;
  let k = v % 3u;
  if (triangle < 2u) {
    let atEnd = v == 2u || v == 4u || v == 5u;
    let side = select(-0.5, 0.5, v == 1u || v == 2u || v == 4u);
    return select(s.a + side * s.startWidth * n, s.b + side * s.endWidth * n, atEnd);
  }
  if (k == 0u) {
    return s.b;
  }
  let angle = 0.25 * PI * f32(triangle - 2u + k - 1u);
  return s.b + 0.5 * s.endWidth * (cos(angle) * n + sin(angle) * d);
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) @interpolate(flat) color: vec3f,
  // How much the ground faces the sun, from 0 to 1.
  @location(2) shade: f32,
  @location(3) @interpolate(flat) kind: u32,
}

fn vertex(world: vec3f, color: vec3f, kind: u32) -> VertexOutput {
  let view = camera();
  let r = world - view.position;
  let x = r.x * cos(view.yaw) - r.z * sin(view.yaw);
  let z = r.x * sin(view.yaw) + r.z * cos(view.yaw);
  let up = r.y * cos(PITCH) + z * sin(PITCH);
  let depth = z * cos(PITCH) - r.y * sin(PITCH);
  let focal = 1.0 / tan(0.5 * FOV);
  var output: VertexOutput;
  output.position = vec4f(
    (x * cos(view.roll) - up * sin(view.roll)) * focal / ASPECT,
    (x * sin(view.roll) + up * cos(view.roll)) * focal,
    (depth - NEAR) * FAR / (FAR - NEAR),
    depth,
  );
  output.world = world;
  output.color = color;
  output.kind = kind;
  return output;
}

fn hiddenVertex() -> VertexOutput {
  var output: VertexOutput;
  output.position = vec4f(0.0, 0.0, 2.0, 1.0);
  return output;
}

fn coralVertex(cell: u32, v: u32) -> VertexOutput {
  let column = cell % CORAL_COLUMNS;
  let row = cell / CORAL_COLUMNS;
  let id = hash(cell + 1000u);
  let jitter = CORAL_JITTER * (2.0 * vec2f(random(id, 1u), random(id, 2u)) - 1.0);
  let x = (f32(column) - 0.5 * f32(CORAL_COLUMNS - 1u) + jitter.x) * CORAL_CELL;
  let z = CORAL_NEAR + (f32(row) + 0.5 + jitter.y) * CORAL_CELL;
  // Corals out of the sides of the view are skipped.
  if (abs(x) > 0.8 * z + 2.0) {
    return hiddenVertex();
  }

  let density = mix(MIN_DENSITY, 1.0 + GROW_RANGE, params.density);
  let growth = clamp((density - random(id, 0u)) / GROW_RANGE, 0.0, 1.0);
  if (growth <= 0.0) {
    return hiddenVertex();
  }
  let size = mix(0.8, 1.2, random(id, 3u)) * growth;
  let branching = random(id, 4u) < BRANCHING;

  var tree = FAN_TREE;
  if (branching) {
    tree = BRANCHING_TREE;
  }
  let s = treeSegment(tree, size, id, v / SEGMENT_VERTICES);
  if (!s.shown) {
    return hiddenVertex();
  }
  let local = segmentPoint(s, v % SEGMENT_VERTICES);
  let world = vec3f(x + local.x, meshHeight(x, z) - SINK + local.y, z);
  return vertex(world, coralColor(id, branching), CORAL_KIND);
}

fn groundPoint(column: u32, row: u32) -> vec3f {
  let x = mix(-GROUND_HALF, GROUND_HALF, f32(column) / f32(GROUND_COLUMNS));
  let z = mix(GROUND_NEAR, GROUND_FAR, f32(row) / f32(GROUND_ROWS));
  return vec3f(x, groundHeight(x, z), z);
}

// The height of the triangles of the ground, which is off from groundHeight between the corners.
fn meshHeight(x: f32, z: f32) -> f32 {
  let grid = vec2f(
    (x + GROUND_HALF) / (2.0 * GROUND_HALF) * f32(GROUND_COLUMNS),
    (z - GROUND_NEAR) / (GROUND_FAR - GROUND_NEAR) * f32(GROUND_ROWS),
  );
  let cell = clamp(floor(grid), vec2f(0.0), vec2f(f32(GROUND_COLUMNS - 1u), f32(GROUND_ROWS - 1u)));
  let f = grid - cell;
  let column = u32(cell.x);
  let row = u32(cell.y);
  let h00 = groundPoint(column, row).y;
  let h11 = groundPoint(column + 1u, row + 1u).y;
  if (f.x >= f.y) {
    let h10 = groundPoint(column + 1u, row).y;
    return h00 + f.x * (h10 - h00) + f.y * (h11 - h10);
  }
  let h01 = groundPoint(column, row + 1u).y;
  return h00 + f.y * (h01 - h00) + f.x * (h11 - h01);
}

fn groundVertex(v: u32) -> VertexOutput {
  let quad = v / 6u;
  var corners = array(
    vec2u(0u, 0u), vec2u(1u, 0u), vec2u(1u, 1u),
    vec2u(0u, 0u), vec2u(1u, 1u), vec2u(0u, 1u),
  );
  let corner = corners[v % 6u];
  let p = groundPoint(quad % GROUND_COLUMNS + corner.x, quad / GROUND_COLUMNS + corner.y);
  let e = 0.05;
  let normal = normalize(vec3f(
    groundHeight(p.x - e, p.z) - groundHeight(p.x + e, p.z),
    2.0 * e,
    groundHeight(p.x, p.z - e) - groundHeight(p.x, p.z + e),
  ));
  var output = vertex(p, vec3f(0.0), GROUND_KIND);
  output.shade = clamp((dot(normal, normalize(SUN)) - SHADE_MIN) / (1.0 - SHADE_MIN), 0.0, 1.0);
  return output;
}

fn backgroundVertex(v: u32) -> VertexOutput {
  var corners = array(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0),
  );
  var output: VertexOutput;
  output.position = vec4f(corners[v], 0.9999, 1.0);
  output.kind = BACKGROUND_KIND;
  return output;
}

// The corals are drawn from the near ones and before the ground, so that the depth test skips
// most of the hidden fragments.
@vertex fn vs(@builtin(vertex_index) v: u32) -> VertexOutput {
  if (v < CORALS_VERTICES) {
    return coralVertex(v / CORAL_VERTICES, v % CORAL_VERTICES);
  }
  if (v < CORALS_VERTICES + GROUND_VERTICES) {
    return groundVertex(v - CORALS_VERTICES);
  }
  return backgroundVertex(v - CORALS_VERTICES - GROUND_VERTICES);
}

// The fragment position q is in px from the top left, with y down.
fn shafts(q: vec2f) -> f32 {
  if (q.y >= SHAFT_DEPTH) {
    return 0.0;
  }
  var shapes = SHAFT_SHAPES;
  var motions = SHAFT_MOTIONS;
  let a = TAU * params.t / LOOP_BEATS;
  let widening = 1.0 + 0.5 * q.y / HEIGHT;
  var total = 0.0;
  for (var i = 0u; i < SHAFTS; i++) {
    let shape = shapes[i];
    let motion = motions[i];
    let center = shape.x + SHAFT_SWAY * sin(motion.x * a + motion.y) + q.y * shape.z;
    let d = abs(q.x - center) / (shape.y * widening);
    let flicker = 0.5 + 0.5 * sin(motion.z * a + motion.w);
    total += shape.w * flicker * (1.0 - smoothstep(0.3, 1.0, d));
  }
  let fade = 1.0 - q.y / SHAFT_DEPTH;
  return min(total, 1.0) * fade * fade;
}

// How much a layer of the net of lines covers p m, where a px is pixel m wide.
fn causticLayer(p: vec2f, layer: u32, pixel: f32) -> f32 {
  let size = select(CAUSTIC_CELLS.y, CAUSTIC_CELLS.x, layer == 0u);
  let turn = TAU * params.t / LOOP_BEATS * select(-1.0, 1.0, layer == 0u);
  let moved = (p + CAUSTIC_DRIFT * direction(turn)) / size;
  let warped = moved + CAUSTIC_WARP * vec2f(sin(TAU * moved.y / 3.0), sin(TAU * moved.x / 3.0));
  let cell = vec2i(floor(warped));
  let f = warped - floor(warped);
  var nearest = 9.0;
  var second = 9.0;
  for (var i = 0; i < 9; i++) {
    let offset = vec2i(i % 3 - 1, i / 3 - 1);
    // The lowest bit of the id is the way the point goes around, and the rest is where it starts.
    let id = cellId(cell + offset, 20u + layer);
    let spin = select(-1.0, 1.0, (id & 1u) == 0u) * CAUSTIC_TURNS * params.t / LOOP_BEATS;
    let start = f32(id >> 8u) / 16777216.0;
    let point = vec2f(offset) + 0.5 + CAUSTIC_RADIUS * direction(TAU * (start + spin));
    let d = length(point - f);
    second = min(second, max(nearest, d));
    nearest = min(nearest, d);
  }
  let w = TAU * p / WIDTH_CELL + 2.0 * f32(layer);
  let width = CAUSTIC_EDGE * (1.0 + WIDTH_WAVE * sin(w.x + 1.7 * sin(0.7 * w.y)) * sin(0.8 * w.y));
  let edge = max(pixel / size, 1e-4);
  return 1.0 - smoothstep(width - edge, width + edge, second - nearest);
}

fn caustics(p: vec2f, pixel: f32) -> f32 {
  let a = causticLayer(p, 0u, pixel);
  let b = causticLayer(p, 1u, pixel);
  return 0.5 * (a + b) + CAUSTIC_CROSSING * a * b;
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  let q = input.position.xy;
  let water = mix(rgb(WATER_TOP), rgb(WATER_BOTTOM), q.y / HEIGHT);
  let beat = pulse();

  // The derivatives are taken here, where all the fragments take them.
  let w = input.world;
  let causticPoint = vec2f(w.x + LIGHT.x * w.y, w.z + LIGHT.y * w.y);
  let pixel = length(fwidth(causticPoint));
  let shade = input.shade * (GROUND_STEPS - 1.0);
  let shadeEdge = max(fwidth(shade), 1e-4);

  var c = water;
  var lit = 1.0;
  if (input.kind != BACKGROUND_KIND) {
    c = input.color;
    if (input.kind == GROUND_KIND) {
      let step = floor(shade) + smoothstep(0.5 - shadeEdge, 0.5 + shadeEdge, fract(shade));
      c = mix(rgb(GROUND_DARK), rgb(GROUND_LIGHT), step / (GROUND_STEPS - 1.0));
    }
    let fog = smoothstep(FOG_START, FOG_END, w.z - camera().position.z);
    // The caustics fade out where they get too fine to see.
    let visible = (1.0 - fog) * (1.0 - smoothstep(0.08, 0.2, pixel / CAUSTIC_CELLS.x));
    if (visible > 0.0) {
      let strength = CAUSTIC_STRENGTH * (1.0 + PULSE_CAUSTICS * beat) * visible;
      c = mix(c, vec3f(1.0), min(strength * caustics(causticPoint, pixel), 1.0));
    }
    c = mix(c, water, fog);
    lit = mix(NEAR_SHAFTS, 1.0, fog);
  }
  c += lit * SHAFT_STRENGTH * (1.0 + PULSE_SHAFTS * beat) * shafts(q);
  return vec4f(min(c, vec3f(1.0)), 1.0);
}
`;

/**
 * A coral reef on the hills of the seafloor that fades into the blue water far away, seen from a
 * camera that drifts slowly as if with the waves. The corals are branching ones and sea fans in
 * shades of coral pink. Light shafts come down from the surface, each brightening and dimming at
 * its own pace, and caustics flicker on the seafloor and the corals. On each beat, the shafts and
 * the caustics brighten and fade back. The macro is how many corals there are.
 */
export const coralReef: VideoProgram = triangleMeshProgram({
  id: "coral-reef",
  name: "coralReef",
  loopBeats: LOOP_BEATS,
  wgsl: CORAL_REEF_WGSL,
  vertexCount:
    CORAL_COLUMNS * CORAL_ROWS * CORAL_SEGMENTS * SEGMENT_VERTICES
    + GROUND_COLUMNS * GROUND_ROWS * 6
    + BACKGROUND_VERTICES,
});
