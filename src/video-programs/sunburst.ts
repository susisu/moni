import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const SUNBURST_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const CENTER = vec2f(960.0, 540.0);
// The rays alternate between the color of the beat and its tint, which is the color mixed with
// white by TINT.
const TINT = 0.45;
const RAYS = 16.0;
// The rays make a quarter turn in 8 beats, which is a whole number of pairs of rays so that the
// pattern does not jump when t jumps back.
const TURN_PER_BEAT = TAU / 4.0 / 8.0;
// The rings are RING_PERIOD px apart and flow outward by a period in RING_BEATS, which must divide
// 8.
const RING_PERIOD = 240.0;
const RING_BEATS = 2.0;
// On each beat, the new color spreads from the center in a circle, which reaches WIPE_RADIUS px in
// WIPE_BEATS. WIPE_RADIUS must be beyond the corners of the screen.
const WIPE_RADIUS = 1110.0;
const WIPE_BEATS = 0.5;

struct Params {
  t: f32,
  // The rings are ringWidth times half of RING_PERIOD wide.
  ringWidth: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

fn color(beat: u32) -> vec3f {
  var palette = array(
    0xff4f9au, 0xff4040u, 0xff8a1fu, 0xffd92eu, 0x8fe33bu, 0x2ed8e6u, 0x3d7bffu, 0x9b4dffu,
  );
  let c = palette[beat % 8u];
  return vec3f(f32((c >> 16u) & 255u), f32((c >> 8u) & 255u), f32(c & 255u)) / 255.0;
}

// The integral from 0 to x of a function that is 1 where fract(x) < duty and 0 elsewhere.
fn stripeIntegral(x: f32, duty: f32) -> f32 {
  return floor(x) * duty + min(fract(x), duty);
}

// The average of the function above over a pixel that is w wide around x, which smooths the edges
// of the stripes and fades the stripes narrower than a pixel.
fn stripe(x: f32, w: f32, duty: f32) -> f32 {
  return (stripeIntegral(x + w / 2.0, duty) - stripeIntegral(x - w / 2.0, duty)) / w;
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = position.xy - CENTER;
  let r = max(length(p), 1e-3);
  let t = params.t;

  // A period of the rays is a pair of them, which spans 2 / RAYS of a turn.
  let rayPeriod = TAU * 2.0 / RAYS;
  let ray = stripe((atan2(p.y, p.x) - TURN_PER_BEAT * t) / rayPeriod, 1.0 / (r * rayPeriod), 0.5);
  let ringPosition = r / RING_PERIOD - t / RING_BEATS;
  let ring = stripe(ringPosition, 1.0 / RING_PERIOD, params.ringWidth * 0.5);
  // Where a ring crosses a ray, the color and the tint are swapped.
  let tinted = ray + ring - 2.0 * ray * ring;

  let beat = u32(floor(t));
  let current = color(beat);
  let previous = color(beat + 7u);
  let wipe = WIPE_RADIUS * min(fract(t) / WIPE_BEATS, 1.0);
  let c = mix(
    mix(previous, vec3f(1.0), TINT * tinted),
    mix(current, vec3f(1.0), TINT * tinted),
    clamp(wipe - r + 0.5, 0.0, 1.0),
  );
  return vec4f(c, 1.0);
}
`;

/**
 * Rays of a color and its tint that spread from the center of the screen and keep turning. On each
 * beat, the next color spreads from the center in a circle, going through 8 colors. The macro is
 * how wide the rings are that flow outward across the rays and swap the color and the tint.
 */
export const sunburst: VideoProgram = fullscreenShaderProgram({
  id: "sunburst",
  name: "sunburst",
  loopBeats: 8,
  fragmentWgsl: SUNBURST_WGSL,
});
