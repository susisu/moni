import type { VideoProgram } from "../video-program.ts";

const SEGMENTS = 16384;
const SHAPES = 4;
const SHAPE_BEATS = 8;

const HARMONOGRAPH_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const SEGMENTS = ${SEGMENTS}u;
const SHAPE_BEATS = ${SHAPE_BEATS}.0;
const CENTER = vec2f(960.0, 540.0);
const AMPLITUDE = vec2f(900.0, 500.0);
const COLOR = vec3f(1.0, 1.0, 1.0);
const STROKE_WIDTH = 2.0;
// The curve is a sum of damped oscillations, two on each axis, over the parameter s in [0, S_MAX].
// The first ones go around TURNS times, and their amplitude decays to FIRST_DECAY of the initial
// one by the end. The second ones decay to SECOND_DECAY.
const TURNS = 24.0;
const S_MAX = TAU * TURNS;
const FIRST_DECAY = 0.2;
const SECOND_DECAY = 0.1;
// The frequencies of the second oscillations are integers from LOWEST_RATIO to HIGHEST_RATIO times
// those of the first. Each frequency is off by up to DETUNE, which makes the curve drift as it
// turns.
const LOWEST_RATIO = 2.0;
const HIGHEST_RATIO = 4.0;
const DETUNE = 0.01;
const OPACITY = 0.35;
const GLOW_RATE = 2.0;
const ATTACK_BEATS = 0.02;
const DECAY_BEATS = 0.5;

struct Params {
  t: f32,
  complexity: f32,
  shape: u32,
  // How much of the curve the pen has drawn, in [0, 1].
  progress: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

fn hash(n: u32) -> f32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  x = (x >> 22u) ^ x;
  return f32(x) / 4294967295.0;
}

// The oscillations in the order of the first and second on the x axis, and those on the y axis.
struct Oscillations {
  frequencies: vec4f,
  phases: vec4f,
  dampings: vec4f,
}

fn ratio(seed: u32) -> f32 {
  let range = HIGHEST_RATIO - LOWEST_RATIO;
  return LOWEST_RATIO + min(floor(hash(seed) * (range + 1.0)), range);
}

fn oscillations(shape: u32) -> Oscillations {
  let seed = shape * 16u;
  let r = vec4f(hash(seed), hash(seed + 1u), hash(seed + 2u), hash(seed + 3u));
  let detunes = (r * 2.0 - 1.0) * DETUNE;
  let firstPhase = TAU * hash(seed + 4u);
  // The first oscillations are a quarter turn apart, so that they draw an ellipse.
  return Oscillations(
    vec4f(1.0, ratio(seed + 5u), 1.0, ratio(seed + 6u)) + detunes,
    vec4f(firstPhase, TAU * hash(seed + 7u), firstPhase + TAU / 4.0, TAU * hash(seed + 8u)),
    -log(vec4f(FIRST_DECAY, SECOND_DECAY, FIRST_DECAY, SECOND_DECAY)) / S_MAX,
  );
}

fn curvePoint(s: f32, o: Oscillations) -> vec2f {
  let weights = vec4f(1.0, params.complexity, 1.0, params.complexity);
  let v = weights * exp(-o.dampings * s) * sin(o.frequencies * s + o.phases);
  return CENTER + AMPLITUDE * vec2f(v.x + v.y, v.z + v.w) / (1.0 + params.complexity);
}

fn pulse(age: f32) -> f32 {
  if (age < ATTACK_BEATS) {
    let v = age / ATTACK_BEATS;
    return v * (2.0 - v);
  }
  let v = clamp(1.0 - (age - ATTACK_BEATS) / DECAY_BEATS, 0.0, 1.0);
  return v * v * (3.0 - 2.0 * v);
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) a: vec2f,
  @location(1) @interpolate(flat) b: vec2f,
  @location(2) @interpolate(flat) alpha: f32,
}

// Each instance is a segment of the curve, drawn as a rectangle around it. The fragment shader cuts
// it into a stroke with round ends.
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VertexOutput {
  let o = oscillations(params.shape);
  let pen = params.progress * S_MAX;
  let start = f32(i) / f32(SEGMENTS) * S_MAX;
  // The last segment ends at the pen.
  let end = clamp(pen, start, f32(i + 1u) / f32(SEGMENTS) * S_MAX);
  let a = curvePoint(start, o);
  let b = curvePoint(end, o);

  var corners = array(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
  );
  let corner = corners[v];
  let ab = b - a;
  let direction = select(vec2f(1.0, 0.0), normalize(ab), dot(ab, ab) > 0.0);
  let normal = vec2f(-direction.y, direction.x);
  // One more px than half the stroke width leaves room for antialiasing.
  let reach = STROKE_WIDTH / 2.0 + 1.0;
  let p = select(a, b, corner.x > 0.0) + (direction * corner.x + normal * corner.y) * reach;

  let age = (pen - start) / S_MAX * SHAPE_BEATS;
  let light = max(exp(-GLOW_RATE * age), pulse(fract(params.t)));

  var output: VertexOutput;
  output.position = vec4f(p.x / CENTER.x - 1.0, 1.0 - p.y / CENTER.y, 0.0, 1.0);
  output.a = a;
  output.b = b;
  output.alpha = mix(OPACITY, 1.0, light);
  return output;
}

fn sdSegment(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  let d = sdSegment(input.position.xy, input.a, input.b);
  return vec4f(COLOR, 1.0) * input.alpha * clamp(STROKE_WIDTH / 2.0 + 0.5 - d, 0.0, 1.0);
}
`;

/**
 * A curve like one drawn by a harmonograph, which a pen draws over 8 beats on a black background.
 * The curve is erased every 8 beats and a different one is drawn, cycling through 4 curves. The
 * part near the pen is brighter, and the whole curve lights up on each beat. The macro is how
 * complex the curve is.
 */
export const harmonograph: VideoProgram = {
  id: "harmonograph",
  name: "harmonograph",
  loopBeats: SHAPES * SHAPE_BEATS,
  create: async ({ device, target }) => {
    const module = device.createShaderModule({ code: HARMONOGRAPH_WGSL });
    // Overlapping strokes do not add up, so the joints of the segments and the crossings of the
    // curve are no brighter than the rest.
    const maxBlend: GPUBlendComponent = { operation: "max", srcFactor: "one", dstFactor: "one" };
    const pipeline = await device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module },
      fragment: {
        module,
        targets: [{ format: target.format, blend: { color: maxBlend, alpha: maxBlend } }],
      },
    });
    const paramsBuffer = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const paramsData = new ArrayBuffer(paramsBuffer.size);
    const paramsF32 = new Float32Array(paramsData);
    const paramsU32 = new Uint32Array(paramsData);
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: paramsBuffer } }],
    });
    const passDescriptor: GPURenderPassDescriptor = {
      colorAttachments: [
        {
          view: target.createView(),
          clearValue: [0, 0, 0, 1],
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    };

    return {
      encode: (encoder, t, macro) => {
        const shape = Math.floor(t / SHAPE_BEATS);
        const progress = t / SHAPE_BEATS - shape;
        paramsF32[0] = t;
        paramsF32[1] = macro;
        paramsU32[2] = shape;
        paramsF32[3] = progress;
        device.queue.writeBuffer(paramsBuffer, 0, paramsData);
        const pass = encoder.beginRenderPass(passDescriptor);
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.draw(6, Math.min(Math.ceil(progress * SEGMENTS), SEGMENTS));
        pass.end();
      },
      destroy: () => {
        paramsBuffer.destroy();
      },
    };
  },
};
