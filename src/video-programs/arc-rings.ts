import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const LOOP_BEATS = 32;

const ARC_RINGS_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const LOOP_BEATS = ${LOOP_BEATS}u;
const CENTER = vec2f(960.0, 540.0);
// The rings lie on a plane through the point at depth FOCAL in front of the center of the screen,
// so that a length on the plane appears as the same number of px when the plane is not tilted.
const FOCAL = 1000.0;
// The plane is tilted by tilt rad, which goes from WEAK_TILT with tiltiness = 0 to STRONG_TILT with
// tiltiness = 1, about an axis that makes a turn in TILT_TURN_BEATS, which must divide LOOP_BEATS.
// FOCAL / tan(STRONG_TILT) must be beyond the corners of the screen, so that the horizon of the
// plane is out of the screen.
const WEAK_TILT = 0.14;
const STRONG_TILT = 0.52;
const TILT_TURN_BEATS = 16.0;
// The number of the rings in fs.
const RINGS = 18u;
// On each beat, the arcs change their lengths to ones between MIN_FILL and MAX_FILL of the period
// of the arcs in CHANGE_BEATS. The innermost ring starts to change at the beat and the outermost
// one CHANGE_SPREAD_BEATS later.
const MIN_FILL = 0.2;
const MAX_FILL = 0.9;
const CHANGE_BEATS = 0.5;
const CHANGE_SPREAD_BEATS = 0.3;

struct Params {
  t: f32,
  tiltiness: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

// A ring of arcs of the same length at the same intervals.
struct Ring {
  // The radius of the middle of the ring and the width, in px on the plane.
  radius: f32,
  width: f32,
  arcs: u32,
  // How many periods of the arcs the ring turns by in a loop. Negative to turn the other way.
  turns: i32,
  // An index into the shades.
  shade: u32,
}

fn hash(n: u32) -> u32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (x >> 22u) ^ x;
}

fn random(n: u32, seed: u32) -> f32 {
  return f32(hash(n + hash(seed)) >> 8u) / 16777216.0;
}

// Rotates v by angle rad about the unit vector axis.
fn rotate(v: vec3f, axis: vec3f, angle: f32) -> vec3f {
  let c = cos(angle);
  let s = sin(angle);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}

// How long the arcs of the ring i are on the beat, as a fraction of their period.
fn fill(i: u32, beat: u32) -> f32 {
  return mix(MIN_FILL, MAX_FILL, random(i, beat % LOOP_BEATS));
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  var rings = array(
    Ring(70.0, 24.0, 1u, 2, 3u),
    Ring(110.0, 4.0, 36u, -9, 0u),
    Ring(160.0, 40.0, 2u, -2, 1u),
    Ring(215.0, 6.0, 1u, 3, 0u),
    Ring(270.0, 60.0, 3u, 3, 2u),
    Ring(345.0, 10.0, 60u, 15, 1u),
    Ring(420.0, 30.0, 1u, -1, 3u),
    Ring(500.0, 8.0, 2u, 2, 0u),
    Ring(600.0, 90.0, 4u, -2, 2u),
    Ring(720.0, 14.0, 1u, -1, 0u),
    Ring(820.0, 50.0, 72u, -9, 1u),
    Ring(960.0, 120.0, 2u, 1, 2u),
    Ring(1120.0, 20.0, 1u, 1, 3u),
    Ring(1300.0, 8.0, 3u, -3, 0u),
    Ring(1550.0, 160.0, 2u, -1, 1u),
    Ring(1850.0, 30.0, 90u, 9, 0u),
    Ring(2250.0, 220.0, 3u, 1, 2u),
    Ring(2750.0, 60.0, 1u, -1, 0u),
  );
  var shades = array(vec3f(1.0), vec3f(0.6), vec3f(0.3), vec3f(1.0, 0.353, 0.212));
  let t = params.t;

  // The ray from the eye through the pixel meets the tilted plane at q, whose coordinates on the
  // plane are uv.
  let tilt = mix(WEAK_TILT, STRONG_TILT, params.tiltiness);
  let axisAngle = TAU * t / TILT_TURN_BEATS;
  let axis = vec3f(cos(axisAngle), sin(axisAngle), 0.0);
  let normal = rotate(vec3f(0.0, 0.0, 1.0), axis, tilt);
  let ray = vec3f(position.xy - CENTER, FOCAL);
  let center = vec3f(0.0, 0.0, FOCAL);
  let q = ray * (dot(center, normal) / dot(ray, normal)) - center;
  let uv = vec2f(
    dot(q, rotate(vec3f(1.0, 0.0, 0.0), axis, tilt)),
    dot(q, rotate(vec3f(0.0, 1.0, 0.0), axis, tilt)),
  );
  let r = length(uv);
  let angle = atan2(uv.y, uv.x);
  // The size of a pixel on the plane, which is the width of the antialiasing.
  let pixel = fwidth(r);

  let beat = u32(floor(t));
  let u = fract(t);
  var c = vec3f(0.0);
  for (var i = 0u; i < RINGS; i++) {
    let ring = rings[i];
    let radial = ring.width / 2.0 - abs(r - ring.radius);
    if (radial < -pixel) {
      continue;
    }
    let delay = CHANGE_SPREAD_BEATS * f32(i) / f32(RINGS - 1u);
    let x = clamp((u - delay) / CHANGE_BEATS, 0.0, 1.0);
    let change = 1.0 - (1.0 - x) * (1.0 - x) * (1.0 - x);
    let arcFill = mix(fill(i, beat + LOOP_BEATS - 1u), fill(i, beat), change);
    // Where the pixel is in the period of the arcs that it is in, with the middle of an arc at 0.5.
    let period = TAU / f32(ring.arcs);
    // The arcs start at random angles, by a seed that no beat uses for the lengths.
    let start = period * random(i, LOOP_BEATS);
    let rotation = start + period * f32(ring.turns) * t / f32(LOOP_BEATS);
    let phase = fract((angle - rotation) / period);
    let along = (arcFill / 2.0 - abs(phase - 0.5)) * period * r;
    let coverage = clamp(min(radial, along) / pixel + 0.5, 0.0, 1.0);
    c = mix(c, shades[ring.shade], coverage);
  }
  return vec4f(c, 1.0);
}
`;

/**
 * Concentric rings of arcs on a tilted plane over a black background, each ring turning at its own
 * speed and direction, while the direction of the tilt keeps turning. On each beat, the arcs change
 * their lengths, from the inner rings to the outer ones. The macro is how much the plane tilts.
 */
export const arcRings: VideoProgram = fullscreenShaderProgram({
  id: "arc-rings",
  name: "arcRings",
  loopBeats: LOOP_BEATS,
  fragmentWgsl: ARC_RINGS_WGSL,
});
