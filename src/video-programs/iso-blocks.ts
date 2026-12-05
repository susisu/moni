import type { VideoProgram } from "../video-program.ts";

const GRID = 14;
const SAMPLE_COUNT = 4;
const DEPTH_FORMAT: GPUTextureFormat = "depth24plus";

const ISO_BLOCKS_WGSL = /* wgsl */ `
const SIZE = vec2f(1920.0, 1080.0);
// The blocks stand on a grid of GRID by GRID cells of size 1 on the ground, with the center of the
// grid at the center of the screen. They are seen in a parallel projection from 30 degrees above
// the ground, where each cell appears as a rhombus TILE_WIDTH px wide and half as high.
const GRID = ${GRID}u;
const TILE_WIDTH = 384.0;
// The top of a block is at one of LEVELS levels, LEVEL_HEIGHT apart. Its sides go down to BOTTOM,
// which is hidden behind the blocks in front of it.
const LEVELS = 4u;
const LEVEL_HEIGHT = 0.5;
const BOTTOM = -8.0;
// On each beat, every block jumps to a level in HOP_BEATS, going up by JUMP at the middle of the
// hop. The blocks start one after another from the center of the grid outward, delay beats later
// per cell of distance from it, where delay goes from SHORT_DELAY with spread = 0 to LONG_DELAY
// with spread = 1. The blocks far from the center start no later than they can land by the end of
// the beat.
const HOP_BEATS = 0.4;
const JUMP = 0.2;
const SHORT_DELAY = 0.015;
const LONG_DELAY = 0.11;
const TOP_TINT = 0.3;
const RIGHT_SHADE = 0.3;
// Small enough to keep the depths of all the blocks in [0, 1].
const DEPTH_SCALE = 1.0 / 32.0;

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

// The level that the block in cell jumps to on beat. It repeats every 8 beats.
fn level(cell: vec2i, beat: i32) -> f32 {
  let b = u32(((beat % 8) + 8) % 8);
  return f32(hash(bitcast<u32>(cell.x) + hash(bitcast<u32>(cell.y) + hash(b))) % LEVELS);
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) color: vec3f,
}

// Each instance is a block, of which the top, the left side (facing +z), and the right side
// (facing +x) can be seen. Each of them is 6 vertices: 2 triangles of its 4 corners.
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VertexOutput {
  let t = params.t;
  let beat = i32(floor(t));
  let u = t - floor(t);
  let cell = vec2i(i32(i % GRID), i32(i / GRID)) - i32(GRID / 2u);

  let delayPerCell = mix(SHORT_DELAY, LONG_DELAY, params.spread);
  let delay = min(length(vec2f(cell) + 0.5) * delayPerCell, 1.0 - HOP_BEATS);
  let progress = clamp((u - delay) / HOP_BEATS, 0.0, 1.0);
  let previous = level(cell, beat - 1);
  let next = level(cell, beat);
  let top = LEVEL_HEIGHT * mix(previous, next, smoothstep(0.0, 1.0, progress))
    + JUMP * 4.0 * progress * (1.0 - progress);

  var corners = array(
    vec3f(0.0, 1.0, 0.0), vec3f(1.0, 1.0, 0.0), vec3f(1.0, 1.0, 1.0), vec3f(0.0, 1.0, 1.0),
    vec3f(0.0, 1.0, 1.0), vec3f(1.0, 1.0, 1.0), vec3f(1.0, 0.0, 1.0), vec3f(0.0, 0.0, 1.0),
    vec3f(1.0, 1.0, 1.0), vec3f(1.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), vec3f(1.0, 0.0, 1.0),
  );
  var quad = array(0u, 1u, 2u, 0u, 2u, 3u);
  let face = v / 6u;
  let c = corners[face * 4u + quad[v % 6u]];
  let p = vec3f(f32(cell.x) + c.x, mix(BOTTOM, top, c.y), f32(cell.y) + c.z);

  let screen = vec2f(
    (p.x - p.z) * TILE_WIDTH / 2.0,
    (p.x + p.z) * TILE_WIDTH / 4.0 - p.y * TILE_WIDTH * sqrt(3.0 / 8.0),
  );
  let nearness = (p.x + p.z) * sqrt(3.0 / 8.0) + p.y / 2.0;

  let base = color(select(beat - 1, beat, u >= delay));
  var tones = array(mix(base, vec3f(1.0), TOP_TINT), base, mix(base, vec3f(0.0), RIGHT_SHADE));

  var output: VertexOutput;
  output.position = vec4f(
    screen.x / (SIZE.x / 2.0),
    -screen.y / (SIZE.y / 2.0),
    0.5 - nearness * DEPTH_SCALE,
    1.0,
  );
  output.color = tones[face];
  return output;
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  return vec4f(input.color, 1.0);
}
`;

/**
 * Large blocks on a grid seen from above at an angle, with their tops and sides in shades of a
 * color. On each beat, from the center outward, the blocks jump to other heights and change to the
 * next of 8 colors. The macro is how spread out over the beat the blocks jump.
 */
export const isoBlocks: VideoProgram = {
  id: "iso-blocks",
  name: "isoBlocks",
  loopBeats: 8,
  create: async ({ device, target }) => {
    const module = device.createShaderModule({ code: ISO_BLOCKS_WGSL });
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
    // Multisampling smooths the edges of the blocks.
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

    return {
      encode: (encoder, t, macro) => {
        paramsData[0] = t;
        paramsData[1] = macro;
        device.queue.writeBuffer(paramsBuffer, 0, paramsData);
        const pass = encoder.beginRenderPass(passDescriptor);
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.draw(18, GRID * GRID);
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
