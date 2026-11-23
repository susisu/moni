import { CHANNEL_FORMAT } from "../compositor.ts";
import { FULLSCREEN_VERTEX_WGSL } from "../gpu.ts";
import type { PostEffect } from "../post-effect.ts";

const WAVE_WGSL = /* wgsl */ `
${FULLSCREEN_VERTEX_WGSL}

const TAU = 6.28318531;

const AMPLITUDE = 40.0;
const WAVELENGTH = 270.0;
// Must divide 8 so that the wave does not jump when t jumps back.
const PERIOD_BEATS = 2.0;

@group(0) @binding(0) var<uniform> t: f32;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let offset = AMPLITUDE * sin(TAU * (position.y / WAVELENGTH - t / PERIOD_BEATS));
  let size = vec2f(textureDimensions(source));
  return textureSample(source, source_sampler, (position.xy + vec2f(offset, 0.0)) / size);
}
`;

/**
 * Shifts each row horizontally along a sine wave that travels down the screen. What is shifted out
 * of one side comes in from the other.
 */
export const wave: PostEffect = {
  id: "wave",
  name: "wave",
  create: async ({ device }) => {
    const module = device.createShaderModule({ code: WAVE_WGSL });
    const pipeline = await device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module },
      fragment: { module, targets: [{ format: CHANNEL_FORMAT }] },
    });
    const sampler = device.createSampler({
      addressModeU: "repeat",
      addressModeV: "clamp-to-edge",
      magFilter: "linear",
      minFilter: "linear",
    });
    const tData = new Float32Array(1);
    const tBuffer = device.createBuffer({
      size: tData.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    const bindGroups = new Map<GPUTexture, GPUBindGroup>();
    const getBindGroup = (source: GPUTexture): GPUBindGroup => {
      let bindGroup = bindGroups.get(source);
      if (bindGroup === undefined) {
        bindGroup = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: tBuffer } },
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

    return {
      encode: (encoder, t, source, target) => {
        tData[0] = t;
        device.queue.writeBuffer(tBuffer, 0, tData);
        const pass = encoder.beginRenderPass(getPassDescriptor(target));
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, getBindGroup(source));
        pass.draw(3);
        pass.end();
      },
      destroy: () => {
        tBuffer.destroy();
      },
    };
  },
};
