import type { VideoProgram } from "../video-program.ts";
import { triangleMeshProgram } from "./helpers/triangle-mesh.ts";

const CUBES = 9;

const ROLLING_CUBES_WGSL = /* wgsl */ `
const PI = 3.14159265;

const SIZE = vec2f(1920.0, 1080.0);
// The cubes of size 1 roll on cells of size 1 on the floor, with the y axis up. They are seen in a
// parallel projection from 30 degrees above the floor, where each cell appears as a rhombus
// TILE_WIDTH px wide and half as high, with the origin at the center of the screen.
const TILE_WIDTH = 200.0;
// On each beat, every cube rolls over to the next cell on its ring in the beat, going up by hop at
// the middle of the roll, where hop goes from 0 with hop = 0 to MAX_HOP with hop = 1.
const MAX_HOP = 0.5;
// The faces of the cubes are lit from LIGHT, in one of 3 tones of COLOR by how much they face it.
const LIGHT = vec3f(0.35, 1.0, 0.7);
const COLOR = vec3f(0.6, 0.8, 0.25);
const LIGHT_TINT = 0.3;
const DARK_SHADE = 0.35;
const FLOOR_GRAY = 0.12;
const GRID_GRAY = 0.2;
const GRID_WIDTH = 1.5;
// The floor reaches FLOOR_EXTENT from the origin, beyond the corners of the screen.
const FLOOR_EXTENT = 16.0;
// Small enough to keep the depths of everything in [0, 1].
const DEPTH_SCALE = 1.0 / 64.0;

struct Params {
  t: f32,
  hop: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

// A cube that goes around the cells on the edge of a rectangle of cells, from the cell start in the
// order of ringCell, forward with direction = 1 and backward with direction = -1.
struct Cube {
  // The first cell of the rectangle in x and z, and its size in cells.
  rectangle: vec4i,
  start: i32,
  direction: i32,
}

// The cell k steps along the edge of the rectangle from its first cell, going along +x, +z, -x,
// and -z in turn.
fn ringCell(rectangle: vec4i, k: i32) -> vec2i {
  let w = rectangle.z - 1;
  let h = rectangle.w - 1;
  let perimeter = 2 * (w + h);
  let s = ((k % perimeter) + perimeter) % perimeter;
  var offset: vec2i;
  if (s < w) {
    offset = vec2i(s, 0);
  } else if (s < w + h) {
    offset = vec2i(w, s - w);
  } else if (s < 2 * w + h) {
    offset = vec2i(w - (s - w - h), h);
  } else {
    offset = vec2i(0, h - (s - 2 * w - h));
  }
  return rectangle.xy + offset;
}

// Rotates v by angle rad about the unit vector axis.
fn rotate(v: vec3f, axis: vec3f, angle: f32) -> vec3f {
  let c = cos(angle);
  let s = sin(angle);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}

fn tone(normal: vec3f) -> vec3f {
  let lit = dot(normal, normalize(LIGHT));
  if (lit >= 0.65) {
    return mix(COLOR, vec3f(1.0), LIGHT_TINT);
  }
  if (lit >= 0.4) {
    return COLOR;
  }
  return mix(COLOR, vec3f(0.0), DARK_SHADE);
}

fn clip(p: vec3f) -> vec4f {
  let screen = vec2f(
    (p.x - p.z) * TILE_WIDTH / 2.0,
    (p.x + p.z) * TILE_WIDTH / 4.0 - p.y * TILE_WIDTH * sqrt(3.0 / 8.0),
  );
  let nearness = (p.x + p.z) * sqrt(3.0 / 8.0) + p.y / 2.0;
  return vec4f(screen.x / (SIZE.x / 2.0), -screen.y / (SIZE.y / 2.0), 0.5 - nearness * DEPTH_SCALE, 1.0);
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) color: vec3f,
  // The place on the floor, or a negative value in the place of floor for the cubes.
  @location(1) floor: vec3f,
}

// Each of the first instances is a cube, each of whose 6 faces is 6 vertices: 2 triangles of its 4
// corners. The last instance is the floor, which is the first 6 vertices.
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VertexOutput {
  var quad = array(0u, 1u, 2u, 0u, 2u, 3u);
  var output: VertexOutput;

  if (i == ${CUBES}u) {
    if (v >= 6u) {
      output.position = vec4f(0.0, 0.0, 0.0, 1.0);
      return output;
    }
    var corners = array(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
    let c = corners[quad[v % 6u]] * FLOOR_EXTENT;
    // The floor is put a little farther than the bottoms of the cubes.
    output.position = clip(vec3f(c.x, -0.01, c.y));
    output.color = vec3f(FLOOR_GRAY);
    output.floor = vec3f(c.x, c.y, 1.0);
    return output;
  }

  // The rings do not overlap, with a cell or more between them. The lengths of the rings divide
  // the length of the loop.
  var cubes = array(
    Cube(vec4i(-4, -1, 3, 3), 3, 1),
    Cube(vec4i(1, -2, 4, 6), 0, -1),
    Cube(vec4i(1, -2, 4, 6), 8, -1),
    Cube(vec4i(-3, -6, 4, 2), 5, 1),
    Cube(vec4i(1, 6, 2, 2), 0, -1),
    Cube(vec4i(-7, -2, 2, 4), 2, -1),
    Cube(vec4i(6, -1, 2, 4), 6, 1),
    Cube(vec4i(-2, 3, 2, 4), 1, 1),
    Cube(vec4i(2, -5, 2, 2), 2, 1),
  );
  let t = params.t;
  let beat = i32(floor(t));
  let cube = cubes[i];
  let current = ringCell(cube.rectangle, cube.start + cube.direction * beat);
  let next = ringCell(cube.rectangle, cube.start + cube.direction * (beat + 1));
  let d = vec3f(f32(next.x - current.x), 0.0, f32(next.y - current.y));

  // The corners of the faces facing -x, +x, -y, +y, -z, and +z, going around each face.
  var corners = array(
    vec3f(0.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), vec3f(0.0, 1.0, 1.0), vec3f(0.0, 0.0, 1.0),
    vec3f(1.0, 0.0, 0.0), vec3f(1.0, 0.0, 1.0), vec3f(1.0, 1.0, 1.0), vec3f(1.0, 1.0, 0.0),
    vec3f(0.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0),
    vec3f(0.0, 1.0, 0.0), vec3f(1.0, 1.0, 0.0), vec3f(1.0, 1.0, 1.0), vec3f(0.0, 1.0, 1.0),
    vec3f(0.0, 0.0, 0.0), vec3f(1.0, 0.0, 0.0), vec3f(1.0, 1.0, 0.0), vec3f(0.0, 1.0, 0.0),
    vec3f(0.0, 0.0, 1.0), vec3f(0.0, 1.0, 1.0), vec3f(1.0, 1.0, 1.0), vec3f(1.0, 0.0, 1.0),
  );
  var normals = array(
    vec3f(-1.0, 0.0, 0.0), vec3f(1.0, 0.0, 0.0), vec3f(0.0, -1.0, 0.0),
    vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, -1.0), vec3f(0.0, 0.0, 1.0),
  );
  let face = v / 6u;
  let c = corners[face * 4u + quad[v % 6u]];

  // The cube turns about its bottom edge on the side it rolls to.
  let progress = fract(t);
  let angle = progress * PI / 2.0;
  let axis = cross(vec3f(0.0, 1.0, 0.0), d);
  let pivot = vec3f(f32(current.x) + 0.5, 0.0, f32(current.y) + 0.5) + d * 0.5;
  let rest = vec3f(f32(current.x), 0.0, f32(current.y)) + c;
  let lift = MAX_HOP * params.hop * sin(PI * progress);
  let p = pivot + rotate(rest - pivot, axis, angle) + vec3f(0.0, lift, 0.0);

  output.position = clip(p);
  output.color = tone(rotate(normals[face], axis, angle));
  output.floor = vec3f(-1.0);
  return output;
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  // The lines between the cells on the floor, GRID_WIDTH px wide.
  let cell = abs(fract(input.floor.xy + 0.5) - 0.5) / fwidth(input.floor.xy);
  let grid = clamp(GRID_WIDTH / 2.0 + 0.5 - min(cell.x, cell.y), 0.0, 1.0);
  if (input.floor.z < 0.0) {
    return vec4f(input.color, 1.0);
  }
  return vec4f(mix(input.color, vec3f(GRID_GRAY), grid), 1.0);
}
`;

/**
 * Yellow-green cubes rolling on a dark floor of cells seen from above at an angle, with their faces
 * in 3 tones by how much they face the light. On each beat, every cube rolls over to the next cell
 * on its own ring of cells, and the rings do not meet. The macro is how high the cubes hop as they
 * roll.
 */
export const rollingCubes: VideoProgram = triangleMeshProgram({
  id: "rolling-cubes",
  name: "rollingCubes",
  loopBeats: 16,
  wgsl: ROLLING_CUBES_WGSL,
  vertexCount: 36,
  instanceCount: CUBES + 1,
});
