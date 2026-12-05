import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const POP_DOTS_WGSL = /* wgsl */ `
// On each beat, a dot pops up in each cell of CELL px. Its center is somewhere in the cell, and
// its radius is from MIN_RADIUS to MAX_RADIUS times CELL. The dots of the last LAYERS beats are
// drawn, and the color of the beat before them fills where none of them covers.
const CELL = 160.0;
const MIN_RADIUS = 0.6;
const MAX_RADIUS = 1.2;
const LAYERS = 3;
// A dot reaches its radius in POP_BEATS, overshooting it by about a tenth. It starts up to
// spread * SPREAD_BEATS after the beat, so that the latest dots are still in time for the next
// beat.
const POP_BEATS = 0.4;
const SPREAD_BEATS = 1.0 - POP_BEATS;
// The dots of a beat are in the color of the beat, or the color mixed with white by TINT or with
// black by SHADE.
const TINT = 0.45;
const SHADE = 0.3;
// Every dot moves at VELOCITY px per beat from where it was on its beat.
const VELOCITY = vec2f(21.0, 21.0);

struct Params {
  t: f32,
  spread: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

fn color(beat: i32) -> vec3f {
  var palette = array(
    0xff4f9au, 0xff4040u, 0xff8a1fu, 0xffd92eu, 0x8fe33bu, 0x2ed8e6u, 0x3d7bffu, 0x9b4dffu,
  );
  let c = palette[((beat % 8) + 8) % 8];
  return vec3f(f32((c >> 16u) & 255u), f32((c >> 8u) & 255u), f32(c & 255u)) / 255.0;
}

// https://jcgt.org/published/0009/03/02/
fn pcg4d(input: vec4u) -> vec4u {
  var v = input * 1664525u + 1013904223u;
  v.x += v.y * v.w;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v.w += v.y * v.z;
  v ^= v >> vec4u(16u);
  v.x += v.y * v.w;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v.w += v.y * v.z;
  return v;
}

// The back easing by Robert Penner, which goes over 1 by about a tenth before it settles at 1.
fn backOut(x: f32) -> f32 {
  let s = 1.70158;
  let y = x - 1.0;
  return 1.0 + (s + 1.0) * y * y * y + s * y * y;
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let t = params.t;
  let beat = i32(floor(t));

  // From the oldest beat to the latest, each dot is painted over the earlier ones.
  var c = color(beat - LAYERS);
  for (var age = LAYERS - 1; age >= 0; age--) {
    let b = beat - age;
    let base = color(b);
    var tones = array(base, mix(base, vec3f(1.0), TINT), mix(base, vec3f(0.0), SHADE));
    // In the frame where the dots of the beat stay still.
    let q = position.xy - VELOCITY * (t - f32(b));
    let cell = vec2i(floor(q / CELL));
    // Even with the overshoot, a dot reaches less than 2 cells beyond its own cell.
    for (var dy = -2; dy <= 2; dy++) {
      for (var dx = -2; dx <= 2; dx++) {
        let n = cell + vec2i(dx, dy);
        // The dots repeat every 8 beats with the loop.
        let h = pcg4d(vec4u(bitcast<vec2u>(n), u32(((b % 8) + 8) % 8), 0u));
        let r = vec4f(h >> vec4u(8u)) / 16777216.0;
        let center = (vec2f(n) + r.xy) * CELL;
        let start = f32(b) + params.spread * r.w * SPREAD_BEATS;
        let progress = clamp((t - start) / POP_BEATS, 0.0, 1.0);
        let radius = mix(MIN_RADIUS, MAX_RADIUS, r.z) * CELL * backOut(progress);
        let coverage = select(0.0, clamp(radius - length(q - center) + 0.5, 0.0, 1.0), radius > 0.0);
        c = mix(c, tones[(h.x ^ h.z) % 3u], coverage);
      }
    }
  }
  return vec4f(c, 1.0);
}
`;

/**
 * Dots that pop up all over the screen on each beat, over the dots of the earlier beats, while the
 * whole screen slowly moves down to the right. The dots of a beat are in shades of a color, going
 * through 8 colors. The macro is how spread out over the beat the dots pop up.
 */
export const popDots: VideoProgram = fullscreenShaderProgram({
  id: "pop-dots",
  name: "popDots",
  loopBeats: 8,
  fragmentWgsl: POP_DOTS_WGSL,
});
