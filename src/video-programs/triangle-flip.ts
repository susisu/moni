import type { VideoProgram } from "../video-program.ts";
import { triangleMeshProgram } from "./helpers/triangle-mesh.ts";

const COLUMNS = 22;
const ROWS = 8;

const TRIANGLE_FLIP_WGSL = /* wgsl */ `
const PI = 3.14159265;

const SIZE = vec2f(1920.0, 1080.0);
// The screen is covered with equilateral triangles with sides of SIDE px, in rows of COLUMNS
// triangles pointing up and down in turn. The rows start from one above the top of the screen.
const COLUMNS = ${COLUMNS}u;
const ROWS = ${ROWS}u;
const SIDE = 200.0;
const ROW_HEIGHT = 173.205081;
// The camera is CAMERA_DISTANCE px in front of the triangles, where they appear at their size.
const CAMERA_DISTANCE = 800.0;
const NEAR = CAMERA_DISTANCE - SIDE;
const FAR = CAMERA_DISTANCE + SIDE;
// Each triangle keeps turning over at a steady speed, a half turn around one of its medians in each
// beat. Its half turns start delay beats after the beats, where delay goes from 0 at the left of
// the screen to lag at the right, and lag goes from SHORT_LAG with spread = 0 to LONG_LAG with
// spread = 1. With no lag, all the triangles would be edge-on at the same time.
const SHORT_LAG = 0.3;
const LONG_LAG = 1.0;
const TINT = 0.4;
const SHADE = 0.3;
// LIGHT is the direction toward the light, where y points down and z points away from the camera.
// Compared with a triangle facing the camera, one turned toward it is mixed with white by up to
// LIGHT_TINT, and one turned away from it is mixed with black by up to LIGHT_SHADE.
const LIGHT = vec3f(-0.4, -0.6, -1.0);
const CONTRAST = 1.5;
const LIGHT_TINT = 0.5;
const LIGHT_SHADE = 0.5;

struct Params {
  t: f32,
  spread: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

fn color(beat: i32) -> vec3f {
  var palette = array(
    0xe2577au, 0xe8603fu, 0xee9a35u, 0xefcb42u, 0x4cba78u, 0x2fb1b0u, 0x4189d6u, 0x8a65c6u,
  );
  let c = palette[((beat % 8) + 8) % 8];
  return vec3f(f32((c >> 16u) & 255u), f32((c >> 8u) & 255u), f32(c & 255u)) / 255.0;
}

fn hash(n: u32) -> u32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (x >> 22u) ^ x;
}

// A hash of a triangle on a beat, which repeats every 8 beats.
fn triangleHash(triangle: u32, beat: i32, seed: u32) -> u32 {
  return hash(triangle + hash(u32(((beat % 8) + 8) % 8) + hash(seed)));
}

// The color that the triangle shows from the beat.
fn triangleColor(triangle: u32, beat: i32) -> vec3f {
  let base = color(beat);
  var tones = array(base, mix(base, vec3f(1.0), TINT), mix(base, vec3f(0.0), SHADE));
  return tones[triangleHash(triangle, beat, 0u) % 3u];
}

// Rotates v around the unit vector axis by angle.
fn rotate(v: vec3f, axis: vec3f, angle: f32) -> vec3f {
  let c = cos(angle);
  return v * c + cross(axis, v) * sin(angle) + axis * dot(axis, v) * (1.0 - c);
}

// The color of a side of a triangle whose normal on that side is normal.
fn lit(c: vec3f, normal: vec3f) -> vec3f {
  let light = normalize(LIGHT);
  let k = clamp((dot(normal, light) + light.z) * CONTRAST, -1.0, 1.0);
  return select(mix(c, vec3f(0.0), -k * LIGHT_SHADE), mix(c, vec3f(1.0), k * LIGHT_TINT), k > 0.0);
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  // The colors of the side facing the camera at the start of the half turn, and of the other side.
  @location(0) @interpolate(flat) front: vec3f,
  @location(1) @interpolate(flat) back: vec3f,
}

// Each instance is a triangle, whose corners are in counterclockwise order on the screen.
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VertexOutput {
  let column = i32(i % COLUMNS);
  let row = i32(i / COLUMNS) - 1;
  let left = (f32(column) - 1.0) * SIDE / 2.0;
  let top = f32(row) * ROW_HEIGHT;
  let bottom = top + ROW_HEIGHT;
  var corners = array(
    vec2f(left, top), vec2f(left + SIDE / 2.0, bottom), vec2f(left + SIDE, top),
  );
  if (((column + row) & 1) == 0) {
    corners = array(
      vec2f(left + SIDE / 2.0, top), vec2f(left, bottom), vec2f(left + SIDE, bottom),
    );
  }
  let center = (corners[0] + corners[1] + corners[2]) / 3.0;

  let lag = mix(SHORT_LAG, LONG_LAG, params.spread);
  let delay = (center.x + SIDE) / (SIZE.x + 2.0 * SIDE) * lag;
  // The current half turn started delay beats after beat.
  let time = params.t - delay;
  let beat = i32(floor(time));

  // An equilateral triangle turned over around a median lands on itself.
  let h = triangleHash(i, beat, 1u);
  let axis = vec3f(normalize(corners[h % 3u] - center), 0.0);
  let direction = select(-1.0, 1.0, ((h >> 2u) & 1u) == 0u);
  let angle = direction * PI * (time - floor(time));

  let p = vec3f(center, 0.0) + rotate(vec3f(corners[v] - center, 0.0), axis, angle);
  let normal = rotate(vec3f(0.0, 0.0, -1.0), axis, angle);

  let depth = CAMERA_DISTANCE + p.z;
  var output: VertexOutput;
  output.position = vec4f(
    p.x / (SIZE.x / 2.0) - 1.0,
    1.0 - p.y / (SIZE.y / 2.0),
    (depth - NEAR) * FAR / (FAR - NEAR) / CAMERA_DISTANCE,
    depth / CAMERA_DISTANCE,
  );
  output.front = lit(triangleColor(i, beat - 1), normal);
  output.back = lit(triangleColor(i, beat), -normal);
  return output;
}

@fragment fn fs(input: VertexOutput, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  return vec4f(select(input.back, input.front, front), 1.0);
}
`;

/**
 * Equilateral triangles covering the screen in shades of a color, which keep turning over by a half
 * turn in each beat and show the next of 8 colors on their backs. The turns start later toward the
 * right of the screen, and the macro is how much later.
 */
export const triangleFlip: VideoProgram = triangleMeshProgram({
  id: "triangle-flip",
  name: "triangleFlip",
  loopBeats: 8,
  wgsl: TRIANGLE_FLIP_WGSL,
  vertexCount: 3,
  instanceCount: COLUMNS * ROWS,
});
