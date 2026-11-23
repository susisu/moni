import { FULLSCREEN_VERTEX_WGSL } from "../gpu.ts";
import type { VideoProgram } from "../video-program.ts";

const TILE_WAVE_WGSL = /* wgsl */ `
${FULLSCREEN_VERTEX_WGSL}

const PI = 3.14159265;

const TILE_SIZE = 120.0;
const COLUMNS = 16u;
const ROWS = 9u;
const GAP = 8.0;
// A tile starts to flip after the wave reaches it, at up to SWEEP_BEATS from the start of the beat,
// and takes FLIP_BEATS. Their sum must not exceed 1 so that all the tiles have flipped by the end of
// the beat.
const SWEEP_BEATS = 0.5;
const FLIP_BEATS = 0.5;
const BACKGROUND_COLOR = vec3f(0.04, 0.04, 0.08);
const EVEN_COLOR = vec3f(0.12, 0.2, 0.42);
const ODD_COLOR = vec3f(0.36, 0.16, 0.4);

@group(0) @binding(0) var<uniform> t: f32;

fn coverage(d: f32) -> f32 {
  return clamp(0.5 - d, 0.0, 1.0);
}

fn easeInOut(u: f32) -> f32 {
  if (u < 0.5) {
    return 4.0 * u * u * u;
  }
  let v = 2.0 - 2.0 * u;
  return 1.0 - v * v * v / 2.0;
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  // t can round up to 16 when converted to f32.
  let beat = u32(t) % 16u;
  // 0: left to right, 1: top to bottom, 2: right to left, 3: bottom to top.
  let direction = beat / 4u;
  let horizontal = direction % 2u == 0u;

  let tile = vec2u(position.xy / TILE_SIZE);
  var reached = select(f32(tile.y) / f32(ROWS - 1u), f32(tile.x) / f32(COLUMNS - 1u), horizontal);
  if (direction >= 2u) {
    reached = 1.0 - reached;
  }
  let flip = easeInOut(clamp((fract(t) - reached * SWEEP_BEATS) / FLIP_BEATS, 0.0, 1.0));

  // The tile shrinks to nothing along the direction of the wave, and comes back in the next color.
  let flipped = select(0u, 1u, flip >= 0.5);
  let fill = select(EVEN_COLOR, ODD_COLOR, (beat + flipped) % 2u == 1u);
  let width = abs(cos(PI * flip));
  let extent = 0.5 * (TILE_SIZE - GAP) * select(vec2f(1.0, width), vec2f(width, 1.0), horizontal);
  let p = abs(position.xy - (vec2f(tile) + 0.5) * TILE_SIZE) - extent;
  let color = mix(BACKGROUND_COLOR, fill, coverage(max(p.x, p.y)));
  return vec4f(color, 1.0);
}
`;

/**
 * Tiles covering the whole screen. On each beat, a wave crosses the screen and flips the tiles to
 * the other color. The wave changes its direction every 4 beats.
 */
export const tileWave: VideoProgram = {
  id: "tile-wave",
  name: "tileWave",
  loopBeats: 16,
  create: async ({ device, target }) => {
    const module = device.createShaderModule({ code: TILE_WAVE_WGSL });
    const pipeline = await device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module },
      fragment: { module, targets: [{ format: target.format }] },
    });
    const tData = new Float32Array(1);
    const tBuffer = device.createBuffer({
      size: tData.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: tBuffer } }],
    });
    const passDescriptor: GPURenderPassDescriptor = {
      colorAttachments: [
        {
          view: target.createView(),
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    };

    return {
      encode: (encoder, t) => {
        tData[0] = t;
        device.queue.writeBuffer(tBuffer, 0, tData);
        const pass = encoder.beginRenderPass(passDescriptor);
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.draw(3);
        pass.end();
      },
      destroy: () => {
        tBuffer.destroy();
      },
    };
  },
};
