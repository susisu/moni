import type { VideoProgram } from "../video-program.ts";
import { triangleMeshProgram } from "./helpers/triangle-mesh.ts";

const DOTS = 20000;
const DOT_SIDES = 12;

const DOT_MORPH_WGSL = /* wgsl */ `
const PI = 3.14159265;
const TAU = 6.28318531;

const SIZE = vec2f(1920.0, 1080.0);
// The dots are on the surface of a shape of about RADIUS px around the center of the screen, which
// turns once around AXIS in a loop of 8 beats. The camera is CAMERA_DISTANCE px in front of the
// center, where a dot appears as a polygon of DOT_SIDES sides with a radius of DOT_RADIUS px. The
// farthest dots on the shape are dimmed to FAR_BRIGHTNESS.
const DOT_SIDES = ${DOT_SIDES}u;
const RADIUS = 450.0;
const AXIS = vec3f(0.3, 1.0, 0.2);
const CAMERA_DISTANCE = 1500.0;
const DOT_RADIUS = 3.0;
const FAR_BRIGHTNESS = 0.3;
// The scattered dots must stay between NEAR and FAR from the camera.
const NEAR = 300.0;
const FAR = 3000.0;
// On each beat, the dots move from the shape of the last beat to the next one in MORPH_BEATS,
// flying out from the center on the way. A dot flies out by up to reach px, which is a random
// factor from MIN_FACTOR to 1 times SMALL_SCATTER with scatter = 0 and LARGE_SCATTER with
// scatter = 1. Its move toward or away from the camera is scaled by DEPTH_SCATTER.
const MORPH_BEATS = 0.6;
const SMALL_SCATTER = 80.0;
const LARGE_SCATTER = 1000.0;
const MIN_FACTOR = 0.5;
const DEPTH_SCATTER = 0.4;

struct Params {
  t: f32,
  scatter: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

fn hash(n: u32) -> u32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (x >> 22u) ^ x;
}

fn random(dot: u32, seed: u32) -> f32 {
  return f32(hash(dot + hash(seed)) >> 8u) / 16777216.0;
}

// Rotates v around the unit vector axis by angle.
fn rotate(v: vec3f, axis: vec3f, angle: f32) -> vec3f {
  let c = cos(angle);
  return v * c + cross(axis, v) * sin(angle) + axis * dot(axis, v) * (1.0 - c);
}

// The point on the surface of the shape of the beat that r in [0, 1)^3 picks. The same r picks
// corresponding points on the shapes, so that a dot moves to a nearby point when the shapes are
// alike.
fn shapePoint(beat: i32, r: vec3f) -> vec3f {
  let a = TAU * r.y;
  switch (((beat % 4) + 4) % 4) {
    // A sphere.
    case 0: {
      let z = 2.0 * r.x - 1.0;
      return vec3f(sqrt(1.0 - z * z) * vec2f(cos(a), sin(a)), z) * RADIUS;
    }
    // A torus around the z axis.
    case 1: {
      let b = TAU * r.x;
      let ring = 0.68 + 0.3 * cos(b);
      return vec3f(ring * cos(a), ring * sin(a), 0.3 * sin(b)) * RADIUS;
    }
    // A cube, whose face r.z picks.
    case 2: {
      let face = u32(r.z * 6.0);
      let q = vec2f(2.0 * r.x - 1.0, 2.0 * r.y - 1.0);
      let s = select(-1.0, 1.0, (face & 1u) == 0u);
      var p = vec3f(q, s);
      if (face / 2u == 1u) {
        p = vec3f(q.x, s, q.y);
      } else if (face / 2u == 2u) {
        p = vec3f(s, q);
      }
      return p * RADIUS * 0.6;
    }
    // An octahedron, whose face r.z picks.
    default: {
      let face = u32(r.z * 8.0);
      let folded = r.x + r.y > 1.0;
      let x = select(r.x, 1.0 - r.x, folded);
      let y = select(r.y, 1.0 - r.y, folded);
      let signs = select(vec3f(-1.0), vec3f(1.0), (vec3u(face) & vec3u(1u, 2u, 4u)) == vec3u(0u));
      return vec3f(x, y, 1.0 - x - y) * signs * RADIUS;
    }
  }
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) color: vec3f,
}

// Each instance is a dot, and each of its triangles is 3 vertices: the center and 2 corners.
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VertexOutput {
  let t = params.t;
  let beat = i32(floor(t));
  let u = t - floor(t);

  let r = vec3f(random(i, 0u), random(i, 1u), random(i, 2u));
  let axis = normalize(AXIS);
  let turn = TAU * t / 8.0;
  let previous = rotate(shapePoint(beat - 1, r), axis, turn);
  let next = rotate(shapePoint(beat, r), axis, turn);
  let e = clamp(u / MORPH_BEATS, 0.0, 1.0);
  let reach = mix(SMALL_SCATTER, LARGE_SCATTER, params.scatter)
    * mix(MIN_FACTOR, 1.0, random(i, 3u));
  let outward = normalize(previous) * vec3f(1.0, 1.0, DEPTH_SCATTER);
  // The dots fly out quickly and come back slowly.
  let burst = sin(PI * pow(e, 0.6));
  let p = mix(previous, next, smoothstep(0.0, 1.0, e)) + outward * reach * burst;

  let depth = CAMERA_DISTANCE + p.z;
  let scale = CAMERA_DISTANCE / depth;
  let k = v % 3u;
  let angle = TAU * f32(v / 3u + k - 1u) / f32(DOT_SIDES);
  let corner = select(vec2f(cos(angle), sin(angle)), vec2f(0.0), k == 0u) * DOT_RADIUS;
  let screen = (p.xy + corner) * scale;
  let brightness = mix(FAR_BRIGHTNESS, 1.0, clamp((RADIUS - p.z) / (2.0 * RADIUS), 0.0, 1.0));

  var output: VertexOutput;
  output.position = vec4f(
    screen.x / (SIZE.x / 2.0),
    screen.y / (SIZE.y / 2.0),
    (depth - NEAR) / (FAR - NEAR),
    1.0,
  );
  output.color = vec3f(brightness);
  return output;
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  return vec4f(input.color, 1.0);
}
`;

/**
 * White dots on the surface of a turning shape over a black background, nearer ones bigger and
 * brighter. On each beat, the dots fly out and gather into the next of 4 shapes. The macro is how
 * far the dots fly out.
 */
export const dotMorph: VideoProgram = triangleMeshProgram({
  id: "dot-morph",
  name: "dotMorph",
  loopBeats: 8,
  wgsl: DOT_MORPH_WGSL,
  vertexCount: DOT_SIDES * 3,
  instanceCount: DOTS,
});
