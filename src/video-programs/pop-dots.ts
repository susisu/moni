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

// backOut increases up to x = PEAK, where it is at its largest.
const PEAK = 0.5801;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let t = params.t;
  let beat = i32(floor(t));

  // From the latest beat to the oldest, each dot is painted under the later ones, until the pixel
  // is fully covered.
  var c = vec3f(0.0);
  var rest = 1.0;
  for (var age = 0; age < LAYERS; age++) {
    let b = beat - age;
    let base = color(b);
    var tones = array(base, mix(base, vec3f(1.0), TINT), mix(base, vec3f(0.0), SHADE));
    // In the frame where the dots of the beat stay still.
    let q = position.xy - VELOCITY * (t - f32(b));
    // How far from the pixel the center of a dot of the beat that covers it can be now.
    let reach = MAX_RADIUS * CELL * backOut(min((t - f32(b)) / POP_BEATS, PEAK)) + 0.5;
    let lo = vec2i(floor((q - reach) / CELL));
    let hi = vec2i(floor((q + reach) / CELL));
    // Among the dots of a beat, the dot of a lower cell, or of a cell to the right in the same row,
    // is over the other.
    for (var ny = hi.y; ny >= lo.y; ny--) {
      for (var nx = hi.x; nx >= lo.x; nx--) {
        let n = vec2i(nx, ny);
        let d = max(abs(q - (vec2f(n) + 0.5) * CELL) - 0.5 * CELL, vec2f(0.0));
        if (dot(d, d) >= reach * reach) {
          continue;
        }
        // The dots repeat every 8 beats with the loop.
        let h = pcg4d(vec4u(bitcast<vec2u>(n), u32(((b % 8) + 8) % 8), 0u));
        let r = vec4f(h >> vec4u(8u)) / 16777216.0;
        let center = (vec2f(n) + r.xy) * CELL;
        let start = f32(b) + params.spread * r.w * SPREAD_BEATS;
        let progress = clamp((t - start) / POP_BEATS, 0.0, 1.0);
        let radius = mix(MIN_RADIUS, MAX_RADIUS, r.z) * CELL * backOut(progress);
        let coverage = select(0.0, clamp(radius - length(q - center) + 0.5, 0.0, 1.0), radius > 0.0);
        c += rest * coverage * tones[(h.x ^ h.z) % 3u];
        rest *= 1.0 - coverage;
        if (rest == 0.0) {
          return vec4f(c, 1.0);
        }
      }
    }
  }
  return vec4f(c + rest * color(beat - LAYERS), 1.0);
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
