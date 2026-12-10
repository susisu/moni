import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const LOOP_BEATS = 16;

const CLIONE_WGSL = /* wgsl */ `
const PI = 3.14159265;
const TAU = 6.28318531;

const WATER_TOP = vec3f(0.74, 0.89, 0.95);
const WATER_BOTTOM = vec3f(0.36, 0.62, 0.77);
const DARK_TOP = vec3f(0.07, 0.13, 0.24);
const DARK_BOTTOM = vec3f(0.02, 0.04, 0.1);
const PLANKTON = vec3f(1.0, 1.0, 1.0);
const BODY = vec3f(1.0, 1.0, 1.0);
const GUT = vec3f(0.97, 0.42, 0.13);
const GUT_SHADE = vec3f(0.76, 0.26, 0.08);

const LOOP_BEATS = ${LOOP_BEATS}.0;
const SCREEN_HEIGHT = 1080.0;

// The plankton is in layers of cells of PLANKTON_CELLS px, the farther ones first. Each cell has
// a speck by the chance of its layer, of up to the radius of its layer, which wobbles around for
// up to PLANKTON_WOBBLE of the cell in a circle every PLANKTON_WOBBLE_BEATS.
const PLANKTON_CELLS = array(60.0, 100.0, 160.0);
const PLANKTON_RADII = array(2.5, 4.0, 6.5);
const PLANKTON_CHANCES = array(0.5, 0.35, 0.25);
const PLANKTON_OPACITIES = array(0.3, 0.45, 0.65);
const PLANKTON_WOBBLE = 0.15;
const PLANKTON_WOBBLE_BEATS = 8.0;

// The shape of a clione of scale 1, in px with the roots of the wings at the origin and y down. The
// head is an ellipse with two horns, joined to a body that is an ellipse with a tail. The horns
// move apart by HORN_SPREAD px as the cones come out.
const HEAD_CENTER = vec2f(0.0, -82.0);
const HEAD_RADII = vec2f(99.0, 90.0);
const HORN_CENTER = vec2f(56.0, -154.0);
const HORN_RADIUS = 27.0;
const HORN_SPREAD = 30.0;
const BODY_CENTER = vec2f(0.0, 240.0);
const BODY_RADII = vec2f(135.0, 215.0);
const TAIL_TOP = vec2f(0.0, 340.0);
const TAIL_WIDTH = 80.0;
const TAIL_LENGTH = 270.0;
const TAIL_TIP = 5.0;
const TAIL_JOIN = 90.0;
const NECK = 70.0;
// The gut is in the head and the body, joined through the neck by a part that widens from
// HEAD_GUT_NECK px to BODY_GUT_NECK px, and shaded where it is out of itself moved by
// GUT_SHADE_SHIFT px.
const GUT_CENTER = vec2f(0.0, 165.0);
const GUT_RADII = vec2f(64.0, 95.0);
const HEAD_GUT_CENTER = vec2f(0.0, -82.0);
const HEAD_GUT_RADII = vec2f(49.0, 41.0);
const HEAD_GUT_NECK = 18.0;
const BODY_GUT_NECK = 40.0;
const GUT_JOIN = 40.0;
const GUT_SHADE_SHIFT = vec2f(-12.0, -16.0);
// The body, the wings, and the cones are translucent, and more opaque along their edges for RIM px.
const RIM = 10.0;
const FILL_OPACITY = 0.3;
const RIM_OPACITY = 0.8;
const GUT_OPACITY = 0.9;
// Each wing is a leaf from its root, turned from the horizontal down by WING_UP before a stroke and
// by WING_DOWN after it. The stroke takes STROKE_BEATS from the beat and the wing goes back up in
// the rest of the beat.
const WING_ROOT = vec2f(40.0, 20.0);
const WING_LENGTH = 270.0;
const WING_WIDTH = 70.0;
const WING_UP = -0.9;
const WING_DOWN = 0.55;
const STROKE_BEATS = 0.2;
// The cones come out of the top of the head at CONE_ANGLES from the up on either side, and curl
// outward by CONE_CURL px at their tips. They come out in CONE_OUT_BEATS from the last beat of the
// loop, stay until CONE_HOLD_BEATS, and go back in by the end of the loop.
const CONE_ROOT = vec2f(0.0, -127.0);
const CONE_ANGLES = array(0.12, 0.38, 0.64);
const CONE_LENGTHS = array(230.0, 210.0, 180.0);
const CONE_CURL = 60.0;
const CONE_WIDTH = 26.0;
const CONE_TIP = 8.0;
const CONE_OUT_BEATS = 0.12;
const CONE_HOLD_BEATS = 0.5;
// The water darkens through DARKEN_BEATS before the last beat, and lightens as the cones go in.
const DARKEN_BEATS = 1.0;
// How far a clione of scale 1 reaches above and below the origin and to either side, and how much
// it sways to the sides in px and turns in radians.
const TOP = 520.0;
const BOTTOM = 640.0;
const SIDE = 330.0;
const SWAY = 40.0;
const TILT = 0.08;

// Each clione swims up through the screen once in the loop, from below it at the phase 0, leaning
// by its heading in radians to the right and moving that way. It is at its x at the phase 0.5. They
// are drawn from the first to the last, the farther ones smaller and fainter. The beats of each
// come late by its delay.
const COUNT = 6u;
const XS = array(1750.0, 640.0, 1350.0, 330.0, 1560.0, 960.0);
const SCALES = array(0.5, 0.6, 0.75, 0.9, 1.1, 1.35);
const PHASES = array(0.05, 0.88, 0.72, 0.22, 0.38, 0.5);
const HEADINGS = array(0.3, -0.25, 0.18, -0.35, 0.25, -0.15);
const DELAYS = array(0.1, 0.06, 0.12, 0.02, 0.08, 0.0);
const OPACITIES = array(0.5, 0.6, 0.72, 0.82, 0.92, 1.0);

struct Params {
  t: f32,
  reach: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

// How much of the pixel is on the side of the edge where f < 0, where f is the distance from the
// edge in units of which a pixel is px.
fn inside(f: f32, px: f32) -> f32 {
  return clamp(0.5 - f / px, 0.0, 1.0);
}

fn hash(n: u32) -> u32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (x >> 22u) ^ x;
}

fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k / 4.0;
}

fn ellipse(p: vec2f, radii: vec2f) -> f32 {
  return (length(p / radii) - 1.0) * min(radii.x, radii.y);
}

// The distance from a shape that goes from a circle of radius r1 at the origin to one of radius r2
// at h px down.
fn unevenCapsule(p: vec2f, r1: f32, r2: f32, h: f32) -> f32 {
  let q = vec2f(abs(p.x), p.y);
  let b = min((r1 - r2) / h, 0.99);
  let a = sqrt(1.0 - b * b);
  let k = dot(q, vec2f(-b, a));
  return select(
    select(dot(q, vec2f(a, b)) - r1, length(q - vec2f(0.0, h)) - r2, k > a * h),
    length(q) - r1,
    k < 0.0,
  );
}

fn gut(p: vec2f) -> f32 {
  let head = ellipse(p - HEAD_GUT_CENTER, HEAD_GUT_RADII);
  let neckLength = GUT_CENTER.y - HEAD_GUT_CENTER.y;
  let neck = unevenCapsule(p - HEAD_GUT_CENTER, HEAD_GUT_NECK, BODY_GUT_NECK, neckLength);
  return smin(smin(head, neck, GUT_JOIN), ellipse(p - GUT_CENTER, GUT_RADII), GUT_JOIN);
}

// How far the clione has swum up at t, in beats: the beats before t and the part of the current
// beat it has made, as it slows down after each stroke.
fn climb(t: f32) -> f32 {
  let u = fract(t);
  return floor(t) + 1.0 - (1.0 - u) * (1.0 - u);
}

// How far down the wings are in the beat, at u of the way through it.
fn stroke(u: f32) -> f32 {
  if (u < STROKE_BEATS) {
    return sin(PI / 2.0 * u / STROKE_BEATS);
  }
  return 0.5 + 0.5 * cos(PI * (u - STROKE_BEATS) / (1.0 - STROKE_BEATS));
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let t = params.t;
  let p = position.xy;

  // How far the cones are out, the same for all.
  let last = t - (LOOP_BEATS - 1.0);
  let coneOut = 1.0 - pow(1.0 - clamp(last / CONE_OUT_BEATS, 0.0, 1.0), 3.0);
  let coneIn = smoothstep(CONE_HOLD_BEATS, 1.0, last);
  let cones = params.reach * coneOut * (1.0 - coneIn) * step(0.0, last);

  let dark = params.reach * smoothstep(-DARKEN_BEATS, 0.0, last) * (1.0 - coneIn);
  let depth = p.y / SCREEN_HEIGHT;
  var c = mix(mix(WATER_TOP, WATER_BOTTOM, depth), mix(DARK_TOP, DARK_BOTTOM, depth), dark);

  for (var k = 0u; k < 3u; k++) {
    let size = PLANKTON_CELLS[k];
    let cell = floor(p / size);
    let index = bitcast<vec2u>(vec2i(cell)) * vec2u(0x9e3779b1u, 0x85ebca77u);
    let id = hash(index.x ^ index.y ^ k);
    if (f32(id & 0xffu) / 256.0 >= PLANKTON_CHANCES[k]) {
      continue;
    }
    let bits = hash(id);
    let random = vec4f(vec4u(bits, bits >> 8u, bits >> 16u, bits >> 24u) & vec4u(0xffu)) / 255.0;
    let radius = PLANKTON_RADII[k] * mix(0.5, 1.0, random.x);
    let margin = radius + PLANKTON_WOBBLE * size;
    let center = (cell + random.yz * (1.0 - 2.0 * margin / size)) * size + margin;
    let turn = TAU * (t / PLANKTON_WOBBLE_BEATS + random.w);
    let speck = center + PLANKTON_WOBBLE * size * vec2f(cos(turn), sin(turn));
    c = mix(c, PLANKTON, PLANKTON_OPACITIES[k] * inside(length(p - speck) - radius, 1.0));
  }

  for (var i = 0u; i < COUNT; i++) {
    let scale = SCALES[i];
    let opacity = OPACITIES[i];
    let beats = t - DELAYS[i];
    let span = SCREEN_HEIGHT + (TOP + BOTTOM) * scale;
    let way = fract(PHASES[i] + climb(beats) / LOOP_BEATS);
    let swing = TAU * (t / LOOP_BEATS * 2.0 + PHASES[i]);
    let heading = HEADINGS[i];
    let origin = vec2f(
      XS[i] + (way - 0.5) * span * tan(heading) + SWAY * scale * sin(swing),
      SCREEN_HEIGHT + TOP * scale - way * span,
    );
    let tilt = heading + TILT * cos(swing);
    let d = (p - origin) / scale;
    let lp = vec2f(cos(tilt) * d.x + sin(tilt) * d.y, cos(tilt) * d.y - sin(tilt) * d.x);
    if (abs(lp.x) > SIDE || lp.y < -TOP || lp.y > BOTTOM) {
      continue;
    }
    let px = 1.0 / scale;
    let side = vec2f(abs(lp.x), lp.y);

    let angle = mix(WING_UP, WING_DOWN, stroke(fract(beats)));
    let toWing = side - WING_ROOT;
    let along = dot(toWing, vec2f(cos(angle), sin(angle)));
    let across = dot(toWing, vec2f(-sin(angle), cos(angle)));
    let width = WING_WIDTH * pow(sin(PI * clamp(along / WING_LENGTH, 0.0, 1.0)), 0.6);
    let wingEdge = abs(across) - width;
    let wing = inside(wingEdge, px) * inside(-along, px) * inside(along - WING_LENGTH, px);
    let wingRim = wing * (1.0 - inside(wingEdge + RIM, px));
    c = mix(c, BODY, opacity * (FILL_OPACITY * wing + (RIM_OPACITY - FILL_OPACITY) * wingRim));

    let horn = length(side - HORN_CENTER - vec2f(HORN_SPREAD * cones, 0.0)) - HORN_RADIUS;
    let head = smin(ellipse(lp - HEAD_CENTER, HEAD_RADII), horn, 25.0);
    let tail = unevenCapsule(lp - TAIL_TOP, TAIL_WIDTH, TAIL_TIP, TAIL_LENGTH);
    let body = smin(ellipse(lp - BODY_CENTER, BODY_RADII), tail, TAIL_JOIN);
    let edge = smin(head, body, NECK);
    let fill = inside(edge, px);
    let rim = fill * (1.0 - inside(edge + RIM, px));
    c = mix(c, BODY, opacity * (FILL_OPACITY * fill + (RIM_OPACITY - FILL_OPACITY) * rim));

    // The gut is within the body.
    if (edge < 0.0) {
      let inGut = inside(gut(lp), px);
      c = mix(c, GUT, opacity * GUT_OPACITY * inGut);
      let gutShade = inGut * (1.0 - inside(gut(lp - GUT_SHADE_SHIFT), px));
      c = mix(c, GUT_SHADE, opacity * GUT_OPACITY * gutShade);
    }

    if (cones < 1e-3) {
      continue;
    }
    var coneEdge = 1e6;
    for (var j = 0u; j < 3u; j++) {
      let direction = vec2f(sin(CONE_ANGLES[j]), -cos(CONE_ANGLES[j]));
      let q = side - CONE_ROOT;
      let coneLength = max(CONE_LENGTHS[j] * cones, 1.0);
      let coneAlong = dot(q, direction);
      let curl = CONE_CURL * cones * pow(clamp(coneAlong / coneLength, 0.0, 1.0), 2.0);
      let axial = vec2f(dot(q, vec2f(-direction.y, direction.x)) - curl, coneAlong);
      let root = CONE_WIDTH * min(cones * 3.0, 1.0);
      coneEdge = min(coneEdge, unevenCapsule(axial, root, CONE_TIP * cones, coneLength));
    }
    let cone = inside(coneEdge, px);
    let coneRim = cone * (1.0 - inside(coneEdge + RIM, px));
    c = mix(c, BODY, opacity * (FILL_OPACITY * cone + (RIM_OPACITY - FILL_OPACITY) * coneRim));
  }

  return vec4f(c, 1.0);
}
`;

/**
 * Large, translucent clione with orange guts that swim up at slants through pale water with
 * plankton in it. On each beat, each of them strokes its wings down and darts up, slightly out of
 * step with the others. On the last beat of the loop, all of them shoot translucent cones out of
 * their heads at once and draw them back, while the water darkens. The macro is how far the cones
 * come out and how much the water darkens; neither happens with the macro at 0.
 */
export const clione: VideoProgram = fullscreenShaderProgram({
  id: "clione",
  name: "clione",
  loopBeats: LOOP_BEATS,
  fragmentWgsl: CLIONE_WGSL,
});
