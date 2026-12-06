import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const SLICE_PANELS_WGSL = /* wgsl */ `
const CENTER = vec2f(960.0, 540.0);
// The bands go along ALONG, which is tilted by 30 degrees from the vertical, and lie side by side
// across ACROSS. Both the bands and their length span EXTENT px on either side of the center, which
// is half of the diagonal of the screen.
const ALONG = vec2f(0.5, -0.8660254);
const ACROSS = vec2f(0.8660254, 0.5);
const EXTENT = 1102.0;
const BANDS = 5;
// On each beat, a panel of the next color slides into each band in SLIDE_BEATS. The bands start to
// slide one after another from the left, the last one stagger beats after the first, where stagger
// goes from 0 with stagger = 0 to MAX_STAGGER_BEATS with stagger = 1. A panel must have slid in by
// the next beat.
const SLIDE_BEATS = 0.5;
const MAX_STAGGER_BEATS = 0.5;
// Every other band is darker by DARKER.
const DARKER = 0.82;
// The panels have lines across them, HATCH_WIDTH px wide and HATCH_PERIOD px apart, darker by
// HATCH_DARKER. The lines flow along the bands by a period in HATCH_PERIOD_BEATS, which must divide
// 8.
const HATCH_WIDTH = 4.0;
const HATCH_PERIOD = 32.0;
const HATCH_DARKER = 0.85;
const HATCH_PERIOD_BEATS = 2.0;

struct Params {
  t: f32,
  stagger: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

fn color(beat: u32) -> vec3f {
  var colors = array(
    vec3f(0.95, 0.76, 0.19),
    vec3f(1.0),
    vec3f(0.95, 0.76, 0.19),
    vec3f(0.38),
  );
  return colors[beat % 4u];
}

// The integral from 0 to x of a function that is 1 where fract(x) < duty and 0 elsewhere.
fn stripeIntegral(x: f32, duty: f32) -> f32 {
  return floor(x) * duty + min(fract(x), duty);
}

// The average of the function above over a pixel that is w wide around x, which smooths the edges
// of the stripes.
fn stripe(x: f32, w: f32, duty: f32) -> f32 {
  return (stripeIntegral(x + w / 2.0, duty) - stripeIntegral(x - w / 2.0, duty)) / w;
}

// The direction in which the panels slide into the band k along ALONG: 1 for upward and -1 for
// downward.
fn direction(k: i32) -> f32 {
  return select(1.0, -1.0, k % 2 == 0);
}

// How much a panel is darkened by the lines at x px along it from its front.
fn hatch(x: f32) -> f32 {
  let line = stripe(x / HATCH_PERIOD, 1.0 / HATCH_PERIOD, HATCH_WIDTH / HATCH_PERIOD);
  return mix(1.0, HATCH_DARKER, line);
}

// The color of the band k at the position along it, where the panel of the beat has slid in by
// progress in [0, 1], and the one of the previous beat has slid in all the way.
fn band(k: i32, along: f32, t: f32, beat: u32, progress: f32) -> vec3f {
  let dir = direction(k);
  // The front of the panel goes from one end of the band to the other, and the lines on the panel
  // move with it.
  let front = dir * EXTENT * (2.0 * progress - 1.0);
  let flow = dir * HATCH_PERIOD * t / HATCH_PERIOD_BEATS;
  let darker = select(1.0, DARKER, k % 2 == 1);
  let current = color(beat) * darker * hatch(along - front - flow);
  let previous = color(beat + 3u) * darker * hatch(along - dir * EXTENT - flow);
  // How far the pixel is behind the front, which is in the panel where it is positive.
  let behind = dir * (front - along);
  return mix(previous, current, clamp(behind + 0.5, 0.0, 1.0));
}

fn slide(k: i32, u: f32, stagger: f32) -> f32 {
  let delay = stagger * f32(k) / f32(BANDS - 1);
  let x = clamp((u - delay) / SLIDE_BEATS, 0.0, 1.0);
  return 1.0 - (1.0 - x) * (1.0 - x) * (1.0 - x);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = position.xy - CENTER;
  let t = params.t;
  let beat = u32(floor(t));
  let u = fract(t);
  let stagger = MAX_STAGGER_BEATS * params.stagger;

  let along = dot(p, ALONG);
  let bandWidth = 2.0 * EXTENT / f32(BANDS);
  let x = (dot(p, ACROSS) + EXTENT) / bandWidth;
  let k = clamp(i32(floor(x)), 0, BANDS - 1);
  let c = band(k, along, t, beat, slide(k, u, stagger));
  // Near the border with the nearest other band, the two bands are mixed to smooth the border.
  let offset = (fract(x) - 0.5) * bandWidth;
  let other = clamp(k + select(-1, 1, offset > 0.0), 0, BANDS - 1);
  let otherColor = band(other, along, t, beat, slide(other, u, stagger));
  let mixed = mix(c, otherColor, clamp(abs(offset) - bandWidth / 2.0 + 0.5, 0.0, 1.0));
  return vec4f(mixed, 1.0);
}
`;

/**
 * Bands across the screen, tilted from the vertical, with lines across them that keep flowing along
 * them. On each beat, a panel of the next color slides into each band, in opposite directions in
 * every other band, going through yellow, white, yellow, and gray. The macro is how much later the
 * bands start to slide toward the right.
 */
export const slicePanels: VideoProgram = fullscreenShaderProgram({
  id: "slice-panels",
  name: "slicePanels",
  loopBeats: 8,
  fragmentWgsl: SLICE_PANELS_WGSL,
});
