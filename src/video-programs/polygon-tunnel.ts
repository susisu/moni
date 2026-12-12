import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const POLYGON_TUNNEL_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const CENTER = vec2f(960.0, 540.0);
const COLOR = vec3f(1.0, 1.0, 1.0);
const SIDES = 6.0;
const SECTOR = TAU / SIDES;
// The rings are 1 apart in depth and come 1 closer every beat. A ring at depth z appears with
// circumradius FOCAL / z px and stroke width STROKE_WIDTH / z px. The farthest ring is at depth
// RINGS, where it fades in.
const RINGS = 16;
const FOCAL = 700.0;
const STROKE_WIDTH = 6.0;
const MIN_STROKE_WIDTH = 1.0;
const MAX_STROKE_WIDTH = 16.0;
// Lines are cut at depth NEAR, where the rings must be out of the screen.
const NEAR = 0.4;
// The rings rotate by twist rad per depth, where twist goes from WEAK_TWIST with twistiness = 0 to
// STRONG_TWIST with twistiness = 1. It must be less than SECTOR.
const WEAK_TWIST = 0.07;
const STRONG_TWIST = 0.35;
const OPACITY = 0.5;
const ATTACK_BEATS = 0.02;
const DECAY_BEATS = 0.5;

struct Params {
  t: f32,
  twistiness: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

fn rotate(v: vec2f, angle: f32) -> vec2f {
  let c = cos(angle);
  let s = sin(angle);
  return vec2f(v.x * c - v.y * s, v.x * s + v.y * c);
}

// The distance from p to the segment from a to b, and where the closest point is on the segment.
fn sdSegment(p: vec2f, a: vec2f, b: vec2f) -> vec2f {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return vec2f(length(pa - ba * h), h);
}

// Opacity of a pixel at distance d from a line at the depth of 1 / inverseDepth.
fn stroke(d: f32, inverseDepth: f32) -> f32 {
  let width = clamp(STROKE_WIDTH * inverseDepth, MIN_STROKE_WIDTH, MAX_STROKE_WIDTH);
  let fog = clamp(1.0 - 1.0 / (inverseDepth * f32(RINGS)), 0.0, 1.0);
  return fog * clamp(width / 2.0 + 0.5 - d, 0.0, 1.0);
}

fn pulse(age: f32) -> f32 {
  if (age < ATTACK_BEATS) {
    let v = age / ATTACK_BEATS;
    return v * (2.0 - v);
  }
  let v = clamp(1.0 - (age - ATTACK_BEATS) / DECAY_BEATS, 0.0, 1.0);
  return v * v * (3.0 - 2.0 * v);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = position.xy - CENTER;
  let u = fract(params.t);
  let twist = mix(WEAK_TWIST, STRONG_TWIST, params.twistiness);
  let halfTwistCos = cos(twist / 2.0);
  let angle = atan2(p.y, p.x);
  let r = length(p);

  var alpha = 0.0;
  // The ring at i = -1 is behind NEAR, but the lines from it to the next ring can be on the screen.
  for (var i = -1; i < RINGS; i++) {
    let z = f32(i) + 1.0 - u;
    if (z + 1.0 <= NEAR) {
      continue;
    }
    let near = max(z, NEAR);
    let radius = FOCAL / near;
    let nextRadius = FOCAL / (z + 1.0);
    // Skip the ring if none of its lines reaches p. The sides of the ring are at least
    // radius * cos(SECTOR / 2) away from the center, and the lines to the next ring, which turn less
    // than twist, at least nextRadius * cos(twist / 2)^2. The lines are the widest at depth near.
    let reach = clamp(STROKE_WIDTH / near, MIN_STROKE_WIDTH, MAX_STROKE_WIDTH) / 2.0 + 0.5;
    let innerRadius = min(radius * cos(SECTOR / 2.0), nextRadius * halfTwistCos * halfTwistCos);
    if (r > radius + reach || r < innerRadius - reach) {
      continue;
    }

    let rotation = twist * z;
    // The corners on both sides of p. A pixel in this sector is closest to the side between them.
    let k = floor((angle - rotation) / SECTOR);
    let corner = vec2f(cos(rotation + k * SECTOR), sin(rotation + k * SECTOR));
    let nextCorner = rotate(corner, SECTOR);
    alpha = max(alpha, stroke(sdSegment(p, corner * radius, nextCorner * radius).x, 1.0 / near));

    // The lines from the corners k - 1 to k + 1 to those of the next ring, which are farther around
    // by twist. The lines from the other corners stay away from this sector. The part of a line in
    // front of NEAR, s of its length, is cut off.
    let s = near - z;
    for (var j = -1.0; j <= 1.0; j += 1.0) {
      let c = rotate(corner, j * SECTOR);
      let twisted = rotate(c, twist);
      let e = sdSegment(p, mix(c, twisted, s) * radius, twisted * nextRadius);
      alpha = max(alpha, stroke(e.x, mix(1.0 / near, 1.0 / (z + 1.0), e.y)));
    }
  }
  return vec4f(COLOR * alpha * mix(OPACITY, 1.0, pulse(u)), 1.0);
}
`;

/**
 * A tunnel of hexagonal rings that come toward the viewer, one every beat, over a black background.
 * The rings rotate with their depth, so that the tunnel looks twisted. All the lines light up on
 * each beat. The macro is how much the tunnel twists.
 */
export const polygonTunnel: VideoProgram = fullscreenShaderProgram({
  id: "polygon-tunnel",
  name: "polygonTunnel",
  loopBeats: 8,
  fragmentWgsl: POLYGON_TUNNEL_WGSL,
});
