import { FULLSCREEN_VERTEX_WGSL } from "../../gpu.ts";
import type { VideoProgram } from "../../video-program.ts";

export type FullscreenShaderProgramOptions = {
  readonly id: string;
  readonly name: string;
  readonly loopBeats: number;
  /**
   * WGSL code of a fragment shader `fs` that draws each pixel of the target. Its uniform at group 0,
   * binding 0 is a struct of two f32, `t` and `macro` in this order.
   */
  readonly fragmentWgsl: string;
};

/** Makes a video program that draws the whole target with a single fragment shader. */
export function fullscreenShaderProgram(options: FullscreenShaderProgramOptions): VideoProgram {
  const { id, name, loopBeats, fragmentWgsl } = options;
  const code = `${FULLSCREEN_VERTEX_WGSL}\n${fragmentWgsl}`;
  return {
    id,
    name,
    loopBeats,
    create: async ({ device, target }) => {
      const module = device.createShaderModule({ code });
      const pipeline = await device.createRenderPipelineAsync({
        layout: "auto",
        vertex: { module },
        fragment: { module, targets: [{ format: target.format }] },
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
        encode: (encoder, t, macro) => {
          paramsData[0] = t;
          paramsData[1] = macro;
          device.queue.writeBuffer(paramsBuffer, 0, paramsData);
          const pass = encoder.beginRenderPass(passDescriptor);
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, bindGroup);
          pass.draw(3);
          pass.end();
        },
        destroy: () => {
          paramsBuffer.destroy();
        },
      };
    },
  };
}
