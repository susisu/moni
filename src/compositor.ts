import { type BlendMode, CHANNEL_COUNT, type Channel } from "./core/channel.ts";
import { OUTPUT_POST_EFFECT_SLOT_COUNT, type Output, outputTime } from "./core/output.ts";
import type { UiChannel } from "./core/ui.ts";
import { FULLSCREEN_VERTEX_WGSL } from "./gpu.ts";
import { createPostEffectChain } from "./post-effect-chain.ts";

/** Format of the channel textures. */
export const CHANNEL_FORMAT: GPUTextureFormat = "rgba8unorm";

export type Compositor = {
  /**
   * The textures that the channels draw to, one for each channel, of the same size as the screen.
   * Their alpha is premultiplied.
   */
  readonly channelTextures: readonly GPUTexture[];
  /**
   * The texture that the UI channel draws to, of the same size as the screen. Its alpha is
   * premultiplied.
   */
  readonly uiTexture: GPUTexture;
  /**
   * Sets the rectangles in pixels where the previews of the channels are drawn, one for each
   * channel. No previews are drawn until this is called.
   */
  readonly setPreviewRects: (rects: readonly DOMRectReadOnly[]) => void;
  /**
   * Encodes commands that composite the channels over black, apply the post effects of `output` at
   * `beats` on the clock, draw the previews of the channels and composite the UI channel on top,
   * and draw the result on the screen. `order` is the indices of the channels from the bottom
   * layer to the top.
   *
   * The previews show the channels over black, faded with the opacity of the UI channel but not
   * blended with its blend mode.
   */
  readonly encode: (
    encoder: GPUCommandEncoder,
    channels: readonly Channel[],
    order: readonly number[],
    output: Output,
    ui: UiChannel,
    beats: number,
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

/** Binding of the first channel texture in the shader that draws the previews. */
const PREVIEW_CHANNEL_BINDING = 4;

// Blends an opaque backdrop color b with a straight (not premultiplied) source color s.
const BLEND_WGSL = /* wgsl */ `
fn blend(mode: u32, b: vec3f, s: vec3f) -> vec3f {
  switch mode {
    case ${BLEND_MODE_IDS.add}u: { return min(b + s, vec3f(1.0)); }
    case ${BLEND_MODE_IDS.multiply}u: { return b * s; }
    case ${BLEND_MODE_IDS.screen}u: { return b + s - b * s; }
    case ${BLEND_MODE_IDS.difference}u: { return abs(b - s); }
    case ${BLEND_MODE_IDS.normal}u, default: { return s; }
  }
}
`;

const COMPOSITE_WGSL = /* wgsl */ `
${FULLSCREEN_VERTEX_WGSL}
${BLEND_WGSL}

struct Layer {
  @align(16) channel: u32,
  opacity: f32,
  blend_mode: u32,
}

${CHANNEL_INDICES.map((i) => `@group(0) @binding(${i}) var channel${i}: texture_2d<f32>;`).join("\n")}
@group(0) @binding(${CHANNEL_COUNT}) var<uniform> layers: array<Layer, ${CHANNEL_COUNT}>;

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

const PRESENT_WGSL = /* wgsl */ `
${FULLSCREEN_VERTEX_WGSL}
${BLEND_WGSL}

struct Ui {
  opacity: f32,
  blend_mode: u32,
}

@group(0) @binding(0) var output_texture: texture_2d<f32>;
@group(0) @binding(1) var ui_texture: texture_2d<f32>;
@group(0) @binding(2) var<uniform> ui: Ui;
// x, y, width, and height of each preview.
@group(0) @binding(3) var<uniform> preview_rects: array<vec4f, ${CHANNEL_COUNT}>;
${CHANNEL_INDICES.map((i) => `@group(0) @binding(${PREVIEW_CHANNEL_BINDING + i}) var channel${i}: texture_2d<f32>;`).join("\n")}

fn inside(rect: vec4f, position: vec2f) -> bool {
  return all(position >= rect.xy) && all(position < rect.xy + rect.zw);
}

// Returns the average of the texels of \`source\` covered by the pixel at \`p\` of the preview of it
// drawn in \`rect\`.
fn preview(source: texture_2d<f32>, rect: vec4f, p: vec2f) -> vec4f {
  let size = vec2f(textureDimensions(source));
  let scale = size / rect.zw;
  let start = clamp(round((p - rect.xy) * scale), vec2f(0.0), size - 1.0);
  let end = clamp(round((p + 1.0 - rect.xy) * scale), start + 1.0, size);
  var sum = vec4f(0.0);
  for (var y = u32(start.y); y < u32(end.y); y++) {
    for (var x = u32(start.x); x < u32(end.x); x++) {
      sum += textureLoad(source, vec2u(x, y), 0);
    }
  }
  return sum / ((end.x - start.x) * (end.y - start.y));
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = vec2u(position.xy);
  var color = textureLoad(output_texture, p, 0).rgb;
  // The alpha of the channels is premultiplied, so their colors are those over black.
${CHANNEL_INDICES.map(
  (i) => `  if (inside(preview_rects[${i}], position.xy)) {
    let preview_color = preview(channel${i}, preview_rects[${i}], vec2f(p)).rgb;
    color = mix(color, preview_color, ui.opacity);
  }`,
).join("\n")}
  let source = textureLoad(ui_texture, p, 0);
  if (source.a > 0.0) {
    let blended = blend(ui.blend_mode, color, source.rgb / source.a);
    color = mix(color, blended, source.a * ui.opacity);
  }
  return vec4f(color, 1.0);
}
`;

/** Size of `Layer` in the shader, in 32-bit words. */
const LAYER_WORDS = 4;

/** Size of `Ui` in the shader, in 32-bit words. */
const UI_WORDS = 2;

/** Size of each rectangle in `preview_rects` in the shader, in 32-bit words. */
const PREVIEW_RECT_WORDS = 4;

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

  const uiTexture = device.createTexture({
    size: [screen.width, screen.height],
    format: CHANNEL_FORMAT,
    usage:
      GPUTextureUsage.RENDER_ATTACHMENT
      | GPUTextureUsage.TEXTURE_BINDING
      | GPUTextureUsage.COPY_DST,
  });

  const outputTexture = device.createTexture({
    size: [screen.width, screen.height],
    format: CHANNEL_FORMAT,
    usage:
      GPUTextureUsage.RENDER_ATTACHMENT
      | GPUTextureUsage.TEXTURE_BINDING
      | GPUTextureUsage.COPY_DST,
  });
  const postEffects = createPostEffectChain(device, outputTexture, OUTPUT_POST_EFFECT_SLOT_COUNT);

  const layersU32 = new Uint32Array(CHANNEL_COUNT * LAYER_WORDS);
  const layersF32 = new Float32Array(layersU32.buffer);
  const layersBuffer = device.createBuffer({
    size: layersU32.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const compositeModule = device.createShaderModule({ code: COMPOSITE_WGSL });
  const compositePipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module: compositeModule },
    fragment: { module: compositeModule, targets: [{ format: CHANNEL_FORMAT }] },
  });
  const compositeBindGroup = device.createBindGroup({
    layout: compositePipeline.getBindGroupLayout(0),
    entries: [
      ...channelTextures.map((texture, binding) => ({ binding, resource: texture.createView() })),
      { binding: CHANNEL_COUNT, resource: { buffer: layersBuffer } },
    ],
  });

  const compositePassDescriptor: GPURenderPassDescriptor = {
    colorAttachments: [
      {
        view: outputTexture.createView(),
        clearValue: [0, 0, 0, 1],
        loadOp: "clear",
        storeOp: "store",
      },
    ],
  };

  const uiU32 = new Uint32Array(UI_WORDS);
  const uiF32 = new Float32Array(uiU32.buffer);
  const uiBuffer = device.createBuffer({
    size: uiU32.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const previewRectsF32 = new Float32Array(CHANNEL_COUNT * PREVIEW_RECT_WORDS);
  // Zero-sized rectangles until set, in which no previews are drawn.
  const previewRectsBuffer = device.createBuffer({
    size: previewRectsF32.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  // Draws the output texture with the UI on the canvas, whose format may differ from that of the
  // output.
  const presentModule = device.createShaderModule({ code: PRESENT_WGSL });
  const presentPipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module: presentModule },
    fragment: { module: presentModule, targets: [{ format }] },
  });
  const presentBindGroup = device.createBindGroup({
    layout: presentPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: outputTexture.createView() },
      { binding: 1, resource: uiTexture.createView() },
      { binding: 2, resource: { buffer: uiBuffer } },
      { binding: 3, resource: { buffer: previewRectsBuffer } },
      ...channelTextures.map((texture, i) => ({
        binding: PREVIEW_CHANNEL_BINDING + i,
        resource: texture.createView(),
      })),
    ],
  });
  // Reused on every frame, replacing the view of the current canvas texture.
  let presentAttachment: GPURenderPassColorAttachment | undefined = undefined;
  const presentAttachments: GPURenderPassColorAttachment[] = [];
  const presentPassDescriptor: GPURenderPassDescriptor = { colorAttachments: presentAttachments };

  return {
    channelTextures,
    uiTexture,
    setPreviewRects: (rects) => {
      if (rects.length !== CHANNEL_COUNT) {
        throw new RangeError(`Expected ${CHANNEL_COUNT} preview rectangles, got ${rects.length}`);
      }
      for (const [i, rect] of rects.entries()) {
        previewRectsF32.set([rect.x, rect.y, rect.width, rect.height], i * PREVIEW_RECT_WORDS);
      }
      device.queue.writeBuffer(previewRectsBuffer, 0, previewRectsF32);
    },
    encode: (encoder, channels, order, output, ui, beats) => {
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

      const compositePass = encoder.beginRenderPass(compositePassDescriptor);
      compositePass.setPipeline(compositePipeline);
      compositePass.setBindGroup(0, compositeBindGroup);
      compositePass.draw(3);
      compositePass.end();

      postEffects.encode(encoder, outputTime(beats), output.postEffectSlots);

      uiF32[0] = ui.opacity;
      uiU32[1] = BLEND_MODE_IDS[ui.blendMode];
      device.queue.writeBuffer(uiBuffer, 0, uiU32);

      const view = context.getCurrentTexture().createView();
      if (presentAttachment === undefined) {
        presentAttachment = { view, loadOp: "clear", storeOp: "store" };
        presentAttachments.push(presentAttachment);
      } else {
        presentAttachment.view = view;
      }
      const presentPass = encoder.beginRenderPass(presentPassDescriptor);
      presentPass.setPipeline(presentPipeline);
      presentPass.setBindGroup(0, presentBindGroup);
      presentPass.draw(3);
      presentPass.end();
    },
  };
}
