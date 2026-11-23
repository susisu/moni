import { type BlendMode, CHANNEL_COUNT, type Channel } from "./core/channel.ts";
import { FULLSCREEN_VERTEX_WGSL } from "./gpu.ts";

/** Format of the channel textures. */
export const CHANNEL_FORMAT: GPUTextureFormat = "rgba8unorm";

export type Compositor = {
  /**
   * The textures that the channels draw to, one for each channel, of the same size as the screen.
   * Their alpha is premultiplied.
   */
  readonly channelTextures: readonly GPUTexture[];
  /**
   * Encodes commands that composite the channels on the screen over black. `order` is the indices
   * of the channels from the bottom layer to the top.
   */
  readonly encode: (
    encoder: GPUCommandEncoder,
    channels: readonly Channel[],
    order: readonly number[],
  ) => void;
};

const BLEND_MODE_IDS: { readonly [M in BlendMode]: number } = {
  normal: 0,
  add: 1,
  multiply: 2,
  screen: 3,
  difference: 4,
};

const CHANNEL_INDICES = Array.from({ length: CHANNEL_COUNT }, (_, i) => i);

const COMPOSITE_WGSL = /* wgsl */ `
${FULLSCREEN_VERTEX_WGSL}

struct Layer {
  @align(16) channel: u32,
  opacity: f32,
  blend_mode: u32,
}

${CHANNEL_INDICES.map((i) => `@group(0) @binding(${i}) var channel${i}: texture_2d<f32>;`).join("\n")}
@group(0) @binding(${CHANNEL_COUNT}) var<uniform> layers: array<Layer, ${CHANNEL_COUNT}>;

// Blends an opaque backdrop color b with a straight (not premultiplied) source color s.
fn blend(mode: u32, b: vec3f, s: vec3f) -> vec3f {
  switch mode {
    case ${BLEND_MODE_IDS.add}u: { return min(b + s, vec3f(1.0)); }
    case ${BLEND_MODE_IDS.multiply}u: { return b * s; }
    case ${BLEND_MODE_IDS.screen}u: { return b + s - b * s; }
    case ${BLEND_MODE_IDS.difference}u: { return abs(b - s); }
    case ${BLEND_MODE_IDS.normal}u, default: { return s; }
  }
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = vec2u(position.xy);
  var colors = array(
${CHANNEL_INDICES.map((i) => `    textureLoad(channel${i}, p, 0),`).join("\n")}
  );
  var color = vec3f(0.0);
  for (var i = 0u; i < ${CHANNEL_COUNT}u; i++) {
    let layer = layers[i];
    let source = colors[layer.channel];
    if (source.a > 0.0) {
      let blended = blend(layer.blend_mode, color, source.rgb / source.a);
      color = mix(color, blended, source.a * layer.opacity);
    }
  }
  return vec4f(color, 1.0);
}
`;

/** Size of `Layer` in the shader, in 32-bit words. */
const LAYER_WORDS = 4;

export function createCompositor(device: GPUDevice, screen: HTMLCanvasElement): Compositor {
  const context = screen.getContext("webgpu");
  if (context === null) {
    throw new Error("WebGPU context is not available");
  }
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: "opaque" });

  const channelTextures = Array.from({ length: CHANNEL_COUNT }, () =>
    device.createTexture({
      size: [screen.width, screen.height],
      format: CHANNEL_FORMAT,
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT
        | GPUTextureUsage.TEXTURE_BINDING
        | GPUTextureUsage.COPY_DST,
    }),
  );

  const layersU32 = new Uint32Array(CHANNEL_COUNT * LAYER_WORDS);
  const layersF32 = new Float32Array(layersU32.buffer);
  const layersBuffer = device.createBuffer({
    size: layersU32.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const module = device.createShaderModule({ code: COMPOSITE_WGSL });
  const pipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module },
    fragment: { module, targets: [{ format }] },
  });
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      ...channelTextures.map((texture, binding) => ({ binding, resource: texture.createView() })),
      { binding: CHANNEL_COUNT, resource: { buffer: layersBuffer } },
    ],
  });

  // Reused on every frame, replacing the view of the current canvas texture.
  let colorAttachment: GPURenderPassColorAttachment | undefined = undefined;
  const colorAttachments: GPURenderPassColorAttachment[] = [];
  const passDescriptor: GPURenderPassDescriptor = { colorAttachments };

  return {
    channelTextures,
    encode: (encoder, channels, order) => {
      let offset = 0;
      for (const index of order) {
        const channel = channels[index];
        if (channel === undefined) {
          throw new RangeError(`Channel index out of range: ${index}`);
        }
        layersU32[offset] = index;
        layersF32[offset + 1] = channel.opacity;
        layersU32[offset + 2] = BLEND_MODE_IDS[channel.blendMode];
        offset += LAYER_WORDS;
      }
      device.queue.writeBuffer(layersBuffer, 0, layersU32);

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
