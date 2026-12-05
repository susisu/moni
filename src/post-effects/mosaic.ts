import { CHANNEL_FORMAT } from "../compositor.ts";
import { FULLSCREEN_VERTEX_WGSL } from "../gpu.ts";
import type { PostEffect } from "../post-effect.ts";

const BLOCK_SIZE = 24;

const AVERAGE_WGSL = /* wgsl */ `
${FULLSCREEN_VERTEX_WGSL}

@group(0) @binding(0) var source: texture_2d<f32>;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = textureDimensions(source);
  let first = vec2u(position.xy) * ${BLOCK_SIZE}u;
  let end = min(first + ${BLOCK_SIZE}u, size);
  var sum = vec4f(0.0);
  for (var y = first.y; y < end.y; y++) {
    for (var x = first.x; x < end.x; x++) {
      sum += textureLoad(source, vec2u(x, y), 0);
    }
  }
  return sum / f32((end.x - first.x) * (end.y - first.y));
}
`;

const ENLARGE_WGSL = /* wgsl */ `
${FULLSCREEN_VERTEX_WGSL}

@group(0) @binding(0) var averages: texture_2d<f32>;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  return textureLoad(averages, vec2u(position.xy) / ${BLOCK_SIZE}u, 0);
}
`;

type Averages = {
  readonly texture: GPUTexture;
  readonly passDescriptor: GPURenderPassDescriptor;
  readonly enlargeBindGroup: GPUBindGroup;
};

/**
 * The average of each block is drawn to a texel of a small texture first, so that each texel of
 * the source is read only once.
 */
export const mosaic: PostEffect = {
  id: "mosaic",
  name: "mosaic",
  create: async ({ device }) => {
    const createPipeline = async (code: string): Promise<GPURenderPipeline> => {
      const module = device.createShaderModule({ code });
      return await device.createRenderPipelineAsync({
        layout: "auto",
        vertex: { module },
        fragment: { module, targets: [{ format: CHANNEL_FORMAT }] },
      });
    };
    const [averagePipeline, enlargePipeline] = await Promise.all([
      createPipeline(AVERAGE_WGSL),
      createPipeline(ENLARGE_WGSL),
    ]);

    let averages: Averages | undefined = undefined;
    const getAverages = (source: GPUTexture): Averages => {
      if (averages === undefined) {
        const texture = device.createTexture({
          size: [Math.ceil(source.width / BLOCK_SIZE), Math.ceil(source.height / BLOCK_SIZE)],
          format: CHANNEL_FORMAT,
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        });
        averages = {
          texture,
          passDescriptor: {
            colorAttachments: [{ view: texture.createView(), loadOp: "clear", storeOp: "store" }],
          },
          enlargeBindGroup: device.createBindGroup({
            layout: enlargePipeline.getBindGroupLayout(0),
            entries: [{ binding: 0, resource: texture.createView() }],
          }),
        };
      }
      return averages;
    };
    const averageBindGroups = new Map<GPUTexture, GPUBindGroup>();
    const getAverageBindGroup = (source: GPUTexture): GPUBindGroup => {
      let bindGroup = averageBindGroups.get(source);
      if (bindGroup === undefined) {
        bindGroup = device.createBindGroup({
          layout: averagePipeline.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: source.createView() }],
        });
        averageBindGroups.set(source, bindGroup);
      }
      return bindGroup;
    };
    const enlargePassDescriptors = new Map<GPUTexture, GPURenderPassDescriptor>();
    const getEnlargePassDescriptor = (target: GPUTexture): GPURenderPassDescriptor => {
      let passDescriptor = enlargePassDescriptors.get(target);
      if (passDescriptor === undefined) {
        passDescriptor = {
          colorAttachments: [{ view: target.createView(), loadOp: "clear", storeOp: "store" }],
        };
        enlargePassDescriptors.set(target, passDescriptor);
      }
      return passDescriptor;
    };

    return {
      encode: (encoder, t, source, target) => {
        const { passDescriptor, enlargeBindGroup } = getAverages(source);

        const averagePass = encoder.beginRenderPass(passDescriptor);
        averagePass.setPipeline(averagePipeline);
        averagePass.setBindGroup(0, getAverageBindGroup(source));
        averagePass.draw(3);
        averagePass.end();

        const enlargePass = encoder.beginRenderPass(getEnlargePassDescriptor(target));
        enlargePass.setPipeline(enlargePipeline);
        enlargePass.setBindGroup(0, enlargeBindGroup);
        enlargePass.draw(3);
        enlargePass.end();
      },
      destroy: () => {
        averages?.texture.destroy();
      },
    };
  },
};
