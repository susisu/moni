import type { VideoProgram } from "../video-program.ts";
import {
  cube,
  dodecahedron,
  icosahedron,
  octahedron,
  type Solid,
  tetrahedron,
} from "./helpers/platonic-solids.ts";

const COLUMNS = 6;
const ROWS = 3;
const LAYOUT: ReadonlyArray<readonly Solid[]> = [
  [tetrahedron, cube, octahedron, dodecahedron, icosahedron, tetrahedron],
  [octahedron, dodecahedron, icosahedron, tetrahedron, cube, octahedron],
  [icosahedron, tetrahedron, cube, octahedron, dodecahedron, icosahedron],
];

const CELLS = LAYOUT.flat().map((solid, i, solids) => ({
  solid,
  firstVertex: solids.slice(0, i).reduce((sum, { vertices }) => sum + vertices.length, 0),
}));

/** The vertices of the solids in all the cells, each as 4 floats with the last one unused. */
const VERTEX_DATA = new Float32Array(
  CELLS.flatMap(({ solid }) => solid.vertices.flatMap((vertex) => [...vertex, 0])),
);

/** The edges of the solids in all the cells, each as the index of the cell and its two vertices. */
const EDGE_DATA = new Uint32Array(
  CELLS.flatMap(({ solid, firstVertex }, cell) =>
    solid.edges.flatMap(([a, b]) => [cell, firstVertex + a, firstVertex + b]),
  ),
);

const WIREFRAME_SOLIDS_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const COLUMNS = ${COLUMNS}u;
const ROWS = ${ROWS}u;
const SIZE = vec2f(1920.0, 1080.0);
// The hues of the solids are GOLDEN_RATIO turns apart in the order of the cells, which spreads them
// evenly around the color wheel.
const GOLDEN_RATIO = 0.61803399;
const SATURATION = 0.6;
const STROKE_WIDTH = 4.0;
// The nearest point of a solid at rest appears SMALLEST_SIZE to LARGEST_SIZE times half the width
// of a cell away from the center of the solid.
const SMALLEST_SIZE = 0.7;
const LARGEST_SIZE = 1.2;
// The camera is CAMERA_DISTANCE times the circumradius away from the center of each solid. It must
// be larger than 1 + STRONG_EXPLOSION.
const CAMERA_DISTANCE = 4.0;
// Each solid goes around a Lissajous curve around the center of its cell, which turns 1 or 2 times
// on each axis in a loop of 8 beats. Its amplitude is SMALLEST_ORBIT to LARGEST_ORBIT times the
// size of the cell.
const SMALLEST_ORBIT = 0.5;
const LARGEST_ORBIT = 1.0;
// The farthest point of a solid at rest is dimmed to BACK_OPACITY.
const BACK_OPACITY = 0.6;
const OPACITY = 0.5;
// On each beat, the edges fly apart from the center by explosion times the circumradius and come
// back, where explosion goes from WEAK_EXPLOSION with strength = 0 to STRONG_EXPLOSION with
// strength = 1.
const WEAK_EXPLOSION = 0.15;
const STRONG_EXPLOSION = 0.8;
const EXPLOSION_ATTACK_BEATS = 0.06;
const EXPLOSION_DECAY_BEATS = 0.6;
const FLASH_ATTACK_BEATS = 0.02;
const FLASH_DECAY_BEATS = 0.5;

struct Params {
  t: f32,
  strength: f32,
}

struct Edge {
  cell: u32,
  a: u32,
  b: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> vertices: array<vec4f>;
@group(0) @binding(2) var<storage, read> edges: array<Edge>;

fn hash(n: u32) -> f32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  x = (x >> 22u) ^ x;
  return f32(x) / 4294967295.0;
}

fn pulse(age: f32, attack: f32, decay: f32) -> f32 {
  if (age < attack) {
    let v = age / attack;
    return v * (2.0 - v);
  }
  let v = clamp(1.0 - (age - attack) / decay, 0.0, 1.0);
  return v * v * (3.0 - 2.0 * v);
}

fn randomAxis(seed: u32) -> vec3f {
  let z = hash(seed) * 2.0 - 1.0;
  let a = TAU * hash(seed + 1u);
  let r = sqrt(1.0 - z * z);
  return vec3f(r * cos(a), r * sin(a), z);
}

// Rotates v around the unit vector axis by angle.
fn rotate(v: vec3f, axis: vec3f, angle: f32) -> vec3f {
  let c = cos(angle);
  return v * c + cross(axis, v) * sin(angle) + axis * dot(axis, v) * (1.0 - c);
}

// Projects p in the space of a solid, where z points toward the camera, onto the screen.
fn project(p: vec3f, center: vec2f, size: f32) -> vec2f {
  return center + vec2f(p.x, -p.y) * size * (CAMERA_DISTANCE - 1.0) / (CAMERA_DISTANCE - p.z);
}

fn hueColor(hue: f32) -> vec3f {
  let rgb = abs(fract(hue + vec3f(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0;
  return clamp(rgb, vec3f(0.0), vec3f(1.0));
}

fn depthOpacity(p: vec3f) -> f32 {
  return mix(BACK_OPACITY, 1.0, clamp((p.z + 1.0) / 2.0, 0.0, 1.0));
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) a: vec2f,
  @location(1) @interpolate(flat) b: vec2f,
  @location(2) @interpolate(flat) opacities: vec2f,
  @location(3) @interpolate(flat) color: vec3f,
}

// Each instance is an edge of a solid, drawn as a rectangle around it. The fragment shader cuts it
// into a stroke with round ends.
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VertexOutput {
  let edge = edges[i];
  let seed = edge.cell * 16u;
  let cellSize = SIZE / vec2f(f32(COLUMNS), f32(ROWS));
  let cellCenter = (vec2f(f32(edge.cell % COLUMNS), f32(edge.cell / COLUMNS)) + 0.5) * cellSize;
  let frequencies = 1.0 + min(floor(vec2f(hash(seed + 6u), hash(seed + 7u)) * 2.0), vec2f(1.0));
  let phases = TAU * vec2f(hash(seed + 8u), hash(seed + 9u));
  let amplitude = mix(SMALLEST_ORBIT, LARGEST_ORBIT, hash(seed + 10u)) * cellSize;
  let center = cellCenter + amplitude * sin(TAU * frequencies * params.t / 8.0 + phases);
  let size = mix(SMALLEST_SIZE, LARGEST_SIZE, hash(seed)) * cellSize.x / 2.0;
  let axis = randomAxis(seed + 1u);
  // 1 or 2 turns in either direction in a loop of 8 beats.
  let turns = select(1.0, 2.0, hash(seed + 3u) < 0.5) * select(-1.0, 1.0, hash(seed + 4u) < 0.5);
  let angle = TAU * (hash(seed + 5u) + turns * params.t / 8.0);

  let u = fract(params.t);
  let va = vertices[edge.a].xyz;
  let vb = vertices[edge.b].xyz;
  let explosion = mix(WEAK_EXPLOSION, STRONG_EXPLOSION, params.strength)
    * pulse(u, EXPLOSION_ATTACK_BEATS, EXPLOSION_DECAY_BEATS);
  let offset = normalize(va + vb) * explosion;
  let pa = rotate(va + offset, axis, angle);
  let pb = rotate(vb + offset, axis, angle);
  let a = project(pa, center, size);
  let b = project(pb, center, size);

  var corners = array(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
  );
  let corner = corners[v];
  let ab = b - a;
  // An edge pointing at the camera can be a point on the screen.
  let direction = select(vec2f(1.0, 0.0), normalize(ab), dot(ab, ab) > 0.0);
  let normal = vec2f(-direction.y, direction.x);
  // One more px than half the stroke width leaves room for antialiasing.
  let reach = STROKE_WIDTH / 2.0 + 1.0;
  let p = select(a, b, corner.x > 0.0) + (direction * corner.x + normal * corner.y) * reach;

  let light = mix(OPACITY, 1.0, pulse(u, FLASH_ATTACK_BEATS, FLASH_DECAY_BEATS));

  var output: VertexOutput;
  output.position = vec4f(p.x / (SIZE.x / 2.0) - 1.0, 1.0 - p.y / (SIZE.y / 2.0), 0.0, 1.0);
  output.a = a;
  output.b = b;
  output.opacities = vec2f(depthOpacity(pa), depthOpacity(pb)) * light;
  output.color = mix(vec3f(1.0), hueColor(fract(f32(edge.cell) * GOLDEN_RATIO)), SATURATION);
  return output;
}

// The distance from p to the segment from a to b, and where the closest point is on the segment.
fn sdSegment(p: vec2f, a: vec2f, b: vec2f) -> vec2f {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return vec2f(length(pa - ba * h), h);
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  let e = sdSegment(input.position.xy, input.a, input.b);
  let opacity = mix(input.opacities.x, input.opacities.y, e.y);
  return vec4f(input.color, 1.0) * opacity * clamp(STROKE_WIDTH / 2.0 + 0.5 - e.x, 0.0, 1.0);
}
`;

/**
 * Colored wireframes of the regular polyhedra over a black background, each drifting around its
 * place in a grid and turning around its own axis. On each beat, the edges of the solids fly apart and come back, and all the lines light
 * up. The macro is how far the edges fly apart.
 */
export const wireframeSolids: VideoProgram = {
  id: "wireframe-solids",
  name: "wireframeSolids",
  loopBeats: 8,
  create: async ({ device, target }) => {
    const module = device.createShaderModule({ code: WIREFRAME_SOLIDS_WGSL });
    // Overlapping strokes do not add up, so the joints of the edges and the crossings of the lines
    // are no brighter than the rest.
    const maxBlend: GPUBlendComponent = { operation: "max", srcFactor: "one", dstFactor: "one" };
    const pipeline = await device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module },
      fragment: {
        module,
        targets: [{ format: target.format, blend: { color: maxBlend, alpha: maxBlend } }],
      },
    });
    const paramsData = new Float32Array(2);
    const paramsBuffer = device.createBuffer({
      size: paramsData.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const vertexBuffer = device.createBuffer({
      size: VERTEX_DATA.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(vertexBuffer, 0, VERTEX_DATA);
    const edgeBuffer = device.createBuffer({
      size: EDGE_DATA.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(edgeBuffer, 0, EDGE_DATA);
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: paramsBuffer } },
        { binding: 1, resource: { buffer: vertexBuffer } },
        { binding: 2, resource: { buffer: edgeBuffer } },
      ],
    });
    const passDescriptor: GPURenderPassDescriptor = {
      colorAttachments: [
        {
          view: target.createView(),
          clearValue: [0, 0, 0, 1],
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    };
    const edgeCount = EDGE_DATA.length / 3;

    return {
      encode: (encoder, t, macro) => {
        paramsData[0] = t;
        paramsData[1] = macro;
        device.queue.writeBuffer(paramsBuffer, 0, paramsData);
        const pass = encoder.beginRenderPass(passDescriptor);
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.draw(6, edgeCount);
        pass.end();
      },
      destroy: () => {
        paramsBuffer.destroy();
        vertexBuffer.destroy();
        edgeBuffer.destroy();
      },
    };
  },
};
