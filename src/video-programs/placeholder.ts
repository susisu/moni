import { FULLSCREEN_VERTEX_WGSL } from "../gpu.ts";
import type { VideoProgram } from "../video-program.ts";

const PLACEHOLDER_WGSL = /* wgsl */ `
${FULLSCREEN_VERTEX_WGSL}

@group(0) @binding(0) var<uniform> t: f32;

fn hueToRgb(hue: f32) -> vec3f {
  let k = fract(hue + vec3f(0.0, 2.0 / 3.0, 1.0 / 3.0));
  return clamp(abs(k * 6.0 - 3.0) - 1.0, vec3f(0.0), vec3f(1.0));
}

@fragment fn fs() -> @location(0) vec4f {
  let brightness = mix(0.25, 1.0, 1.0 - fract(t));
  return vec4f(hueToRgb(t / 8.0) * brightness, 1.0);
}
`;

/**
 * A temporary video program. It fills the texture with a color whose hue goes around once in the
 * loop and whose brightness drops off on every beat.
 */
export const placeholder: VideoProgram = {
  loopBeats: 8,
  create: async ({ device, target }) => {
    const module = device.createShaderModule({ code: PLACEHOLDER_WGSL });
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
          clearValue: [0, 0, 0, 0],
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
