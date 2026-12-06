import type { VideoProgram } from "../video-program.ts";

const LOOP_BEATS = 32;
const SCREEN: Vec2 = [1920, 1080];
const DOT = 3;
// A window is dragged by up to MAX_DRAG px in a beat, and leaves a copy of itself every TRAIL_STEP
// px along the way.
const MAX_DRAG = 1200;
const TRAIL_STEP = 24;
const MAX_COPIES = MAX_DRAG / TRAIL_STEP;

type Vec2 = readonly [number, number];

// On each beat, a window from MIN_SIZE to MAX_SIZE dots is dragged along an arc to its end, which
// is anywhere the window is within the screen. The arc turns by MIN_CURVATURE to MAX_CURVATURE rad
// per px to either side. Of the arcs tried to the end, the one is taken along which the window
// stays within the screen the farthest back from the end, though it may be dragged from farther
// than that.
const MIN_SIZE: Vec2 = [160, 107];
const MAX_SIZE: Vec2 = [300, 200];
const MIN_CURVATURE = 1 / 2400;
const MAX_CURVATURE = 1 / 1200;
const ARC_TRIES = 32;
// The arcs are checked every CHECK_STEP px.
const CHECK_STEP = 8;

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

type Arc = {
  readonly end: Vec2;
  readonly heading: number;
  readonly curvature: number;
};

/**
 * The point at the distance s px from the end along the arc, which is negative before the end. The
 * shader has the same function.
 */
function pointOnArc({ end, heading, curvature }: Arc, s: number): Vec2 {
  const angle = heading + curvature * s;
  return [
    end[0] + (Math.sin(angle) - Math.sin(heading)) / curvature,
    end[1] - (Math.cos(angle) - Math.cos(heading)) / curvature,
  ];
}

/**
 * How far back from the end along the arc the center of a window of the half size halfSize px can
 * be while the window is within the screen, up to MAX_DRAG px.
 */
function reachWithin(arc: Arc, halfSize: Vec2): number {
  const within = ([x, y]: Vec2): boolean =>
    x >= halfSize[0]
    && x <= SCREEN[0] - halfSize[0]
    && y >= halfSize[1]
    && y <= SCREEN[1] - halfSize[1];
  for (let s = CHECK_STEP; s <= MAX_DRAG; s += CHECK_STEP) {
    if (!within(pointOnArc(arc, -s))) {
      return s - CHECK_STEP;
    }
  }
  return MAX_DRAG;
}

type Window = Arc & {
  readonly size: Vec2;
};

function makeWindow(beat: number): Window {
  const size: Vec2 = [
    Math.round(lerp(MIN_SIZE[0], MAX_SIZE[0], random(beat, 0))),
    Math.round(lerp(MIN_SIZE[1], MAX_SIZE[1], random(beat, 1))),
  ];
  const halfSize: Vec2 = [(size[0] * DOT) / 2, (size[1] * DOT) / 2];
  const end: Vec2 = [
    lerp(halfSize[0], SCREEN[0] - halfSize[0], random(beat, 2)),
    lerp(halfSize[1], SCREEN[1] - halfSize[1], random(beat, 3)),
  ];
  const tries = Array.from({ length: ARC_TRIES }, (_, i) => {
    const seed = 10 + i * 3;
    const side = random(beat, seed + 1) < 0.5 ? -1 : 1;
    const arc: Arc = {
      end,
      heading: 2 * Math.PI * random(beat, seed),
      curvature: side * lerp(MIN_CURVATURE, MAX_CURVATURE, random(beat, seed + 2)),
    };
    return { arc, reach: reachWithin(arc, halfSize) };
  });
  const { arc } = tries.reduce((best, next) => (next.reach > best.reach ? next : best));
  return { ...arc, size };
}

/**
 * The window of each beat, as the end of the arc it is dragged along in px, its size in dots, and
 * the heading at the end in rad and the curvature in rad per px of the arc.
 */
const WINDOW_DATA = new Float32Array(
  Array.from({ length: LOOP_BEATS }, (_, beat) => {
    const { end, size, heading, curvature } = makeWindow(beat);
    return [...end, ...size, heading, curvature];
  }).flat(),
);

const WINDOW_TRAILS_WGSL = /* wgsl */ `
const SIZE = vec2f(${SCREEN[0]}.0, ${SCREEN[1]}.0);
// Each dot is DOT px square, and the windows are put on the grid of the dots.
const DOT = ${DOT}.0;
const MAX_DRAG = ${MAX_DRAG}.0;
const TRAIL_STEP = ${TRAIL_STEP}.0;
const MAX_COPIES = ${MAX_COPIES}u;
// The windows are cleared every CLEAR_BEATS beats.
const CLEAR_BEATS = 8u;
// The sizes in dots of the parts of a window.
const TITLE_HEIGHT = 18;
const BUTTON_SIZE = vec2i(16, 14);

const BLACK = 0.0;
const DARK = 0.5;
const GRAY = 0.75;
const LIGHT = 0.875;
const WHITE = 1.0;
const ACTIVE_TITLE = vec3f(0.0, 0.0, 0.5);
const INACTIVE_TITLE = vec3f(DARK);

struct Params {
  t: f32,
  drag: f32,
}

struct Window {
  end: vec2f,
  size: vec2f,
  heading: f32,
  curvature: f32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> windows: array<Window>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  // Where in the window the vertex is, in dots from the top left corner of the window.
  @location(0) local: vec2f,
  @location(1) @interpolate(flat) size: vec2i,
  @location(2) @interpolate(flat) focused: u32,
}

fn pointOnArc(w: Window, s: f32) -> vec2f {
  let angle = w.heading + w.curvature * s;
  return w.end + vec2f(sin(angle) - sin(w.heading), cos(w.heading) - cos(angle)) / w.curvature;
}

// Each group of MAX_COPIES + 1 instances is for the window of the beat c: its copies left every
// TRAIL_STEP px along the way it has been dragged, which are shown only until the next window
// opens, and then the window itself where it is, each drawn as 2 triangles. What is not shown is
// put at the same place.
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VertexOutput {
  let t = params.t;
  let c = i / (MAX_COPIES + 1u);
  let k = i % (MAX_COPIES + 1u);
  let beat = u32(floor(t));
  var output: VertexOutput;
  output.position = vec4f(0.0, 0.0, 0.0, 1.0);
  if (c < beat - beat % CLEAR_BEATS || c > beat) {
    return output;
  }
  let w = windows[c];
  // The window is dragged from the distance -length to the end along the arc.
  let length = params.drag * MAX_DRAG;
  let dragged = length * min(t - f32(c), 1.0);
  var s = dragged - length;
  if (k < MAX_COPIES) {
    s = f32(k) * TRAIL_STEP - length;
    if (c < beat || f32(k) * TRAIL_STEP >= dragged) {
      return output;
    }
  }

  let size = w.size * DOT;
  let topLeft = round((pointOnArc(w, s) - size / 2.0) / DOT) * DOT;
  var xs = array(0.0, 1.0, 0.0, 0.0, 1.0, 1.0);
  var ys = array(0.0, 0.0, 1.0, 1.0, 0.0, 1.0);
  let corner = vec2f(xs[v], ys[v]);
  let p = topLeft + corner * size;
  output.position = vec4f(p.x / SIZE.x * 2.0 - 1.0, 1.0 - p.y / SIZE.y * 2.0, 0.0, 1.0);
  output.local = corner * w.size;
  output.size = vec2i(w.size);
  output.focused = select(0u, 1u, c == beat);
  return output;
}

// The color of the dot p in a box from lo to hi, not including hi, with an edge of 2 dots. The
// outer and the inner dots of the edge are in the grays topLeft.x and topLeft.y along the top and
// the left sides, and bottomRight.x and bottomRight.y along the bottom and the right sides. The
// rest is in face.
fn box(p: vec2i, lo: vec2i, hi: vec2i, topLeft: vec2f, bottomRight: vec2f, face: vec3f) -> vec3f {
  let a = p - lo;
  let b = hi - 1 - p;
  let ring = min(min(a.x, a.y), min(b.x, b.y));
  if (ring >= 2) {
    return face;
  }
  let edge = select(topLeft, bottomRight, min(b.x, b.y) == ring);
  return vec3f(edge[ring]);
}

fn inside(p: vec2i, lo: vec2i, hi: vec2i) -> bool {
  return all(p >= lo) && all(p < hi);
}

// Whether the dot g of a title bar button, from its top left corner, is on the symbol of the
// button: 0 for minimize, 1 for maximize, and 2 for close.
fn symbol(g: vec2i, button: i32) -> bool {
  if (button == 0) {
    return inside(g, vec2i(4, 9), vec2i(10, 11));
  }
  if (button == 1) {
    let q = g - vec2i(3, 2);
    return inside(q, vec2i(0), vec2i(9)) && (q.x == 0 || q.x == 8 || q.y <= 1 || q.y == 8);
  }
  let q = g - vec2i(4, 3);
  let d = q.x - q.y;
  let s = q.x + q.y;
  return inside(q, vec2i(0), vec2i(8, 7)) && (d == 0 || d == 1 || s == 6 || s == 7);
}

fn windowColor(p: vec2i, size: vec2i, focused: bool) -> vec3f {
  let titleLo = vec2i(3, 3);
  let titleHi = vec2i(size.x - 3, 3 + TITLE_HEIGHT);
  if (inside(p, titleLo, titleHi)) {
    // The buttons are, from the right, close, maximize, and minimize, with a gap before close.
    let top = titleLo.y + 2;
    let right = titleHi.x - 2;
    var lefts = array(
      right - BUTTON_SIZE.x * 3 - 2,
      right - BUTTON_SIZE.x * 2 - 2,
      right - BUTTON_SIZE.x,
    );
    for (var button = 0; button < 3; button++) {
      let lo = vec2i(lefts[button], top);
      if (inside(p, lo, lo + BUTTON_SIZE)) {
        if (symbol(p - lo, button)) {
          return vec3f(BLACK);
        }
        return box(p, lo, lo + BUTTON_SIZE, vec2f(WHITE, LIGHT), vec2f(BLACK, DARK), vec3f(GRAY));
      }
    }
    return select(INACTIVE_TITLE, ACTIVE_TITLE, focused);
  }
  let clientLo = vec2i(3, titleHi.y + 1);
  let clientHi = size - 3;
  if (inside(p, clientLo, clientHi)) {
    return box(p, clientLo, clientHi, vec2f(DARK, BLACK), vec2f(WHITE, LIGHT), vec3f(WHITE));
  }
  return box(p, vec2i(0), size, vec2f(LIGHT, WHITE), vec2f(BLACK, DARK), vec3f(GRAY));
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  let p = clamp(vec2i(floor(input.local)), vec2i(0), input.size - 1);
  return vec4f(windowColor(p, input.size, input.focused == 1u), 1.0);
}
`;

/**
 * Windows of an old desktop over a transparent background, each with a title bar, its buttons, and
 * a white sunken client area. On each beat, a window opens somewhere on the screen over the earlier
 * ones, and is dragged along a gentle curve over the beat, leaving a trail of copies of itself as
 * on a frozen screen. When the next window opens, the trail is gone, and only the latest window has
 * the title bar of the active color. The windows are cleared every 8 beats. The macro is how far a
 * window is dragged.
 */
export const windowTrails: VideoProgram = {
  id: "window-trails",
  name: "windowTrails",
  loopBeats: LOOP_BEATS,
  create: async ({ device, target }) => {
    const module = device.createShaderModule({ code: WINDOW_TRAILS_WGSL });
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
    const windowBuffer = device.createBuffer({
      size: WINDOW_DATA.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(windowBuffer, 0, WINDOW_DATA);
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: paramsBuffer } },
        { binding: 1, resource: { buffer: windowBuffer } },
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
        pass.draw(6, LOOP_BEATS * (MAX_COPIES + 1));
        pass.end();
      },
      destroy: () => {
        paramsBuffer.destroy();
        windowBuffer.destroy();
      },
    };
  },
};
