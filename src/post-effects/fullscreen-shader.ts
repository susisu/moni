import { CHANNEL_FORMAT } from "../compositor.ts";
import { FULLSCREEN_VERTEX_WGSL } from "../gpu.ts";
import type { PostEffect } from "../post-effect.ts";

export type FullscreenShaderPostEffectOptions = {
  readonly id: string;
  readonly name: string;
  /**
   * WGSL code of a fragment shader `fs` that draws each pixel of the target. Its bindings at
   * group 0 are:
   *
   * - binding 0: a uniform struct of `t: f32` and `loopCount: u32` in this order. `loopCount` is
   *   the number of times `t` has jumped back since the instance was created, which lets the
   *   effect vary from loop to loop.
   * - binding 1: the source texture, `texture_2d<f32>`.
   * - binding 2: the sampler for the source texture.
   */
  readonly fragmentWgsl: string;
  readonly sampler: GPUSamplerDescriptor;
};

/** Makes a post effect that draws the whole target with a single fragment shader. */
export function fullscreenShaderPostEffect(options: FullscreenShaderPostEffectOptions): PostEffect {
  const { id, name, fragmentWgsl, sampler: samplerDescriptor } = options;
  const code = `${FULLSCREEN_VERTEX_WGSL}\n${fragmentWgsl}`;
  return {
    id,
    name,
    create: async ({ device }) => {
      const module = device.createShaderModule({ code });
      const pipeline = await device.createRenderPipelineAsync({
        layout: "auto",
        vertex: { module },
        fragment: { module, targets: [{ format: CHANNEL_FORMAT }] },
      });
      const sampler = device.createSampler(samplerDescriptor);
      const paramsData = new ArrayBuffer(8);
      const tView = new Float32Array(paramsData, 0, 1);
      const loopCountView = new Uint32Array(paramsData, 4, 1);
      const paramsBuffer = device.createBuffer({
        size: paramsData.byteLength,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });

      const bindGroups = new Map<GPUTexture, GPUBindGroup>();
      const getBindGroup = (source: GPUTexture): GPUBindGroup => {
        let bindGroup = bindGroups.get(source);
        if (bindGroup === undefined) {
          bindGroup = device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer: paramsBuffer } },
              { binding: 1, resource: source.createView() },
              { binding: 2, resource: sampler },
            ],
          });
          bindGroups.set(source, bindGroup);
        }
        return bindGroup;
      };
      const passDescriptors = new Map<GPUTexture, GPURenderPassDescriptor>();
      const getPassDescriptor = (target: GPUTexture): GPURenderPassDescriptor => {
        let passDescriptor = passDescriptors.get(target);
        if (passDescriptor === undefined) {
          passDescriptor = {
            colorAttachments: [{ view: target.createView(), loadOp: "clear", storeOp: "store" }],
          };
          passDescriptors.set(target, passDescriptor);
        }
        return passDescriptor;
      };

      let previousT = 0;
      let loopCount = 0;

      return {
        encode: (encoder, t, source, target) => {
          if (t < previousT) {
            loopCount += 1;
          }
          previousT = t;
          tView[0] = t;
          loopCountView[0] = loopCount;
          device.queue.writeBuffer(paramsBuffer, 0, paramsData);
          const pass = encoder.beginRenderPass(getPassDescriptor(target));
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, getBindGroup(source));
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
