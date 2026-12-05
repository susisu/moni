import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const RIPPLES_WGSL = /* wgsl */ `
const SIZE = vec2f(1920.0, 1080.0);
const COLOR = vec3f(1.0, 1.0, 1.0);
const STROKE_WIDTH = 3.0;
// Drops fall at the start of each slot, which is a quarter of a beat. The loop of 8 beats has SLOTS
// slots.
const SLOTS_PER_BEAT = 4;
const SLOTS = 32;
// The number of drops in a slot goes from WEAK_DROPS with density = 0 to STRONG_DROPS with
// density = 1. It is ACCENT times as many in the slot at the start of a beat, and at most MAX_DROPS.
// A fractional number of drops means that each drop beyond the integer part falls by chance.
const WEAK_DROPS = 0.5;
const STRONG_DROPS = 3.0;
const ACCENT = 2.0;
const MAX_DROPS = 8;
// Drops fade in and out over this range of the number of drops, so that they do not pop when the
// density changes.
const DROP_FADE = 0.2;
// A ripple grows to MAX_RADIUS px and fades out over LIFE_BEATS. The inner ring follows the outer one
// INNER_LAG_BEATS behind, at INNER_OPACITY.
const MAX_RADIUS = 160.0;
const LIFE_BEATS = 1.5;
const INNER_LAG_BEATS = 0.2;
const INNER_OPACITY = 0.6;
// The number of slots, including the current one, to look at for ripples. It must cover
// LIFE_BEATS + INNER_LAG_BEATS.
const LIVE_SLOTS = 8;

struct Params {
  t: f32,
  density: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

fn hash(n: u32) -> f32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  x = (x >> 22u) ^ x;
  return f32(x) / 4294967295.0;
}

fn coverage(d: f32) -> f32 {
  return clamp(0.5 - d, 0.0, 1.0);
}

// Opacity of the ring at the pixel p, of a ripple centered at c, age beats after the drop fell.
fn ring(p: vec2f, c: vec2f, age: f32) -> f32 {
  if (age < 0.0 || age >= LIFE_BEATS) {
    return 0.0;
  }
  let x = age / LIFE_BEATS;
  let radius = MAX_RADIUS * (1.0 - (1.0 - x) * (1.0 - x));
  let opacity = (1.0 - x) * (1.0 - x);
  return opacity * coverage(abs(length(p - c) - radius) - STROKE_WIDTH / 2.0);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let t = params.t;
  let currentSlot = i32(floor(t * f32(SLOTS_PER_BEAT)));
  var alpha = 0.0;
  for (var j = 0; j < LIVE_SLOTS; j++) {
    // Slots before the start of the loop are those at the end of the previous loop.
    let unwrapped = currentSlot - j;
    let slot = u32(((unwrapped % SLOTS) + SLOTS) % SLOTS);
    let age = t - f32(unwrapped) / f32(SLOTS_PER_BEAT);
    let accent = select(1.0, ACCENT, slot % u32(SLOTS_PER_BEAT) == 0u);
    let drops = mix(WEAK_DROPS, STRONG_DROPS, params.density) * accent;
    for (var i = 0; i < MAX_DROPS; i++) {
      if (f32(i) >= drops) {
        break;
      }
      let seed = (slot * u32(MAX_DROPS) + u32(i)) * 3u;
      let threshold = f32(i) + hash(seed);
      let visibility = clamp((drops - threshold) / DROP_FADE, 0.0, 1.0);
      if (visibility <= 0.0) {
        continue;
      }
      let c = vec2f(hash(seed + 1u), hash(seed + 2u)) * SIZE;
      let outer = ring(position.xy, c, age);
      let inner = INNER_OPACITY * ring(position.xy, c, age - INNER_LAG_BEATS);
      alpha += visibility * (outer + inner);
    }
  }
  return vec4f(COLOR, 1.0) * min(alpha, 1.0);
}
`;

/**
 * Ripples spreading out from drops that fall at random places, like rain on the ground. Drops fall
 * every quarter of a beat, and more of them fall at the start of each beat. The macro is how many
 * drops fall.
 */
export const ripples: VideoProgram = fullscreenShaderProgram({
  id: "ripples",
  name: "ripples",
  loopBeats: 8,
  fragmentWgsl: RIPPLES_WGSL,
});
