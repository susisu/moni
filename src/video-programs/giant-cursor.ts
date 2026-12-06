import type { VideoProgram } from "../video-program.ts";

const LOOP_BEATS = 32;
// The cursor leaves up to MAX_TRAIL copies of itself where it was before.
const MAX_TRAIL = 8;
// Each dot of the arrow is DOT px square.
const DOT = 40;

type Vec2 = readonly [number, number];

// The arrow of the cursor, row by row from the top, with "B" for black and "W" for white dots. The
// top left dot is the tip.
const ARROW = [
  "B",
  "BB",
  "BWB",
  "BWWB",
  "BWWWB",
  "BWWWWB",
  "BWWWWWB",
  "BWWWWWWB",
  "BWWWWWWWB",
  "BWWWWWWWWB",
  "BWWWWWBBBBB",
  "BWWBWWB",
  "BWB BWWB",
  "BB  BWWB",
  "B    BWWB",
  "     BWWB",
  "      BWWB",
  "      BWWB",
  "       BB",
];
const ARROW_SIZE: Vec2 = [Math.max(...ARROW.map((row) => row.length)), ARROW.length];

/** The dots of the given character in each row of the arrow, as bits from the left. */
function arrowMask(dot: string): string {
  const rows = ARROW.map((row) =>
    row.split("").reduce((mask, c, x) => (c === dot ? mask | (1 << x) : mask), 0),
  );
  return `array<u32, ${rows.length}>(${rows.map((mask) => `${mask}u`).join(", ")})`;
}

// The tip of the cursor goes to the next of the points in a loop on each beat, which are from
// TIP_MIN to TIP_MAX px, so that most of the arrow is on the screen, and MIN_STEP to MAX_STEP px
// away from the one before.
const TIP_MIN: Vec2 = [-80, -120];
const TIP_MAX: Vec2 = [1580, 550];
const MIN_STEP = 300;
const MAX_STEP = 600;
const POINT_TRIES = 1000;

function hash(n: number): number {
  const x = (Math.imul(n, 747796405) + 2891336453) >>> 0;
  const y = Math.imul(((x >>> ((x >>> 28) + 4)) ^ x) >>> 0, 277803737) >>> 0;
  return ((y >>> 22) ^ y) >>> 0;
}

/** A pseudo-random value in [0, 1) for a pair of numbers. */
function random(n: number, seed: number): number {
  return hash((n + hash(seed)) >>> 0) / 4294967296;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function isStep(a: Vec2, b: Vec2): boolean {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return d >= MIN_STEP && d <= MAX_STEP;
}

/**
 * Picks the point of the beat, the first of up to POINT_TRIES random points that is a step away
 * from the point before and, for the last beat, from the first point.
 */
function pickPoint(beat: number, before: Vec2 | undefined, first: Vec2 | undefined): Vec2 {
  for (let i = 0; i < POINT_TRIES; i++) {
    const point: Vec2 = [
      lerp(TIP_MIN[0], TIP_MAX[0], random(beat, i * 2)),
      lerp(TIP_MIN[1], TIP_MAX[1], random(beat, i * 2 + 1)),
    ];
    if (
      (before === undefined || isStep(before, point))
      && (first === undefined || isStep(point, first))
    ) {
      return point;
    }
  }
  throw new Error(`No point found for beat ${beat}`);
}

const POINTS: readonly Vec2[] = Array.from({ length: LOOP_BEATS }).reduce<readonly Vec2[]>(
  (points, _, beat) => [
    ...points,
    pickPoint(beat, points.at(-1), beat === LOOP_BEATS - 1 ? points[0] : undefined),
  ],
  [],
);

/** The points that the tip of the cursor goes through, each as 2 floats. */
const POINT_DATA = new Float32Array(POINTS.flat());

const GIANT_CURSOR_WGSL = /* wgsl */ `
const SIZE = vec2f(1920.0, 1080.0);
const LOOP_BEATS = ${LOOP_BEATS}.0;
const MAX_TRAIL = ${MAX_TRAIL}u;
const DOT = ${DOT}.0;
const ARROW_SIZE = vec2f(${ARROW_SIZE[0]}.0, ${ARROW_SIZE[1]}.0);
const ARROW_BLACK = ${arrowMask("B")};
const ARROW_WHITE = ${arrowMask("W")};
// The copies of the cursor are where it was TRAIL_BEATS, 2 * TRAIL_BEATS, ... before.
const TRAIL_BEATS = 0.2;

struct Params {
  t: f32,
  trail: f32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> points: array<vec2f>;

// Where the tip of the cursor is at t, going straight to the next point in each beat.
fn tip(t: f32) -> vec2f {
  let u = t - floor(t / LOOP_BEATS) * LOOP_BEATS;
  let beat = u32(floor(u));
  let next = (beat + 1u) % u32(LOOP_BEATS);
  return mix(points[beat], points[next], fract(u));
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  // Where in the arrow the vertex is, in dots from the top left corner.
  @location(0) local: vec2f,
}

// Each instance is the cursor or one of its copies, drawn as 2 triangles, from the oldest copy to
// the cursor itself. The copies beyond the number that the macro sets are put at the same place.
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VertexOutput {
  let age = MAX_TRAIL - i;
  var output: VertexOutput;
  output.position = vec4f(0.0, 0.0, 0.0, 1.0);
  if (age > u32(round(params.trail * f32(MAX_TRAIL)))) {
    return output;
  }
  let p0 = round(tip(params.t - f32(age) * TRAIL_BEATS));
  var xs = array(0.0, 1.0, 0.0, 0.0, 1.0, 1.0);
  var ys = array(0.0, 0.0, 1.0, 1.0, 0.0, 1.0);
  let corner = vec2f(xs[v], ys[v]);
  let p = p0 + corner * ARROW_SIZE * DOT;
  output.position = vec4f(p.x / SIZE.x * 2.0 - 1.0, 1.0 - p.y / SIZE.y * 2.0, 0.0, 1.0);
  output.local = corner * ARROW_SIZE;
  return output;
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  let p = clamp(vec2u(floor(input.local)), vec2u(0u), vec2u(ARROW_SIZE) - 1u);
  var black = ARROW_BLACK;
  var white = ARROW_WHITE;
  let bit = 1u << p.x;
  if ((black[p.y] & bit) != 0u) {
    return vec4f(0.0, 0.0, 0.0, 1.0);
  }
  if ((white[p.y] & bit) == 0u) {
    discard;
  }
  return vec4f(1.0);
}
`;

/**
 * A giant arrow cursor of an old desktop over a transparent background, drawn in large square dots.
 * It goes straight from point to point over the screen, turning on each beat, and leaves a trail of
 * copies of itself where it was a moment before. The macro is how many copies there are, with none
 * at 0.
 */
export const giantCursor: VideoProgram = {
  id: "giant-cursor",
  name: "giantCursor",
  loopBeats: LOOP_BEATS,
  create: async ({ device, target }) => {
    const module = device.createShaderModule({ code: GIANT_CURSOR_WGSL });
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
    const pointBuffer = device.createBuffer({
      size: POINT_DATA.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(pointBuffer, 0, POINT_DATA);
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: paramsBuffer } },
        { binding: 1, resource: { buffer: pointBuffer } },
      ],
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
        pass.draw(6, MAX_TRAIL + 1);
        pass.end();
      },
      destroy: () => {
        paramsBuffer.destroy();
        pointBuffer.destroy();
      },
    };
  },
};
