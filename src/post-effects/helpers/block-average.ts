import { CHANNEL_FORMAT } from "../../compositor.ts";
import { FULLSCREEN_VERTEX_WGSL } from "../../gpu.ts";
import type { PostEffect } from "../../post-effect.ts";

export type BlockAveragePostEffectOptions = {
  readonly id: string;
  readonly name: string;
  /**
   * The size in px of the square blocks into which the source is divided from the top left. The
   * blocks at the right and bottom edges are cut off if it does not divide the size of the source.
   */
  readonly blockSize: number;
  /**
   * WGSL code of a fragment shader `fs` that draws each pixel of the target. The constant
   * `BLOCK_SIZE: u32` is the block size, and its binding at group 0, binding 0 is a
   * `texture_2d<f32>` that has the average of each block of the source in a texel.
   */
  readonly drawWgsl: string;
};

/**
 * Makes a post effect that draws the target from the averages of the blocks of the source. The
 * averages are drawn to a small texture first, so that each texel of the source is read only once.
 */
export function blockAveragePostEffect(options: BlockAveragePostEffectOptions): PostEffect {
  const { id, name, blockSize, drawWgsl } = options;
  const averageCode = /* wgsl */ `
${FULLSCREEN_VERTEX_WGSL}

@group(0) @binding(0) var source: texture_2d<f32>;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = textureDimensions(source);
  let first = vec2u(position.xy) * ${blockSize}u;
  let end = min(first + ${blockSize}u, size);
  var sum = vec4f(0.0);
  for (var y = first.y; y < end.y; y++) {
    for (var x = first.x; x < end.x; x++) {
      sum += textureLoad(source, vec2u(x, y), 0);
    }
  }
  return sum / f32((end.x - first.x) * (end.y - first.y));
}
`;
  const drawCode = `${FULLSCREEN_VERTEX_WGSL}\nconst BLOCK_SIZE = ${blockSize}u;\n${drawWgsl}`;

  return {
    id,
    name,
    create: async ({ device }) => {
      const createPipeline = async (code: string): Promise<GPURenderPipeline> => {
        const module = device.createShaderModule({ code });
        return await device.createRenderPipelineAsync({
          layout: "auto",
          vertex: { module },
          fragment: { module, targets: [{ format: CHANNEL_FORMAT }] },
        });
      };
      const [averagePipeline, drawPipeline] = await Promise.all([
        createPipeline(averageCode),
        createPipeline(drawCode),
      ]);

      let averages: Averages | undefined = undefined;
      const getAverages = (source: GPUTexture): Averages => {
        if (averages === undefined) {
          const texture = device.createTexture({
            size: [Math.ceil(source.width / blockSize), Math.ceil(source.height / blockSize)],
            format: CHANNEL_FORMAT,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
          });
          averages = {
            texture,
            passDescriptor: {
              colorAttachments: [{ view: texture.createView(), loadOp: "clear", storeOp: "store" }],
            },
            drawBindGroup: device.createBindGroup({
              layout: drawPipeline.getBindGroupLayout(0),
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
      const drawPassDescriptors = new Map<GPUTexture, GPURenderPassDescriptor>();
      const getDrawPassDescriptor = (target: GPUTexture): GPURenderPassDescriptor => {
        let passDescriptor = drawPassDescriptors.get(target);
        if (passDescriptor === undefined) {
          passDescriptor = {
            colorAttachments: [{ view: target.createView(), loadOp: "clear", storeOp: "store" }],
          };
          drawPassDescriptors.set(target, passDescriptor);
        }
        return passDescriptor;
      };

      return {
        encode: (encoder, t, source, target) => {
          const { passDescriptor, drawBindGroup } = getAverages(source);

          const averagePass = encoder.beginRenderPass(passDescriptor);
          averagePass.setPipeline(averagePipeline);
          averagePass.setBindGroup(0, getAverageBindGroup(source));
          averagePass.draw(3);
          averagePass.end();

          const drawPass = encoder.beginRenderPass(getDrawPassDescriptor(target));
          drawPass.setPipeline(drawPipeline);
          drawPass.setBindGroup(0, drawBindGroup);
          drawPass.draw(3);
          drawPass.end();
        },
        destroy: () => {
          averages?.texture.destroy();
        },
      };
    },
  };
}

type Averages = {
  readonly texture: GPUTexture;
  readonly passDescriptor: GPURenderPassDescriptor;
  readonly drawBindGroup: GPUBindGroup;
};
