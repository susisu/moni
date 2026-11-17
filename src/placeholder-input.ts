import { FULLSCREEN_VERTEX_WGSL } from "./gpu.ts";

/**
 * A temporary input of the channel, until video programs are implemented. It fills the texture
 * with a color whose hue goes around every 8 beats and whose brightness drops off on every beat.
 */
export type PlaceholderInput = {
  readonly encode: (encoder: GPUCommandEncoder, beats: number) => void;
};

const PLACEHOLDER_WGSL = /* wgsl */ `
${FULLSCREEN_VERTEX_WGSL}

@group(0) @binding(0) var<uniform> beats: f32;

fn hueToRgb(hue: f32) -> vec3f {
  let k = fract(hue + vec3f(0.0, 2.0 / 3.0, 1.0 / 3.0));
  return clamp(abs(k * 6.0 - 3.0) - 1.0, vec3f(0.0), vec3f(1.0));
}

@fragment fn fs() -> @location(0) vec4f {
  let brightness = mix(0.25, 1.0, 1.0 - fract(beats));
  return vec4f(hueToRgb(beats / 8.0) * brightness, 1.0);
}
`;

export function createPlaceholderInput(device: GPUDevice, target: GPUTexture): PlaceholderInput {
  const module = device.createShaderModule({ code: PLACEHOLDER_WGSL });
  const pipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module },
    fragment: { module, targets: [{ format: target.format }] },
  });
  const beatsData = new Float32Array(1);
  const beatsBuffer = device.createBuffer({
    size: beatsData.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: beatsBuffer } }],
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
    encode: (encoder, beats) => {
      // Wraps the beats so that the fractional part keeps its precision in f32.
      beatsData[0] = beats % 8;
      device.queue.writeBuffer(beatsBuffer, 0, beatsData);
      const pass = encoder.beginRenderPass(passDescriptor);
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.draw(3);
      pass.end();
    },
  };
}
