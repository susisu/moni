import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const LOOP_BEATS = 16;

const SNOW_MELT_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const LOOP_BEATS = ${LOOP_BEATS}.0;

const SNOW = 0xf0f0f0u;
const RIM = 0xc4c4c4u;
const SOIL = 0x3b2a20u;
const LEAF = 0x8fc456u;
const PETAL = 0xf7d038u;
const FLOWER_CENTER = 0xe8a317u;
const OUTER_BRACT = 0x6fa544u;
const INNER_BRACT = 0xa9d36au;
const BUD = 0xd8e89au;

// The snow melts where a field is below a level, and the edges of the holes are RIM_WIDTH of the
// field wide. The field is a noise of cells of MELT_CELL px. The level goes up by a step on each
// beat for MELT_BEATS beats: from COVER_LEVEL, where the snow covers everything, to LOW_LEVEL on
// the first beat, and then to HIGH_LEVEL. It goes back down to COVER_LEVEL in the rest of the loop
// as the snow covers the ground again. Each step takes STEP_BEATS, and starts up to STEP_DELAY
// beats late, which changes smoothly over the screen.
const MELT_CELL = 300.0;
const COVER_LEVEL = -1.15;
const LOW_LEVEL = -0.45;
const HIGH_LEVEL = 0.1;
const RIM_WIDTH = 0.03;
const MELT_BEATS = 15.0;
const STEP_BEATS = 0.5;
const STEP_DELAY = 0.25;

// The plants are on a grid of cells of PLANT_CELL px, at most one in each. A cell has a butterbur
// bud with a probability of BUTTERBURS, or otherwise an adonis with a probability of ADONISES times
// flowers, so that more flowers add adonises to the cells without a butterbur bud. Each plant is
// MIN_PLANT to MAX_PLANT px in radius. A plant comes out on the beat
// after the field at its center goes below the level by PLANT_MARGIN, by springing open in
// POP_BEATS up to POP_DELAY beats late, and shrinks as the level goes back down to the field.
const PLANT_CELL = 130.0;
const BUTTERBURS = 0.3;
const ADONISES = 0.08;
const MIN_PLANT = 34.0;
const MAX_PLANT = 51.0;
const PLANT_MARGIN = 0.08;
const POP_BEATS = 0.5;
const POP_DELAY = 0.15;
// An adonis has MIN_FRONDS to MIN_FRONDS + 1 fronds radiating from its center, each of which is a
// tapering rib with LEAFLET_PAIRS pairs of leaflets on its sides and one at its tip. Its flower of
// PETALS round petals in FLOWER times its radius, with its center in FLOWER_CENTER_SIZE times that,
// springs open FLOWER_LAG beats after the fronds.
const MIN_FRONDS = 5.0;
const LEAFLET_PAIRS = 3u;
const RIB_WIDTH = 2.5;
const PETALS = 10.0;
const FLOWER = 0.42;
const FLOWER_CENTER_SIZE = 0.4;
const FLOWER_LAG = 0.15;
// A butterbur bud has BRACTS round bracts in each of an outer and an inner ring, with the inner
// ones between the outer ones, and a bud in its center.
const BRACTS = 5.0;

struct Params {
  t: f32,
  flowers: f32,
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

fn meltField(p: vec2f) -> f32 {
  let q = p / MELT_CELL;
  return perlin(q, 0u) + 0.5 * perlin(2.0 * q, 1u);
}

// The level after a number of steps, which is from 0 to MELT_BEATS.
fn stepLevel(steps: f32) -> f32 {
  if (steps < 1.0) {
    return mix(COVER_LEVEL, LOW_LEVEL, steps);
  }
  return mix(LOW_LEVEL, HIGH_LEVEL, (steps - 1.0) / (MELT_BEATS - 1.0));
}

// The number of steps after which the level is the given one, which is the inverse of stepLevel.
fn levelSteps(level: f32) -> f32 {
  if (level < LOW_LEVEL) {
    return (level - COVER_LEVEL) / (LOW_LEVEL - COVER_LEVEL);
  }
  return 1.0 + (level - LOW_LEVEL) / (HIGH_LEVEL - LOW_LEVEL) * (MELT_BEATS - 1.0);
}

// The level at p.
fn level(p: vec2f) -> f32 {
  let t = params.t;
  if (t >= MELT_BEATS) {
    let a = (t - MELT_BEATS) / (LOOP_BEATS - MELT_BEATS);
    return mix(HIGH_LEVEL, COVER_LEVEL, smoothstep(0.0, 1.0, a));
  }
  let delay = STEP_DELAY * clamp(0.5 + perlin(p / (2.0 * MELT_CELL), 2u), 0.0, 1.0);
  let a = clamp((t - floor(t) - delay) / STEP_BEATS, 0.0, 1.0);
  return stepLevel(floor(t) + 1.0 - (1.0 - a) * (1.0 - a));
}

fn easeOutBack(a: f32) -> f32 {
  let b = a - 1.0;
  return 1.0 + b * b * (2.70158 * b + 1.70158);
}

fn pop(since: f32) -> f32 {
  return easeOutBack(clamp(since / POP_BEATS, 0.0, 1.0));
}

// How much a pointed leaf covers a point q px away from its base, which is leafLength px long
// toward a unit direction, and width times as wide as long at most.
fn pointedLeaf(q: vec2f, direction: vec2f, leafLength: f32, width: f32) -> f32 {
  let along = dot(q, direction);
  let across = abs(q.x * direction.y - q.y * direction.x);
  let s = along / max(leafLength, 1e-6);
  let halfWidth = 2.0 * width * leafLength * s * (1.0 - s);
  return clamp(halfWidth - across + 0.5, 0.0, 1.0) * min(leafLength, 1.0);
}

// How much an ellipse covers a point q px away from its center, whose axes are a px along a unit
// direction and b px across it.
fn ellipse(q: vec2f, direction: vec2f, a: f32, b: f32) -> f32 {
  let along = dot(q, direction);
  let across = q.x * direction.y - q.y * direction.x;
  let scaled = length(vec2f(along / max(a, 1e-6), across / max(b, 1e-6)));
  return clamp((1.0 - scaled) * min(a, b) + 0.5, 0.0, 1.0) * min(b, 1.0);
}

fn turnDirection(turns: f32) -> vec2f {
  return vec2f(cos(TAU * turns), sin(TAU * turns));
}

// The color of an adonis of the size at d px from its center and how much it covers there. The
// angle of d is given in turns from its first frond.
fn adonis(d: vec2f, turns: f32, id: u32, size: f32, flowerSize: f32) -> vec4f {
  let fronds = MIN_FRONDS + floor(2.0 * random(id, 10u));
  let frond = round(turns * fronds);
  let direction = turnDirection(frond / fronds - turns);
  // The frond in the coordinates where it points to +x.
  let q = vec2f(length(d) * direction.x, abs(length(d) * direction.y));
  let frondLength = size * mix(0.8, 1.0, random(id, 11u + u32(frond)));

  let s = q.x / max(frondLength, 1e-6);
  var cover = clamp(0.5 * RIB_WIDTH * (1.0 - s) - q.y + 0.5, 0.0, 1.0)
    * clamp(q.x + 0.5, 0.0, 1.0)
    * min(frondLength, 1.0);
  for (var i = 0u; i < LEAFLET_PAIRS; i++) {
    let a = (f32(i) + 1.0) / (f32(LEAFLET_PAIRS) + 1.0);
    let base = vec2f(frondLength * a, 0.0);
    let leaflet = frondLength * 0.4 * (1.0 - 0.5 * a);
    cover = max(cover, pointedLeaf(q - base, vec2f(0.6, 0.8), leaflet, 0.3));
  }
  let tipBase = vec2f(0.7 * frondLength, 0.0);
  let tip = pointedLeaf(q - tipBase, vec2f(1.0, 0.0), 0.35 * frondLength, 0.3);
  cover = max(cover, tip);
  var c = rgb(LEAF);

  let r = length(d);
  let petal = abs(cos(0.5 * PETALS * TAU * turns));
  let flower = flowerSize * (0.8 + 0.2 * sqrt(petal));
  let inFlower = clamp(flower - r + 0.5, 0.0, 1.0) * min(flower, 1.0);
  c = mix(c, rgb(PETAL), inFlower);
  cover = max(cover, inFlower);
  c = mix(c, rgb(FLOWER_CENTER), clamp(FLOWER_CENTER_SIZE * flowerSize - r + 0.5, 0.0, 1.0));
  return vec4f(c, cover);
}

// The color of a butterbur bud of the size at d px from its center and how much it covers there.
// The angle of d is given in turns from its first outer bract, which is at rotation turns.
fn butterbur(d: vec2f, turns: f32, rotation: f32, size: f32) -> vec4f {
  var outer = 0.0;
  var inner = 0.0;
  for (var i = 0.0; i < 2.0; i += 1.0) {
    let k = floor(turns * BRACTS) + i;
    let outerDirection = turnDirection(k / BRACTS + rotation);
    let outerCenter = 0.5 * size * outerDirection;
    outer = max(outer, ellipse(d - outerCenter, outerDirection, 0.5 * size, 0.36 * size));
    let l = floor(turns * BRACTS - 0.5) + i + 0.5;
    let innerDirection = turnDirection(l / BRACTS + rotation);
    let innerCenter = 0.28 * size * innerDirection;
    inner = max(inner, ellipse(d - innerCenter, innerDirection, 0.32 * size, 0.24 * size));
  }
  let bud = clamp(0.2 * size - length(d) + 0.5, 0.0, 1.0) * min(size, 1.0);
  var c = mix(mix(rgb(OUTER_BRACT), rgb(INNER_BRACT), inner), rgb(BUD), bud);
  return vec4f(c, max(outer, max(inner, bud)));
}

// The color of the plant of a cell at p and how much it covers p.
fn plant(p: vec2f, cell: vec2i) -> vec4f {
  let id = cellId(cell, 10u);
  let kind = random(id, 0u);
  let isAdonis = kind >= BUTTERBURS;
  if (isAdonis && kind >= BUTTERBURS + ADONISES * params.flowers) {
    return vec4f(0.0);
  }
  let radius = mix(MIN_PLANT, MAX_PLANT, random(id, 1u));
  let jitter = 2.0 * vec2f(random(id, 2u), random(id, 3u)) - 1.0;
  let center = (vec2f(cell) + 0.5 + (0.5 - radius / PLANT_CELL) * jitter) * PLANT_CELL;
  let d = p - center;
  if (dot(d, d) > radius * radius) {
    return vec4f(0.0);
  }

  // The plant comes out on the beat after the one on which the level passes its threshold.
  let field = meltField(center);
  let since = params.t - floor(levelSteps(field + PLANT_MARGIN)) - 1.0 - POP_DELAY * random(id, 4u);
  let shown = clamp((level(center) - field) / PLANT_MARGIN, 0.0, 1.0);
  let size = radius * min(pop(since), shown);
  let rotation = random(id, 5u);
  let turns = fract(atan2(d.y, d.x) / TAU - rotation);
  if (isAdonis) {
    let flowerSize = FLOWER * radius * min(pop(since - FLOWER_LAG), shown);
    return adonis(d, turns, id, size, flowerSize);
  }
  return butterbur(d, turns, rotation, size);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = position.xy;
  let field = meltField(p);
  let w = max(fwidth(field), 1e-6);
  let melt = level(p);
  let soil = clamp((melt - field) / w + 0.5, 0.0, 1.0);
  let snow = clamp((field - melt - RIM_WIDTH) / w + 0.5, 0.0, 1.0);
  var c = mix(mix(rgb(SOIL), rgb(RIM), 1.0 - soil), rgb(SNOW), snow);

  // A plant reaches at most half a cell from its center, so the 4 cells nearest to p are enough.
  let corner = vec2i(floor(p / PLANT_CELL - 0.5));
  for (var i = 0; i < 4; i++) {
    let plantColor = plant(p, corner + vec2i(i & 1, i >> 1));
    c = mix(c, plantColor.rgb, plantColor.a);
  }
  return vec4f(c, 1.0);
}
`;

/**
 * A snowfield seen from right above, where holes melt open to show the dark soil, and butterbur
 * buds and a few yellow adonis flowers come out of them. On each beat, the holes widen a step and
 * new plants spring open. On the last beat of the loop, the snow covers everything again. The macro
 * is how many adonis flowers there are.
 */
export const snowMelt: VideoProgram = fullscreenShaderProgram({
  id: "snow-melt",
  name: "snowMelt",
  loopBeats: LOOP_BEATS,
  fragmentWgsl: SNOW_MELT_WGSL,
});
