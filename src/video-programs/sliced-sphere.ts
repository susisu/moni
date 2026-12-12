import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const LOOP_BEATS = 16;

const SLICED_SPHERE_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const CENTER = vec2f(960.0, 540.0);
// The sphere is at depth FOCAL, so that a length around its center appears as the same number of
// px.
const FOCAL = 1600.0;
const RADIUS = 430.0;
// The sphere is cut into SLABS slabs of the same thickness along the normal of the cuts, with gaps
// of GAP between them.
const SLABS = 12u;
const GAP = 6.0;
const THICKNESS = 2.0 * RADIUS / f32(SLABS);
// The normal is tilted by TILT rad from the vertical, in a direction that makes a turn in a loop.
const TILT = 0.44;
const LOOP_BEATS = ${LOOP_BEATS}.0;
// Every other slab is moved to one side and the others to the other side, by shift times RADIUS,
// where shift goes from SMALL_SHIFT with shift = 0 to LARGE_SHIFT with shift = 1. The direction of
// the move makes a turn around the normal in SHIFT_TURN_BEATS, which must divide LOOP_BEATS.
const SMALL_SHIFT = 0.02;
const LARGE_SHIFT = 0.25;
const SHIFT_TURN_BEATS = 8.0;
// The sides of the slabs are lit from LIGHT, and their brightness goes up in SHADES steps from
// MIN_BRIGHTNESS to 1.
const LIGHT = vec3f(-0.5, -0.7, -0.6);
const SHADES = 4.0;
const MIN_BRIGHTNESS = 0.3;
const COLOR = vec3f(0.541, 0.361, 0.965);
// Every other slab is darker by DARKER, and the cut faces are COLOR mixed with white by CUT_TINT.
const DARKER = 0.6;
const CUT_TINT = 0.5;
// Each pixel is the average of SAMPLES x SAMPLES samples.
const SAMPLES = 2u;

struct Params {
  t: f32,
  shift: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

fn rotate(v: vec3f, axis: vec3f, angle: f32) -> vec3f {
  let c = cos(angle);
  let s = sin(angle);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}

// The color of the slab i where the ray in the direction ray first meets it, with the distance to
// the point in w, which is negative if the ray misses the slab. The ray is in the sphere that the
// slab is cut from, around center, between t0 and t1.
fn slab(i: u32, ray: vec3f, normal: vec3f, center: vec3f, t0: f32, t1: f32) -> vec4f {
  // The ray is between the cuts of the slab, at lo and hi along the normal from the center,
  // between t2 and t3.
  let lo = -RADIUS + THICKNESS * f32(i) + GAP / 2.0;
  let hi = lo + THICKNESS - GAP;
  let rn = dot(ray, normal);
  let cn = dot(center, normal);
  let ta = (lo + cn) / rn;
  let tb = (hi + cn) / rn;
  let t2 = min(ta, tb);
  let t3 = max(ta, tb);
  let enter = max(t0, t2);
  if (enter >= min(t1, t3)) {
    return vec4f(-1.0);
  }

  let base = COLOR * select(DARKER, 1.0, i % 2u == 0u);
  if (t2 > t0) {
    return vec4f(mix(base, vec3f(1.0), CUT_TINT), enter);
  }
  let n = (ray * enter - center) / RADIUS;
  let lit = clamp(dot(n, normalize(LIGHT)), 0.0, 1.0);
  let shade = min(floor(lit * SHADES), SHADES - 1.0) / (SHADES - 1.0);
  let brightness = mix(MIN_BRIGHTNESS, 1.0, shade);
  return vec4f(base * brightness, enter);
}

// What slab gives for the first of the even slabs, or the odd ones, that the ray meets, where
// parity is 0 for the even ones and 1 for the odd ones.
fn firstSlab(parity: u32, ray: vec3f, normal: vec3f, side: vec3f, offset: f32) -> vec4f {
  let center = vec3f(0.0, 0.0, FOCAL) + side * select(-offset, offset, parity == 0u);
  // The ray is in the sphere between t0 and t1.
  let b = dot(ray, center);
  let disc = b * b - dot(center, center) + RADIUS * RADIUS;
  if (disc < 0.0) {
    return vec4f(-1.0);
  }
  let t0 = b - sqrt(disc);
  let t1 = b + sqrt(disc);
  // Where the ray goes into the sphere, along the normal in slabs from the bottom of the sphere.
  // Unless it is in a slab of the parity there, the ray first meets the next slab of the parity in
  // the way that it goes along the normal.
  let rn = dot(ray, normal);
  let s = (t0 * rn - dot(center, normal) + RADIUS) / THICKNESS;
  let j = clamp(i32(floor(s)), 0, i32(SLABS) - 1);
  let up = rn > 0.0;
  var i = j;
  if (u32(j) % 2u != parity) {
    i = select(j - 1, j + 1, up);
  } else {
    let f = s - f32(j);
    let gap = GAP / 2.0 / THICKNESS;
    if (up && f > 1.0 - gap) {
      i = j + 2;
    } else if (!up && f < gap) {
      i = j - 2;
    }
  }
  if (i < 0 || i >= i32(SLABS)) {
    return vec4f(-1.0);
  }
  return slab(u32(i), ray, normal, center, t0, t1);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let t = params.t;
  let tiltAngle = TAU * t / LOOP_BEATS;
  let normal = rotate(vec3f(0.0, -1.0, 0.0), vec3f(cos(tiltAngle), 0.0, sin(tiltAngle)), TILT);
  // The direction of the move starts from the horizontal of the screen, projected onto the cuts.
  let horizontal = normalize(vec3f(1.0, 0.0, 0.0) - normal * normal.x);
  let side = rotate(horizontal, normal, TAU * t / SHIFT_TURN_BEATS);
  let offset = RADIUS * mix(SMALL_SHIFT, LARGE_SHIFT, params.shift);

  // Pixels out of the circle that the slabs can reach are left black. Its radius is where a sphere
  // of the radius of the reach appears if it is at the depth of its front.
  let p = position.xy - CENTER;
  let reach = RADIUS + offset;
  if (length(p) > FOCAL * reach / (FOCAL - reach) + 2.0) {
    return vec4f(0.0, 0.0, 0.0, 1.0);
  }

  var sum = vec3f(0.0);
  for (var sy = 0u; sy < SAMPLES; sy++) {
    for (var sx = 0u; sx < SAMPLES; sx++) {
      let q = p + (vec2f(f32(sx), f32(sy)) + 0.5) / f32(SAMPLES) - 0.5;
      let ray = normalize(vec3f(q, FOCAL));
      var nearest = vec4f(0.0, 0.0, 0.0, 1e9);
      for (var parity = 0u; parity < 2u; parity++) {
        let hit = firstSlab(parity, ray, normal, side, offset);
        if (hit.w > 0.0 && hit.w < nearest.w) {
          nearest = hit;
        }
      }
      sum += select(nearest.rgb, vec3f(0.0), nearest.w == 1e9);
    }
  }
  return vec4f(sum / f32(SAMPLES * SAMPLES), 1.0);
}
`;

/**
 * A large sphere cut into slabs over a black background, in shades of purple. The cuts are tilted,
 * in a direction that keeps turning. Every other slab is moved to one side and the others to the
 * other side, in a direction that keeps turning around. The macro is how far the slabs are moved.
 */
export const slicedSphere: VideoProgram = fullscreenShaderProgram({
  id: "sliced-sphere",
  name: "slicedSphere",
  loopBeats: LOOP_BEATS,
  fragmentWgsl: SLICED_SPHERE_WGSL,
});
