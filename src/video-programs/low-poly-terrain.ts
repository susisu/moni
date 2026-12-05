import type { VideoProgram } from "../video-program.ts";

const LOOP_BEATS = 16;
const COLUMNS = 48;
const ROWS = 28;
const SAMPLE_COUNT = 4;
const DEPTH_FORMAT: GPUTextureFormat = "depth24plus";

const LOW_POLY_TERRAIN_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const ASPECT = 1920.0 / 1080.0;
// The terrain is on a grid of cells of size 1 with x to the right and z ahead. Each corner of the
// cells is shifted by up to JITTER on the ground, and each cell is split into two triangles along
// one of its diagonals. The camera moves SPEED rows per beat, and the terrain repeats every PERIOD
// rows so that it loops with the beats.
const COLUMNS = ${COLUMNS}u;
const SPEED = 1.0;
const PERIOD = ${LOOP_BEATS}.0 * SPEED;
const JITTER = 0.3;
// Rows are drawn from FIRST_ROW rows ahead of the camera, which is behind it so that the bottom of
// the screen is always covered.
const FIRST_ROW = -2;
// The terrain is a sum of two octaves of noise, whose lattice cells are NOISE_CELL and half of it
// wide. Its height is up to about amplitude, which goes from LOW_AMPLITUDE with ruggedness = 0 to
// HIGH_AMPLITUDE with ruggedness = 1. CAMERA_HEIGHT must be above it.
const NOISE_CELL = 4.0;
const LOW_AMPLITUDE = 0.5;
const HIGH_AMPLITUDE = 2.0;
const CAMERA_HEIGHT = 3.0;
// The camera looks down by PITCH rad, with a vertical field of view of FOV rad.
const PITCH = 0.6;
const FOV = 0.87;
const NEAR = 0.05;
const FAR = 40.0;
// A flat face is the color itself. A face turned toward LIGHT is mixed with white by up to TINT,
// and one turned away from it is mixed with black by up to SHADE.
const LIGHT = vec3f(-1.0, 1.5, 1.0);
const CONTRAST = 2.0;
const TINT = 0.5;
const SHADE = 0.5;
// Faces fade into black from FOG_START to FOG_END rows ahead of the camera. The last row drawn must
// be beyond FOG_END.
const FOG_START = 6.0;
const FOG_END = 22.0;
// On each beat, the faces change to the color of the beat from FRONT_START rows ahead of the camera
// to FOG_END in WAVE_BEATS.
const FRONT_START = -2.0;
const WAVE_BEATS = 0.5;

struct Params {
  t: f32,
  ruggedness: f32,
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

fn wrap(n: i32, period: i32) -> i32 {
  return ((n % period) + period) % period;
}

// A hash of a point on a lattice that repeats every period along the z axis.
fn latticeHash(x: i32, z: i32, period: i32, seed: u32) -> u32 {
  return hash(bitcast<u32>(x) + hash(u32(wrap(z, period)) + hash(seed)));
}

fn unitRandom(h: u32) -> f32 {
  return f32(h >> 8u) / 16777216.0;
}

// Perlin noise that repeats every period cells along the z axis.
fn perlin(p: vec2f, period: i32, seed: u32) -> f32 {
  let cell = vec2i(floor(p));
  let f = fract(p);
  let s = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  var corners: array<f32, 4>;
  for (var i = 0; i < 4; i++) {
    let offset = vec2i(i & 1, i >> 1);
    let c = cell + offset;
    let angle = TAU * unitRandom(latticeHash(c.x, c.y, period, seed));
    corners[i] = dot(vec2f(cos(angle), sin(angle)), f - vec2f(offset));
  }
  return mix(mix(corners[0], corners[1], s.x), mix(corners[2], corners[3], s.x), s.y);
}

fn corner(x: i32, z: i32, amplitude: f32) -> vec3f {
  let period = i32(PERIOD);
  let jitter = vec2f(
    unitRandom(latticeHash(x, z, period, 0u)),
    unitRandom(latticeHash(x, z, period, 1u)),
  );
  let p = vec2f(f32(x), f32(z)) + (jitter * 2.0 - 1.0) * JITTER;
  let noiseCells = i32(PERIOD / NOISE_CELL);
  let height = perlin(p / NOISE_CELL, noiseCells, 2u)
    + 0.5 * perlin(p / (NOISE_CELL / 2.0), noiseCells * 2, 3u);
  return vec3f(p.x, amplitude * height, p.y);
}

fn faceColor(normal: vec3f, base: vec3f) -> vec3f {
  let light = normalize(LIGHT);
  let k = clamp((dot(normal, light) - light.y) * CONTRAST, -1.0, 1.0);
  return select(mix(base, vec3f(0.0), -k * SHADE), mix(base, vec3f(1.0), k * TINT), k > 0.0);
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) color: vec3f,
}

@vertex fn vs(@builtin(vertex_index) v: u32) -> VertexOutput {
  let t = params.t;
  let cameraZ = SPEED * t;
  let amplitude = mix(LOW_AMPLITUDE, HIGH_AMPLITUDE, params.ruggedness);

  // Each cell is 6 vertices: 2 triangles of 3 of its corners, which are numbered 0 to 3 as
  // (x, z) = (0, 0), (1, 0), (0, 1), (1, 1).
  let cell = v / 6u;
  let x = i32(cell % COLUMNS) - i32(COLUMNS / 2u);
  let z = i32(floor(cameraZ)) + FIRST_ROW + i32(cell / COLUMNS);
  var triangles = array(0u, 1u, 3u, 0u, 3u, 2u, 0u, 1u, 2u, 1u, 3u, 2u);
  let diagonal = latticeHash(x, z, i32(PERIOD), 4u) & 1u;
  let k = v % 6u;
  let first = diagonal * 6u + k / 3u * 3u;
  var points: array<vec3f, 3>;
  for (var i = 0u; i < 3u; i++) {
    let c = triangles[first + i];
    points[i] = corner(x + i32(c & 1u), z + i32(c >> 1u), amplitude);
  }
  let n = normalize(cross(points[1] - points[0], points[2] - points[0]));
  let normal = select(n, -n, n.y < 0.0);
  let ahead = (points[0].z + points[1].z + points[2].z) / 3.0 - cameraZ;

  let beat = i32(floor(t));
  let front = mix(FRONT_START, FOG_END, (t - floor(t)) / WAVE_BEATS);
  let base = color(select(beat - 1, beat, ahead < front));
  let fog = smoothstep(FOG_START, FOG_END, ahead);

  let r = points[k % 3u] - vec3f(0.0, CAMERA_HEIGHT, cameraZ);
  let up = r.y * cos(PITCH) + r.z * sin(PITCH);
  let depth = r.z * cos(PITCH) - r.y * sin(PITCH);
  let focal = 1.0 / tan(FOV / 2.0);

  var output: VertexOutput;
  output.position = vec4f(
    r.x * focal / ASPECT,
    up * focal,
    (depth - NEAR) * FAR / (FAR - NEAR),
    depth,
  );
  output.color = mix(faceColor(normal, base), vec3f(0.0), fog);
  return output;
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  return vec4f(input.color, 1.0);
}
`;

/**
 * A flight over a terrain of flat-shaded triangles, which fades into black in the distance. The
 * faces are in shades of a color by how they face the light. On each beat, the next of 8 colors
 * spreads from near to far. The macro is how high the mountains are.
 */
export const lowPolyTerrain: VideoProgram = {
  id: "low-poly-terrain",
  name: "lowPolyTerrain",
  loopBeats: LOOP_BEATS,
  create: async ({ device, target }) => {
    const module = device.createShaderModule({ code: LOW_POLY_TERRAIN_WGSL });
    const pipeline = await device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module },
      fragment: { module, targets: [{ format: target.format }] },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: "less" },
      multisample: { count: SAMPLE_COUNT },
    });
    const paramsData = new Float32Array(2);
    const paramsBuffer = device.createBuffer({
      size: paramsData.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: paramsBuffer } }],
    });
    // Multisampling smooths the edges of the triangles.
    const colorTexture = device.createTexture({
      size: [target.width, target.height],
      format: target.format,
      sampleCount: SAMPLE_COUNT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    const depthTexture = device.createTexture({
      size: [target.width, target.height],
      format: DEPTH_FORMAT,
      sampleCount: SAMPLE_COUNT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    const passDescriptor: GPURenderPassDescriptor = {
      colorAttachments: [
        {
          view: colorTexture.createView(),
          resolveTarget: target.createView(),
          clearValue: [0, 0, 0, 1],
          loadOp: "clear",
          storeOp: "discard",
        },
      ],
      depthStencilAttachment: {
        view: depthTexture.createView(),
        depthClearValue: 1,
        depthLoadOp: "clear",
        depthStoreOp: "discard",
      },
    };
    const vertexCount = COLUMNS * ROWS * 6;

    return {
      encode: (encoder, t, macro) => {
        paramsData[0] = t;
        paramsData[1] = macro;
        device.queue.writeBuffer(paramsBuffer, 0, paramsData);
        const pass = encoder.beginRenderPass(passDescriptor);
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.draw(vertexCount);
        pass.end();
      },
      destroy: () => {
        paramsBuffer.destroy();
        colorTexture.destroy();
        depthTexture.destroy();
      },
    };
  },
};
