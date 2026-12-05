import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const WAVY_STRIPES_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const HEIGHT = 1080.0;
// The bands are stacked from the top, with the borders between them around equal intervals. The
// top band is the color of the beat mixed with white by TOP_TINT, and the bottom one is mixed with
// black by BOTTOM_SHADE.
const BANDS = 7;
const TOP_TINT = 0.6;
const BOTTOM_SHADE = 0.5;
const OUTLINE_COLOR = vec3f(0.0);
const OUTLINE_WIDTH = 6.0;
// Each border is a sum of two waves, which go in opposite directions and repeat every 8 beats. A
// border is ahead of the one above it by BORDER_PHASES.
const WAVE_NUMBERS = vec2f(TAU / 1200.0, TAU / 700.0);
const ANGULAR_SPEEDS = vec2f(TAU / 8.0, -TAU * 2.0 / 8.0);
const WEIGHTS = vec2f(1.0, 0.5) / 1.5;
const BORDER_PHASES = vec2f(0.5, -0.7);
// The amplitude of the waves goes from LOW_AMPLITUDE px with waviness = 0 to HIGH_AMPLITUDE px with
// waviness = 1. On each beat, KICK px is added to it with a damped wobble, which goes back and
// forth WOBBLES times and is gone at the end of the beat.
const LOW_AMPLITUDE = 20.0;
const HIGH_AMPLITUDE = 120.0;
const KICK = 60.0;
const WOBBLES = 2.0;
const WOBBLE_DECAY = 4.0;

struct Params {
  t: f32,
  waviness: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

fn color(beat: i32) -> vec3f {
  var palette = array(
    0xff4f9au, 0xff4040u, 0xff8a1fu, 0xffd92eu, 0x8fe33bu, 0x2ed8e6u, 0x3d7bffu, 0x9b4dffu,
  );
  let c = palette[((beat % 8) + 8) % 8];
  return vec3f(f32((c >> 16u) & 255u), f32((c >> 8u) & 255u), f32(c & 255u)) / 255.0;
}

fn bandColor(base: vec3f, band: i32) -> vec3f {
  let s = mix(TOP_TINT, -BOTTOM_SHADE, f32(band) / f32(BANDS - 1));
  return select(mix(base, vec3f(0.0), -s), mix(base, vec3f(1.0), s), s > 0.0);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let t = params.t;
  let u = fract(t);
  let wobble = exp(-WOBBLE_DECAY * u) * sin(TAU * WOBBLES * u);
  let amplitude = mix(LOW_AMPLITUDE, HIGH_AMPLITUDE, params.waviness) + KICK * wobble;
  let base = color(i32(floor(t)));

  // From the top band to the bottom, each band is painted below its upper border.
  var c = bandColor(base, 0);
  var outline = 0.0;
  for (var j = 0; j < BANDS - 1; j++) {
    let phases = WAVE_NUMBERS * position.x + ANGULAR_SPEEDS * t + BORDER_PHASES * f32(j);
    let y = HEIGHT * f32(j + 1) / f32(BANDS) + amplitude * dot(WEIGHTS, sin(phases));
    let slope = amplitude * dot(WEIGHTS * WAVE_NUMBERS, cos(phases));
    // The vertical distance divided by this is the distance to the border in px.
    let d = (position.y - y) / sqrt(1.0 + slope * slope);
    c = mix(c, bandColor(base, j + 1), clamp(d + 0.5, 0.0, 1.0));
    outline = max(outline, clamp(OUTLINE_WIDTH / 2.0 + 0.5 - abs(d), 0.0, 1.0));
  }
  return vec4f(mix(c, OUTLINE_COLOR, outline), 1.0);
}
`;

/**
 * Bands across the screen in shades of a color, with wavy borders that keep flowing. On each beat,
 * the color changes to the next of 8 colors, and the borders wobble. The macro is how high the
 * waves are.
 */
export const wavyStripes: VideoProgram = fullscreenShaderProgram({
  id: "wavy-stripes",
  name: "wavyStripes",
  loopBeats: 8,
  fragmentWgsl: WAVY_STRIPES_WGSL,
});
