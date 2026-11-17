import { FULLSCREEN_VERTEX_WGSL } from "./gpu.ts";

/** Format of the channel texture. */
export const CHANNEL_FORMAT: GPUTextureFormat = "rgba8unorm";

export type Compositor = {
  /**
   * The texture that the channel draws to, of the same size as the screen. Its alpha is
   * premultiplied.
   */
  readonly channelTexture: GPUTexture;
  /** Encodes commands that draw the channel texture on the screen. */
  readonly encode: (encoder: GPUCommandEncoder) => void;
};

const COMPOSITE_WGSL = /* wgsl */ `
${FULLSCREEN_VERTEX_WGSL}

@group(0) @binding(0) var channel: texture_2d<f32>;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  return textureLoad(channel, vec2u(position.xy), 0);
}
`;

const PREMULTIPLIED_OVER: GPUBlendState = {
  color: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
  alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
};

export function createCompositor(device: GPUDevice, screen: HTMLCanvasElement): Compositor {
  const context = screen.getContext("webgpu");
  if (context === null) {
    throw new Error("WebGPU context is not available");
  }
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: "opaque" });

  const channelTexture = device.createTexture({
    size: [screen.width, screen.height],
    format: CHANNEL_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  });

  const module = device.createShaderModule({ code: COMPOSITE_WGSL });
  const pipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module },
    fragment: { module, targets: [{ format, blend: PREMULTIPLIED_OVER }] },
  });
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: channelTexture.createView() }],
  });

  // Reused on every frame, replacing the view of the current canvas texture.
  let colorAttachment: GPURenderPassColorAttachment | undefined = undefined;
  const colorAttachments: GPURenderPassColorAttachment[] = [];
  const passDescriptor: GPURenderPassDescriptor = { colorAttachments };

  return {
    channelTexture,
    encode: (encoder) => {
      const view = context.getCurrentTexture().createView();
      if (colorAttachment === undefined) {
        colorAttachment = { view, clearValue: [0, 0, 0, 1], loadOp: "clear", storeOp: "store" };
        colorAttachments.push(colorAttachment);
      } else {
        colorAttachment.view = view;
      }
      const pass = encoder.beginRenderPass(passDescriptor);
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.draw(3);
      pass.end();
    },
  };
}
