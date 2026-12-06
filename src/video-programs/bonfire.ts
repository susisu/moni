import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const LOOP_BEATS = 16;

const BONFIRE_WGSL = /* wgsl */ `
const PI = 3.14159265;
const TAU = 6.28318531;

const SIZE = vec2f(1920.0, 1080.0);
const LOOP_BEATS = ${LOOP_BEATS}.0;

const SKY_TOP = 0x141b33u;
const SKY_BOTTOM = 0x05060au;
const GLOW = 0x6a2a10u;
const RED = 0xc8321eu;
const ORANGE = 0xf07a1eu;
const CORE = 0xffe08au;
const SNOW = vec3f(1.0);

// The flame stands at the center of the screen on its base BASE px from the top, and is height px
// high, which goes from LOW_HEIGHT with intensity = 0 to HIGH_HEIGHT with intensity = 1. It is up
// to WIDTH px wide on each side of its center, and narrows toward its tip. Below the base, it is
// rounded off in ROUND times its height.
const BASE = 960.0;
const LOW_HEIGHT = 600.0;
const HIGH_HEIGHT = 850.0;
const WIDTH = 260.0;
const ROUND = 0.12;
// The flame is painted where a field is above the levels in red, orange, and the core color. The
// field is how far a point is inside the outline in WIDTH px, but at most TIP times how far it is
// below the tip in the height, and BOTTOM times how far it is above the bottom in ROUND times the
// height. It is shifted by a noise that rises NOISE_RISE cells in a loop, by up to about
// NOISE_AMOUNT near the base and more toward the tip. The noise repeats every NOISE_PERIOD cells of
// NOISE_CELL px vertically. The upper part of the flame also sways by up to SWAY px.
const LEVELS = vec3f(0.0, 0.35, 0.65);
const TIP = 1.5;
const BOTTOM = 4.0;
const NOISE_CELL = 160.0;
const NOISE_PERIOD = 16;
const NOISE_RISE = 32.0;
const NOISE_AMOUNT = 0.5;
const SWAY = 40.0;
// The glow around the flame is a Gaussian of GLOW_RADIUS px around a point GLOW_CENTER times the
// height above the base, which mixes the sky with GLOW by up to GLOW_STRENGTH.
const GLOW_RADIUS = 500.0;
const GLOW_CENTER = 0.3;
const GLOW_STRENGTH = 0.9;
// On each beat, the flame gets higher by up to SURGE times its height, and the glow gets larger by
// up to GLOW_SURGE times its radius. They are the largest at a quarter of the beat and come back by
// the end of the beat.
const SURGE = 0.25;
const GLOW_SURGE = 1.2;

// SPARKS sparks keep rising, of which LOW_SPARKS of all with intensity = 0 to all with
// intensity = 1 are shown. A spark rises from a random place in the lower half of the flame, by
// MIN_SPARK_RISE to MAX_SPARK_RISE px in its life, which is 1 to 2 beats. It turns from the core
// color to red and fades out.
const SPARKS = 40u;
const LOW_SPARKS = 0.3;
const SPARK_RADIUS = 3.0;
const MIN_SPARK_RISE = 400.0;
const MAX_SPARK_RISE = 900.0;
// On each beat, BURST more sparks rise from the flame to around the top of the screen, spreading
// out by up to BURST_SPREAD px on each side, and fade out in BURST_BEATS.
const BURST = 30u;
const BURST_SPREAD = 400.0;
const BURST_BEATS = 0.8;

// The snowflakes are in SNOW_LAYERS layers. In each layer, they are on a grid of cells, at most one
// in each, and fall by a whole number of times the height of the screen in a loop. Each of them
// sways by up to SNOW_SWAY times the size of a cell. A cell has a snowflake with a probability of
// SNOW_DENSITY times a fraction from LOW_SNOW with intensity = 0 to 1 with intensity = 1.
const SNOW_LAYERS = 3u;
const SNOW_SWAY = 0.1;
const SNOW_DENSITY = 0.5;
const LOW_SNOW = 0.25;

struct Params {
  t: f32,
  intensity: f32,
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

fn wrap(n: i32, period: i32) -> i32 {
  return ((n % period) + period) % period;
}

// Perlin noise that repeats every period cells along the y axis.
fn perlin(p: vec2f, period: i32, seed: u32) -> f32 {
  let cell = vec2i(floor(p));
  let f = fract(p);
  let s = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  var corners: array<f32, 4>;
  for (var i = 0; i < 4; i++) {
    let offset = vec2i(i & 1, i >> 1);
    let c = cell + offset;
    let h = hash(bitcast<u32>(c.x) + hash(u32(wrap(c.y, period)) + hash(seed)));
    let angle = TAU * f32(h >> 8u) / 16777216.0;
    corners[i] = dot(vec2f(cos(angle), sin(angle)), f - vec2f(offset));
  }
  return mix(mix(corners[0], corners[1], s.x), mix(corners[2], corners[3], s.x), s.y);
}

fn flame(p: vec2f, height: f32) -> f32 {
  let t = params.t;
  let x = p.x - SIZE.x / 2.0;
  let h = BASE - p.y;
  let v = h / height;
  let q = vec2f(x, h - NOISE_RISE * NOISE_CELL * t / LOOP_BEATS) / NOISE_CELL;
  let noise = perlin(q, NOISE_PERIOD, 0u) + 0.5 * perlin(2.0 * q, 2 * NOISE_PERIOD, 1u);
  let sway = SWAY * max(v, 0.0) * sin(TAU * 4.0 * t / LOOP_BEATS + h / 300.0);
  let shape = select(
    pow(max(1.0 - v, 1e-6), 0.7),
    sqrt(max(1.0 - (v / ROUND) * (v / ROUND), 0.0)),
    v < 0.0,
  );
  let inside = min(shape - abs(x - sway) / WIDTH, min((1.0 - v) * TIP, (v / ROUND + 1.0) * BOTTOM));
  return inside + NOISE_AMOUNT * noise * (0.3 + max(v, 0.0));
}

fn coverage(f: f32, level: f32, w: f32) -> f32 {
  return clamp((f - level) / w + 0.5, 0.0, 1.0);
}

fn disc(p: vec2f, center: vec2f, radius: f32) -> f32 {
  return clamp(radius - length(p - center) + 0.5, 0.0, 1.0);
}

// The size of the cells in px, the number of times the snowflakes fall by the height of the screen
// in a loop, the largest radius of them in px, and their opacity, from the farthest layer.
fn snowLayer(i: u32) -> vec4f {
  var layers = array(
    vec4f(72.0, 1.0, 2.5, 0.5),
    vec4f(108.0, 2.0, 3.5, 0.75),
    vec4f(180.0, 3.0, 5.0, 0.9),
  );
  return layers[i];
}

fn snow(p: vec2f) -> f32 {
  let t = params.t;
  let density = SNOW_DENSITY * mix(LOW_SNOW, 1.0, params.intensity);
  var cover = 0.0;
  for (var i = 0u; i < SNOW_LAYERS; i++) {
    let layer = snowLayer(i);
    let size = layer.x;
    let rows = i32(SIZE.y / size);
    let q = p - vec2f(0.0, layer.y * SIZE.y * t / LOOP_BEATS);
    let cell = vec2i(floor(q / size));
    let id = hash(bitcast<u32>(cell.x) + hash(u32(wrap(cell.y, rows)) + hash(i)));
    if (random(id, 0u) >= density) {
      continue;
    }
    let turns = select(1.0, 2.0, random(id, 1u) < 0.5);
    let sway = SNOW_SWAY * size * sin(TAU * (random(id, 2u) + turns * t / LOOP_BEATS));
    let center = (vec2f(cell) + 0.15 + 0.7 * vec2f(random(id, 3u), random(id, 4u))) * size
      + vec2f(sway, 0.0);
    let radius = layer.z * mix(0.6, 1.0, random(id, 5u));
    cover = max(cover, layer.w * disc(q, center, radius));
  }
  return cover;
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = position.xy;
  let t = params.t;
  let u = t - floor(t);
  let surge = sin(PI * sqrt(u));
  let height = mix(LOW_HEIGHT, HIGH_HEIGHT, params.intensity) * (1.0 + SURGE * surge);
  let base = vec2f(SIZE.x / 2.0, BASE);

  var c = mix(rgb(SKY_TOP), rgb(SKY_BOTTOM), p.y / SIZE.y);
  let glowRadius = GLOW_RADIUS * (1.0 + GLOW_SURGE * surge);
  let glow = length(p - base + vec2f(0.0, GLOW_CENTER * height)) / glowRadius;
  c = mix(c, rgb(GLOW), GLOW_STRENGTH * exp(-glow * glow));
  c = mix(c, SNOW, snow(p));

  let f = flame(p, height);
  let w = max(fwidth(f), 1e-4);
  c = mix(c, rgb(RED), coverage(f, LEVELS.x, w));
  c = mix(c, rgb(ORANGE), coverage(f, LEVELS.y, w));
  c = mix(c, rgb(CORE), coverage(f, LEVELS.z, w));

  let sparks = mix(LOW_SPARKS, 1.0, params.intensity);
  for (var i = 0u; i < SPARKS; i++) {
    if (random(i, 10u) >= sparks) {
      continue;
    }
    let lives = 8.0 + 4.0 * f32(hash(i + hash(11u)) % 3u);
    let age = t * lives / LOOP_BEATS + random(i, 12u);
    let life = hash(i + hash(u32(floor(age) % lives)));
    let a = fract(age);
    let start = vec2f(
      (2.0 * random(life, 0u) - 1.0) * WIDTH * 0.7,
      -0.5 * height * random(life, 1u),
    );
    let rise = mix(MIN_SPARK_RISE, MAX_SPARK_RISE, random(life, 2u)) * a;
    let drift = 40.0 * sin(TAU * (1.5 * a + random(life, 3u)));
    let center = base + start + vec2f(drift, -rise);
    c = mix(c, mix(rgb(CORE), rgb(RED), a), (1.0 - a) * disc(p, center, SPARK_RADIUS));
  }

  let beat = u32(floor(t));
  let a = u / BURST_BEATS;
  if (a < 1.0) {
    for (var i = 0u; i < BURST; i++) {
      let id = hash(beat * BURST + i);
      let start = vec2f(
        (2.0 * random(id, 0u) - 1.0) * WIDTH * 0.5,
        -height * mix(0.3, 0.8, random(id, 1u)),
      );
      let reach = (BASE + start.y) * mix(0.7, 1.0, random(id, 2u));
      let spread = (2.0 * random(id, 3u) - 1.0) * BURST_SPREAD * a;
      let center = base + start + vec2f(spread, -reach * (1.0 - (1.0 - a) * (1.0 - a)));
      c = mix(c, mix(rgb(CORE), rgb(RED), a), (1.0 - a) * disc(p, center, SPARK_RADIUS));
    }
  }
  return vec4f(c, 1.0);
}
`;

/**
 * A large bonfire at the center of a winter night, in flat layers of red, orange, and yellow that
 * keep flickering, with a warm glow around it, sparks rising, and snow falling. On each beat, the
 * flame flares up, the glow spreads over the screen, and a burst of sparks rises to the top. The
 * macro is how high the flame is and how many sparks keep rising.
 */
export const bonfire: VideoProgram = fullscreenShaderProgram({
  id: "bonfire",
  name: "bonfire",
  loopBeats: LOOP_BEATS,
  fragmentWgsl: BONFIRE_WGSL,
});
