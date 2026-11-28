import { FULLSCREEN_VERTEX_WGSL } from "../gpu.ts";
import type { VideoProgram } from "../video-program.ts";

const BEATING_HEART_WGSL = /* wgsl */ `
${FULLSCREEN_VERTEX_WGSL}

const CENTER = vec2f(960.0, 540.0);
// The heart is about 1.1 times as tall as SIZE.
const SIZE = 240.0;
const COLOR = vec3f(1.0, 0.2, 0.35);
// On each beat, the heart swells twice. The second swell starts SECOND_BEATS after the first.
const FIRST_SWELL = 0.15;
const SECOND_SWELL = 0.1;
const SECOND_BEATS = 0.25;
// Each swell grows for ATTACK_BEATS and shrinks for DECAY_BEATS. The swells must end within the beat.
const ATTACK_BEATS = 0.06;
const DECAY_BEATS = 0.4;
// The echo starts at the size of the heart at the peak of the first swell so that the heart does not
// hide it. With echoStrength = 1, it grows by ECHO_GROWTH times SIZE by the end of the beat.
const ECHO_GROWTH = 0.8;
const ECHO_STROKE_WIDTH = 10.0;

struct Params {
  t: f32,
  echoStrength: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

// Signed distance from a heart whose bottom tip is at the origin, pointing down in a y-up space. Its
// width is about 1.2 and its height is about 1.1.
// https://iquilezles.org/articles/distfunctions2d/
fn sdHeart(q: vec2f) -> f32 {
  let p = vec2f(abs(q.x), q.y);
  if (p.x + p.y > 1.0) {
    return length(p - vec2f(0.25, 0.75)) - sqrt(2.0) / 4.0;
  }
  let a = p - vec2f(0.0, 1.0);
  let b = p - 0.5 * max(p.x + p.y, 0.0);
  return sqrt(min(dot(a, a), dot(b, b))) * sign(p.x - p.y);
}

// Signed distance from the heart of the given size, centered on the screen.
fn sdScreenHeart(position: vec2f, size: f32) -> f32 {
  let p = vec2f(position.x - CENTER.x, CENTER.y - position.y);
  return sdHeart(p / size + vec2f(0.0, 0.55)) * size;
}

fn coverage(d: f32) -> f32 {
  return clamp(0.5 - d, 0.0, 1.0);
}

fn swell(u: f32) -> f32 {
  if (u < 0.0) {
    return 0.0;
  }
  if (u < ATTACK_BEATS) {
    let v = u / ATTACK_BEATS;
    return v * (2.0 - v);
  }
  let v = clamp(1.0 - (u - ATTACK_BEATS) / DECAY_BEATS, 0.0, 1.0);
  return v * v * (3.0 - 2.0 * v);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let u = fract(params.t);

  let echoGrowth = ECHO_GROWTH * params.echoStrength * (1.0 - pow(1.0 - u, 3.0));
  let echoSize = SIZE * (1.0 + FIRST_SWELL + echoGrowth);
  let echoAlpha = params.echoStrength * (1.0 - u);
  let echoDistance = abs(sdScreenHeart(position.xy, echoSize)) - ECHO_STROKE_WIDTH / 2.0;
  let echo = vec4f(COLOR, 1.0) * echoAlpha * coverage(echoDistance);

  let heartSize = SIZE * (1.0 + FIRST_SWELL * swell(u) + SECOND_SWELL * swell(u - SECOND_BEATS));
  let heart = vec4f(COLOR, 1.0) * coverage(sdScreenHeart(position.xy, heartSize));

  return heart + echo * (1.0 - heart.a);
}
`;

/**
 * A heart at the center of the screen that swells twice on each beat. With a positive macro, the
 * outline of the heart spreads out and fades on each beat, more strongly as the macro gets larger.
 */
export const beatingHeart: VideoProgram = {
  id: "beating-heart",
  name: "beatingHeart",
  loopBeats: 8,
  create: async ({ device, target }) => {
    const module = device.createShaderModule({ code: BEATING_HEART_WGSL });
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
