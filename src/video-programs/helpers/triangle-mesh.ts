import type { VideoProgram } from "../../video-program.ts";

const SAMPLE_COUNT = 4;
const DEPTH_FORMAT: GPUTextureFormat = "depth24plus";

export type TriangleMeshProgramOptions = {
  readonly id: string;
  readonly name: string;
  readonly loopBeats: number;
  /**
   * WGSL code of a vertex shader `vs` and a fragment shader `fs`. Its uniform at group 0, binding 0
   * is a struct of two f32, `t` and `macro` in this order.
   */
  readonly wgsl: string;
  readonly vertexCount: number;
  readonly instanceCount?: number;
};

/**
 * Makes a video program that draws a list of triangles, which the vertex shader makes from the
 * vertex and instance indices without vertex buffers. The triangles are depth-tested and
 * multisampled, over an opaque black background.
 */
export function triangleMeshProgram(options: TriangleMeshProgramOptions): VideoProgram {
  const { id, name, loopBeats, wgsl, vertexCount, instanceCount = 1 } = options;
  return {
    id,
    name,
    loopBeats,
    create: async ({ device, target }) => {
      const module = device.createShaderModule({ code: wgsl });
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
          pass.draw(vertexCount, instanceCount);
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
}
