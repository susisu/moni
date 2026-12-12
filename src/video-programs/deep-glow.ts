import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const LOOP_BEATS = 32;

const DEEP_GLOW_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const SIZE = vec2f(1920.0, 1080.0);
const LOOP_BEATS = ${LOOP_BEATS}.0;

const WATER_TOP = 0x03101au;
const WATER_BOTTOM = 0x000205u;
const GLOW = 0x46f0c8u;
const ACCENT = 0xff5ab4u;

// The particles are in PARTICLE_LAYERS layers from far to near, which are grids of cells of CELL
// px shifted from each other at random. In each layer, a cell has a particle at a random place in
// it with a probability from MIN_DENSITY with the macro = 0 to MAX_DENSITY with the macro = 1. The
// grid repeats every so many rows, which are PERIOD_STEP more in each nearer layer, and rises by
// that many rows in a loop. Each particle is at a random depth within its layer, and is
// NEAR_RADIUS to FAR_RADIUS px in radius and 1 to FAR_BRIGHTNESS times as bright from near to far.
// It goes around in a circle of PARTICLE_WOBBLE px 1 to 3 times in a loop. A particle is DIM times
// as bright as when it is lit, and gets LIT_GROWTH times larger and has a halo of HALO times its
// radius and HALO_ALPHA when it is lit.
const PARTICLE_LAYERS = 3;
const CELL = 60.0;
const PERIOD_STEP = 2;
const MIN_DENSITY = 0.107;
const MAX_DENSITY = 0.667;
const NEAR_RADIUS = 2.6;
const FAR_RADIUS = 0.7;
const FAR_BRIGHTNESS = 0.2;
const PARTICLE_WOBBLE = 6.0;
const DIM = 0.3;
const LIT_GROWTH = 0.6;
const HALO = 3.0;
const HALO_ALPHA = 0.3;
// The farthest that a particle with its halo reaches from its center, in px.
const REACH = HALO * (1.0 + LIT_GROWTH) * NEAR_RADIUS + 1.0;

// On each beat, a ripple spreads from a random point at RIPPLE_SPEED px per beat, and lights the
// particles that it passes, which fade back in LIT_BEATS. The ripple is a line RING_WIDTH px wide
// and RING_ALPHA, which fades out in RING_BEATS.
const RIPPLE_SPEED = 4400.0;
const LIT_BEATS = 1.2;
const RING_WIDTH = 2.0;
const RING_ALPHA = 0.25;
const RING_BEATS = 0.6;

// The jellyfish rise through the screen once in a loop. Each is at a fraction of the width, a
// depth, a fraction of the way up at the start, and pulses a number of times in a loop. A
// jellyfish is 1 to JELLY_FAR_SCALE times as large and 1 to JELLY_FAR_BRIGHTNESS times as bright
// from near to far, and sways by up to JELLY_SWAY px to the sides once in a loop. It rises faster
// by up to PUSH times as it squeezes its bell.
const JELLIES = 4u;
const JELLY_FAR_SCALE = 0.45;
const JELLY_FAR_BRIGHTNESS = 0.35;
const JELLY_SWAY = 40.0;
const PUSH = 0.8;
// The bell is BELL_WIDTH px wide on each side and BELL_HEIGHT px high, and gets SQUEEZE times
// narrower and STRETCH times higher as it squeezes. Its rim rises by RIM_RISE px at the middle. Its
// outline is LINE px wide, the line inside it INNER_SCALE times as large and INNER_ALPHA, and its
// face FILL. Its halo is HALO_STEPS px wide in two steps of HALO_ALPHAS. The rim is a line of
// RIM_LINE px in the accent color.
const BELL_WIDTH = 150.0;
const BELL_HEIGHT = 130.0;
const SQUEEZE = 0.18;
const STRETCH = 0.12;
const RIM_RISE = 22.0;
const LINE = 3.0;
const INNER_SCALE = vec2f(0.55, 0.6);
const INNER_ALPHA = 0.5;
const FILL = 0.12;
const HALO_STEPS = vec2f(8.0, 20.0);
const HALO_ALPHAS = vec2f(0.12, 0.05);
const RIM_LINE = 4.0;
// TENTACLES tentacles hang from the rim, TENTACLE_LINE px wide and MIN_TENTACLE to 1 times
// TENTACLE px long, and fade out toward their ends. They wave with the pulses by WAVE px at the rim
// and WAVE_GROWTH px more for each px down.
const TENTACLES = 8u;
const TENTACLE_LINE = 2.0;
const MIN_TENTACLE = 0.75;
const TENTACLE = 320.0;
const WAVE = 6.0;
const WAVE_GROWTH = 0.08;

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

fn direction(turns: f32) -> vec2f {
  return vec2f(cos(TAU * turns), sin(TAU * turns));
}

// How much a point d px from a line is on the line, which is width px wide.
fn band(d: f32, width: f32) -> f32 {
  return 1.0 - smoothstep(0.5 * width - 0.75, 0.5 * width + 0.75, abs(d));
}

// How much a point d px from the center of a disc is in it, which is r px in radius.
fn disc(d: f32, r: f32) -> f32 {
  return 1.0 - smoothstep(r - 0.75, r + 0.75, d);
}

fn rippleOrigin(beat: i32) -> vec2f {
  let b = u32(((beat % i32(LOOP_BEATS)) + i32(LOOP_BEATS)) % i32(LOOP_BEATS));
  return SIZE * mix(vec2f(0.15), vec2f(0.85), vec2f(random(b, 50u), random(b, 51u)));
}

// The ripples of this and the last beat, which are from origins and started since beats ago.
struct Ripples {
  origins: array<vec2f, 2>,
  since: vec2f,
}

fn currentRipples() -> Ripples {
  let beat = i32(floor(params.t));
  let since = params.t - f32(beat);
  return Ripples(array(rippleOrigin(beat), rippleOrigin(beat - 1)), vec2f(since, since + 1.0));
}

// How much the ripples light a point.
fn lit(p: vec2f, ripples: Ripples) -> f32 {
  var glow = 0.0;
  for (var k = 0; k < 2; k++) {
    let passed = ripples.since[k] - length(p - ripples.origins[k]) / RIPPLE_SPEED;
    if (passed >= 0.0) {
      let g = clamp(1.0 - passed / LIT_BEATS, 0.0, 1.0);
      glow = max(glow, g * g);
    }
  }
  return glow;
}

fn ring(q: vec2f) -> f32 {
  let beat = floor(params.t);
  let since = params.t - beat;
  let radius = since * RIPPLE_SPEED;
  let d = length(q - rippleOrigin(i32(beat))) - radius;
  return RING_ALPHA * (1.0 - smoothstep(0.0, RING_BEATS, since)) * band(d, RING_WIDTH);
}

struct Layer {
  index: i32,
  // How many rows the grid repeats every.
  period: i32,
  // Where the grid is moved to, in cells.
  offset: vec2f,
}

// How much the particle in cell c of a layer, if any, covers p, which is in cells of the layer.
fn particle(p: vec2f, c: vec2i, layer: Layer, ripples: Ripples) -> f32 {
  let row = ((c.y % layer.period) + layer.period) % layer.period;
  // The bits of the id from the lowest are whether the cell has a particle (10 bits), where the
  // particle is in the cell (6 bits each for x and y), its depth in the layer (4 bits), where it
  // starts to go around (4 bits), and how many times it goes around in a loop (2 bits).
  let id = hash((bitcast<u32>(c.x) * 0x9e3779b1u) ^ (u32(row) * 0x85ebca77u) ^ u32(layer.index));
  if (f32(id & 0x3ffu) / 1024.0 >= mix(MIN_DENSITY, MAX_DENSITY, params.density)) {
    return 0.0;
  }
  let place = vec2f(c) + (vec2f(vec2u(id >> 10u, id >> 16u) & vec2u(63u)) + 0.5) / 64.0;
  if (length(p - place) * CELL > REACH + PARTICLE_WOBBLE) {
    return 0.0;
  }
  let fractions = vec2f(vec2u(id >> 22u, id >> 26u) & vec2u(15u)) / 16.0;
  let turns = fractions.y + f32(1u + (id >> 30u) % 3u) * params.t / LOOP_BEATS;
  let center = place + PARTICLE_WOBBLE / CELL * direction(turns);
  let d = length(p - center) * CELL;
  if (d > REACH) {
    return 0.0;
  }
  let depth = 1.0 - (f32(layer.index) + fractions.x) / f32(PARTICLE_LAYERS);
  let radius = mix(NEAR_RADIUS, FAR_RADIUS, depth);
  let glow = lit((center - layer.offset) * CELL, ripples);
  let r = radius * (1.0 + LIT_GROWTH * glow);
  let core = disc(d, r);
  let brightness = mix(1.0, FAR_BRIGHTNESS, depth) * mix(DIM, 1.0, glow);
  return brightness * (core + HALO_ALPHA * glow * disc(d, HALO * r) * (1.0 - core));
}

// A particle with its halo is less than half a cell in radius, so that a point can be covered only
// by the particles in its cell and in the next cells on the sides that it is near.
fn particles(q: vec2f) -> f32 {
  let ripples = currentRipples();
  let minPeriod = i32(ceil(SIZE.y / CELL)) + 1;
  let near = (REACH + PARTICLE_WOBBLE) / CELL;
  var total = 0.0;
  for (var k = 0; k < PARTICLE_LAYERS; k++) {
    let period = minPeriod + PERIOD_STEP * k;
    let shift = vec2f(random(u32(k), 20u), random(u32(k), 21u));
    let layer = Layer(k, period, shift + vec2f(0.0, f32(period) * params.t / LOOP_BEATS));
    let p = q / CELL + layer.offset;
    let c = vec2i(floor(p));
    let f = p - floor(p);
    let after = select(vec2i(0), vec2i(1), f > vec2f(1.0 - near));
    let side = select(after, vec2i(-1), f < vec2f(near));
    total += particle(p, c, layer, ripples);
    if (side.x != 0) {
      total += particle(p, c + vec2i(side.x, 0), layer, ripples);
    }
    if (side.y != 0) {
      total += particle(p, c + vec2i(0, side.y), layer, ripples);
      if (side.x != 0) {
        total += particle(p, c + side, layer, ripples);
      }
    }
  }
  return total;
}

// The x as a fraction of the width, the depth, the fraction of the way up at the start, and the
// pulses in a loop of each jellyfish.
fn jellyParams(i: u32) -> vec4f {
  var jellies = array(
    vec4f(0.22, 0.1, 0.0, 14.0),
    vec4f(0.7, 0.35, 0.55, 17.0),
    vec4f(0.46, 0.7, 0.3, 12.0),
    vec4f(0.86, 0.9, 0.8, 19.0),
  );
  return jellies[i];
}

// The y of the rim at x, relative to the middle of the rim, with y down.
fn rimY(x: f32, w: f32) -> f32 {
  let u = clamp(x / w, -1.0, 1.0);
  return -RIM_RISE * (1.0 - u * u);
}

// The distance from p to an ellipse of radii r, roughly.
fn ellipse(p: vec2f, r: vec2f) -> f32 {
  let k0 = length(p / r);
  let k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-6);
}

fn jelly(q: vec2f, i: u32) -> vec3f {
  let j = jellyParams(i);
  let t = params.t;
  let scale = mix(1.0, JELLY_FAR_SCALE, j.y);
  let phase = TAU * j.w * t / LOOP_BEATS + f32(i);
  let squeeze = pow(0.5 + 0.5 * cos(phase), 3.0);
  let w = BELL_WIDTH * (1.0 - SQUEEZE * squeeze);
  let h = BELL_HEIGHT * (1.0 + STRETCH * squeeze);

  let top = BELL_HEIGHT * (1.0 + STRETCH) + HALO_STEPS.y;
  let bottom = TENTACLE + HALO_STEPS.y;
  let span = SIZE.y + (top + bottom) * scale;
  let up = fract(j.z + t / LOOP_BEATS + PUSH * sin(phase) / (TAU * j.w));
  let x = j.x * SIZE.x + JELLY_SWAY * sin(TAU * t / LOOP_BEATS + 1.7 * f32(i));
  // p is relative to the middle of the rim, in px of the jellyfish at its nearest. The distances
  // for anti-aliasing below are multiplied by scale to be in px on the screen.
  let p = (q - vec2f(x, SIZE.y + bottom * scale - up * span)) / scale;
  let side = w + max(HALO_STEPS.y, WAVE + WAVE_GROWTH * TENTACLE + TENTACLE_LINE);
  if (abs(p.x) > side || p.y < -top || p.y > bottom) {
    return vec3f(0.0);
  }

  let rim = rimY(p.x, w);
  let aboveRim = smoothstep(-0.75, 0.75, (rim - p.y) * scale);
  let outer = ellipse(p, vec2f(w, h)) * scale;
  let inner = ellipse(p, INNER_SCALE * vec2f(w, h)) * scale;
  let inside = 1.0 - smoothstep(-0.75, 0.75, outer);
  let halo = select(
    0.0,
    select(HALO_ALPHAS.y, HALO_ALPHAS.x, outer < HALO_STEPS.x),
    outer > 0.0 && outer < HALO_STEPS.y && p.y < 0.0,
  );
  var glow = (FILL * inside + band(outer, LINE) + INNER_ALPHA * band(inner, LINE)) * aboveRim;
  glow += halo * (1.0 - inside);

  for (var n = 0u; n < TENTACLES; n++) {
    let u = 2.0 * (f32(n) + 0.5) / f32(TENTACLES) - 1.0;
    let x0 = 0.85 * w * u;
    let y = p.y - rimY(x0, w);
    let length = TENTACLE * mix(MIN_TENTACLE, 1.0, random(i * TENTACLES + n, 60u));
    if (y >= 0.0 && y <= length) {
      let wave = (WAVE + WAVE_GROWTH * y) * sin(0.035 * y - phase + 1.3 * f32(n));
      let center = x0 * (1.0 - 0.2 * y / length) + wave;
      glow += band((p.x - center) * scale, TENTACLE_LINE) * (1.0 - y / length);
    }
  }

  let edge = smoothstep(-0.75, 0.75, (w - abs(p.x)) * scale);
  let accent = band((p.y - rim) * scale, RIM_LINE) * edge;
  let brightness = mix(1.0, JELLY_FAR_BRIGHTNESS, j.y);
  return brightness * (glow * rgb(GLOW) + accent * rgb(ACCENT));
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let q = position.xy;
  var c = mix(rgb(WATER_TOP), rgb(WATER_BOTTOM), q.y / SIZE.y);
  c += (particles(q) + ring(q)) * rgb(GLOW);
  for (var i = 0u; i < JELLIES; i++) {
    c += jelly(q, i);
  }
  return vec4f(min(c, vec3f(1.0)), 1.0);
}
`;

/**
 * The dark deep sea, with glowing particles that drift up at different depths, and a few large
 * jellyfish that rise slowly, each pulsing its bell at its own pace, with glowing outlines and
 * tentacles. On each beat, a ripple spreads from a random point and lights the particles it
 * passes, which fade back. The macro is how many particles there are.
 */
export const deepGlow: VideoProgram = fullscreenShaderProgram({
  id: "deep-glow",
  name: "deepGlow",
  loopBeats: LOOP_BEATS,
  fragmentWgsl: DEEP_GLOW_WGSL,
});
