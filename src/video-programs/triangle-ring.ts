import { FULLSCREEN_VERTEX_WGSL } from "../gpu.ts";
import type { VideoProgram } from "../video-program.ts";

const TRIANGLE_RING_WGSL = /* wgsl */ `
${FULLSCREEN_VERTEX_WGSL}

const PI = 3.14159265;
const TAU = 6.28318531;

const CENTER = vec2f(960.0, 540.0);
const RING_RADIUS = 340.0;
const SHAPE_RADIUS = 90.0;
const STROKE_WIDTH = 6.0;
const LINE_COLOR = vec3f(0.96, 0.94, 0.9);
const FILL_COLOR = vec3f(1.0, 0.24, 0.43);
// The circle has the same area as the triangle.
const CIRCLE_RADIUS_RATIO = sqrt(3.0 * sqrt(3.0) / (4.0 * PI));

struct Params {
  t: f32,
  roundness: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

// Signed distance from an equilateral triangle with circumradius r, pointing up and centered at the
// origin. It is exact only inside the triangle and near its edges, so offset outlines have sharp
// corners.
fn sdTriangle(p: vec2f, r: f32) -> f32 {
  let d = max(p.y, max(dot(p, vec2f(0.8660254, -0.5)), dot(p, vec2f(-0.8660254, -0.5))));
  return d - r * 0.5;
}

fn sdShape(p: vec2f, r: f32) -> f32 {
  return mix(sdTriangle(p, r), length(p) - CIRCLE_RADIUS_RATIO * r, params.roundness);
}

fn coverage(d: f32) -> f32 {
  return clamp(0.5 - d, 0.0, 1.0);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let t = params.t;
  // t can round up to 8 when converted to f32.
  let current = u32(t) % 8u;
  let pulse = pow(1.0 - fract(t), 3.0);
  let spin = TAU * t / 8.0;
  let rotation = mat2x2f(cos(spin), sin(spin), -sin(spin), cos(spin));
  var color = vec4f(0.0);
  for (var i = 0u; i < 8u; i++) {
    let angle = TAU * (t + f32(i)) / 8.0 - PI / 2.0;
    let p = rotation * (position.xy - (CENTER + RING_RADIUS * vec2f(cos(angle), sin(angle))));
    var shape: vec4f;
    if (i == current) {
      let d = sdShape(p, SHAPE_RADIUS * (1.0 + 0.5 * pulse));
      shape = vec4f(FILL_COLOR, 1.0) * coverage(d);
    } else {
      let d = sdShape(p, SHAPE_RADIUS);
      shape = vec4f(LINE_COLOR, 1.0) * coverage(abs(d) - STROKE_WIDTH / 2.0);
    }
    color = shape + color * (1.0 - shape.a);
  }
  return color;
}
`;

/**
 * Eight triangles on a ring that turns once in the loop. Each triangle spins once in the loop in
 * the opposite direction. The triangle of the current beat is filled and pulses on the beat.
 */
export const triangleRing: VideoProgram = {
  id: "triangle-ring",
  name: "triangleRing",
  loopBeats: 8,
  create: async ({ device, target }) => {
    const module = device.createShaderModule({ code: TRIANGLE_RING_WGSL });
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
