import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const LOOP_BEATS = 16;

type Segment = { readonly a: readonly [number, number]; readonly b: readonly [number, number] };
type Arc = {
  readonly center: readonly [number, number];
  readonly radius: number;
  /** The angle in radians where the arc starts, from which it goes counterclockwise by span. */
  readonly from: number;
  readonly span: number;
};
type Stroke = Segment | Arc;

const TAU = 2 * Math.PI;

// The cathodes, each in a box 0.6 wide and 1 high centered at the origin, with y up.
const DIGITS: ReadonlyArray<readonly Stroke[]> = [
  [
    { center: [0, 0.2], radius: 0.3, from: 0, span: Math.PI },
    { center: [0, -0.2], radius: 0.3, from: Math.PI, span: Math.PI },
    { a: [-0.3, -0.2], b: [-0.3, 0.2] },
    { a: [0.3, -0.2], b: [0.3, 0.2] },
  ],
  [
    { a: [0, -0.5], b: [0, 0.5] },
    { a: [0, 0.5], b: [-0.15, 0.36] },
  ],
  [
    { center: [0, 0.2], radius: 0.3, from: -0.65, span: Math.PI + 0.65 },
    { a: [0.3 * Math.cos(-0.65), 0.2 + 0.3 * Math.sin(-0.65)], b: [-0.3, -0.5] },
    { a: [-0.3, -0.5], b: [0.3, -0.5] },
  ],
  [
    { center: [0, 0.28], radius: 0.22, from: -Math.PI / 2, span: Math.PI / 2 + 2.6 },
    { center: [0, -0.22], radius: 0.28, from: -2.6, span: 2.6 + Math.PI / 2 },
  ],
  [
    { a: [0.15, -0.5], b: [0.15, 0.5] },
    { a: [0.15, 0.5], b: [-0.3, -0.15] },
    { a: [-0.3, -0.15], b: [0.3, -0.15] },
  ],
  [
    { a: [0.28, 0.5], b: [-0.2, 0.5] },
    { a: [-0.2, 0.5], b: [-0.24, 0.03] },
    { center: [0, -0.2], radius: 0.3, from: -2.5, span: 4.9 },
  ],
  [
    { center: [0, -0.2], radius: 0.3, from: 0, span: TAU },
    { center: [0.3, -0.2], radius: 0.6, from: 1.5, span: Math.PI - 1.5 },
  ],
  [
    { a: [-0.3, 0.5], b: [0.3, 0.5] },
    { a: [0.3, 0.5], b: [-0.1, -0.5] },
  ],
  [
    { center: [0, 0.28], radius: 0.22, from: 0, span: TAU },
    { center: [0, -0.22], radius: 0.28, from: 0, span: TAU },
  ],
  [
    { center: [0, 0.2], radius: 0.3, from: 0, span: TAU },
    { center: [-0.3, 0.2], radius: 0.6, from: -1.64, span: 1.64 },
  ],
];

const StrokeKind = {
  segment: 0,
  /** An arc of up to a half turn. */
  minorArc: 1,
  /** An arc of more than a half turn, short of a full turn. */
  majorArc: 2,
  circle: 3,
} as const;

type StrokeData = {
  /** A segment from (x, y) to (z, w), or an arc around (x, y) of radius z. */
  readonly shape: readonly number[];
  /** Where an arc starts at (x, y) and ends at (z, w). */
  readonly ends: readonly number[];
  readonly kind: (typeof StrokeKind)[keyof typeof StrokeKind];
};

function strokeData(stroke: Stroke): StrokeData {
  if ("a" in stroke) {
    return { shape: [...stroke.a, ...stroke.b], ends: [0, 0, 0, 0], kind: StrokeKind.segment };
  }
  const { center, radius, from, span } = stroke;
  const to = from + span;
  return {
    shape: [...center, radius, 0],
    ends: [
      center[0] + radius * Math.cos(from),
      center[1] + radius * Math.sin(from),
      center[0] + radius * Math.cos(to),
      center[1] + radius * Math.sin(to),
    ],
    kind:
      span >= TAU ? StrokeKind.circle : span <= Math.PI ? StrokeKind.minorArc : StrokeKind.majorArc,
  };
}

const STROKES = DIGITS.flat().map((stroke) => strokeData(stroke));
const FIRST_STROKES = DIGITS.map((_, d) => DIGITS.slice(0, d).flat().length);

/** A box as its lower left and upper right corners. */
type Box = readonly [number, number, number, number];

function strokeBox(stroke: Stroke): Box {
  if ("a" in stroke) {
    const { a, b } = stroke;
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  }
  // An arc reaches farthest in x or y at its ends or at the quarter turns between them.
  const { center, radius, from, span } = stroke;
  const angles = [from, from + span];
  for (let k = Math.ceil(from / (Math.PI / 2)); k * (Math.PI / 2) < from + span; k++) {
    angles.push(k * (Math.PI / 2));
  }
  const xs = angles.map((angle) => center[0] + radius * Math.cos(angle));
  const ys = angles.map((angle) => center[1] + radius * Math.sin(angle));
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function boxAround(boxes: readonly Box[]): Box {
  return [
    Math.min(...boxes.map((box) => box[0])),
    Math.min(...boxes.map((box) => box[1])),
    Math.max(...boxes.map((box) => box[2])),
    Math.max(...boxes.map((box) => box[3])),
  ];
}

const DIGIT_BOXES = DIGITS.map((strokes) => boxAround(strokes.map((stroke) => strokeBox(stroke))));
const ALL_DIGITS_BOX = boxAround(DIGIT_BOXES);

function wgslNumber(x: number): string {
  return x.toFixed(4);
}

function wgslVec4(v: readonly number[]): string {
  return `vec4f(${v.map((x) => wgslNumber(x)).join(", ")})`;
}

const NIXIE_TUBES_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const BACKGROUND = vec3f(0.0, 0.0, 0.0);
const DESK = vec3f(0.05, 0.035, 0.03);
const SOCKET = vec3f(0.07, 0.06, 0.06);
const WIRE = vec3f(0.14, 0.12, 0.11);
const MESH = vec3f(0.3, 0.27, 0.25);
const CORE = vec3f(1.0, 0.86, 0.62);
const GLOW = vec3f(1.0, 0.42, 0.08);
const RIM = vec3f(0.55, 0.36, 0.24);
const RIM_EDGE = vec3f(0.95, 0.75, 0.55);

const LOOP_BEATS = ${LOOP_BEATS}.0;
const STROKES = array(${STROKES.map((stroke) => wgslVec4(stroke.shape)).join(", ")});
const STROKE_ENDS = array(${STROKES.map((stroke) => wgslVec4(stroke.ends)).join(", ")});
const STROKE_KINDS = array(${STROKES.map((stroke) => `${stroke.kind}u`).join(", ")});
const STROKE_BOXES = array(${DIGITS.flat()
  .map((stroke) => wgslVec4(strokeBox(stroke)))
  .join(", ")});
const DIGIT_BOXES = array(${DIGIT_BOXES.map((box) => wgslVec4(box)).join(", ")});
const ALL_DIGITS_BOX = ${wgslVec4(ALL_DIGITS_BOX)};
const FIRST_STROKES = array(${[...FIRST_STROKES, STROKES.length].map((n) => `${n}u`).join(", ")});

// The camera looks at LOOK from DISTANCE away, turned by YAW radians from the front of the tubes
// and down by PITCH radians, with a vertical field of view of 2 * atan(TAN_FOV). It swings around
// LOOK by SWAY radians once a loop. It is moved SHIFT to its left, which moves the tubes to the
// right on the screen.
const ASPECT = ${1920 / 1080};
const LOOK = vec3f(2.2, 1.3, 0.0);
const DISTANCE = 4.3;
const YAW = 0.6;
const PITCH = -0.1;
const SHIFT = 0.35;
const TAN_FOV = 0.39;
const SWAY = 0.03;
const PIXEL = TAN_FOV / 540.0;

// The tubes stand on the desk at y = 0 in a row along x, SPACING apart, facing -z. Each is a socket
// up to SOCKET_TOP under a glass cylinder of RADIUS up to GLASS_TOP, capped by a dome DOME high.
const TUBES = 6u;
// The place of the digit each tube shows in the count.
const PLACES = array(100000u, 10000u, 1000u, 100u, 10u, 1u);
const SPACING = 1.25;
const RADIUS = 0.5;
const SOCKET_TOP = 0.3;
const GLASS_TOP = 2.35;
const DOME = 0.35;
// The cathodes are stacked from LAYER_FRONT back by LAYER_GAP, in the order of LAYERS from the
// front, each DIGIT_SIZE high with its middle at DIGIT_Y. Their wires are WIRE_WIDTH thick on
// either side. The lit one glows around in two steps out to GLOW_STEPS, by GLOW_LEVELS. The anode
// is a mesh of hexagons of MESH_CELL in front of them at MESH_Z, with wires MESH_WIDTH thick on
// either side, which hides MESH_HIDE of what is behind its wires.
const LAYER_FRONT = -0.18;
const LAYER_GAP = 0.04;
const LAYERS = array(1u, 6u, 2u, 7u, 5u, 0u, 4u, 9u, 8u, 3u);
const DIGIT_SIZE = 1.3;
const DIGIT_Y = 1.35;
const WIRE_WIDTH = 0.007;
const GLOW_STEPS = vec2f(0.03, 0.07);
const GLOW_LEVELS = vec2f(0.35, 0.15);
const MESH_Z = -0.3;
const MESH_CELL = 0.06;
const MESH_WIDTH = 0.002;
const MESH_HIDE = 0.5;
// The glass faintly glows by HAZE inside, and reflects the light of the digits around its edges,
// where it faces away from the camera by more than the cosines RIM_FROM and RIM_EDGE_FROM.
const HAZE = 0.05;
const RIM_FROM = 0.35;
const RIM_EDGE_FROM = 0.12;
// The desk reflects the tubes by REFLECTION, fading out over DESK_FADE with the distance.
const REFLECTION = 0.8;
const DESK_FADE = 0.05;

// The tubes count up from COUNT_FROM, from once a beat with the macro at 0 to MAX_RATE times a
// beat with the macro at 1, in powers of 2 up to 2^MAX_DOUBLINGS, which is cut down to MAX_RATE.
// At MAX_RATE, the highest digit goes up by 2 a beat. On the last beat of the loop, they all run
// through the digits SPIN_RATE times a beat, each starting SPIN_OFFSET digits after the one before,
// and then go back to COUNT_FROM. A digit stays dimming for AFTERGLOW beats after it goes out.
const COUNT_FROM = 199996u;
const MAX_DOUBLINGS = 18.0;
const MAX_RATE = 200000.0;
const SPIN_RATE = 20.0;
const SPIN_OFFSET = 3u;
const AFTERGLOW = 0.1;

struct Params {
  t: f32,
  speed: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

// How many times a beat the tubes count up.
fn countRate() -> f32 {
  return min(exp2(floor(params.speed * (MAX_DOUBLINGS + 0.999))), MAX_RATE);
}

// The digit tube i shows at t, where tube 0 shows the highest digit.
fn digitAt(i: u32, t: f32) -> u32 {
  let u = t - floor(t / LOOP_BEATS) * LOOP_BEATS;
  if (u >= LOOP_BEATS - 1.0) {
    return (u32(floor(u * SPIN_RATE)) + i * SPIN_OFFSET) % 10u;
  }
  let count = COUNT_FROM + u32(floor(u * countRate()));
  return count / PLACES[i] % 10u;
}

// When the digits last changed before t.
fn changedAt(t: f32) -> f32 {
  let rate = select(countRate(), SPIN_RATE, t >= LOOP_BEATS - 1.0);
  return floor(t * rate) / rate;
}

fn segment(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ab = b - a;
  let h = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
  return length(p - a - ab * h);
}

fn cross2(a: vec2f, b: vec2f) -> f32 {
  return a.x * b.y - a.y * b.x;
}

// The distance from the arc around center from start counterclockwise to end, of the kind.
fn arc(p: vec2f, center: vec2f, radius: f32, start: vec2f, end: vec2f, kind: u32) -> f32 {
  let v = p - center;
  let afterStart = cross2(start - center, v) >= 0.0;
  let beforeEnd = cross2(v, end - center) >= 0.0;
  let minor = afterStart && beforeEnd;
  let major = afterStart || beforeEnd;
  let on = select(major, minor, kind == ${StrokeKind.minorArc}u) || kind == ${StrokeKind.circle}u;
  return select(min(length(p - start), length(p - end)), abs(length(v) - radius), on);
}

// The distance from the box of the lower left and upper right corners, or 0 inside it.
fn outside(p: vec2f, box: vec4f) -> f32 {
  return length(max(max(box.xy - p, p - box.zw), vec2f(0.0)));
}

// The distance from the cathode of the digit d, where p is in the box of the digits, or something
// larger than reach if it is farther than that.
fn cathode(p: vec2f, d: u32, reach: f32) -> f32 {
  var dist = 1e6;
  for (var k = FIRST_STROKES[d]; k < FIRST_STROKES[d + 1u]; k++) {
    if (outside(p, STROKE_BOXES[k]) > reach) {
      continue;
    }
    let s = STROKES[k];
    let e = STROKE_ENDS[k];
    let kind = STROKE_KINDS[k];
    if (kind == ${StrokeKind.segment}u) {
      dist = min(dist, segment(p, s.xy, s.zw));
    } else {
      dist = min(dist, arc(p, s.xy, s.z, e.xy, e.zw, kind));
    }
  }
  return dist;
}

// The distance from the wires of a mesh of hexagons of the size 1.
fn hexagons(p: vec2f) -> f32 {
  let r = vec2f(1.0, 1.7320508);
  let a = (p - r * floor(p / r + 0.5));
  let b = (p - r * 0.5) - r * floor((p - r * 0.5) / r + 0.5);
  let q = select(b, a, dot(a, a) < dot(b, b));
  let h = abs(q);
  return 0.5 - max(dot(h, normalize(vec2f(1.0, 1.7320508))), h.x);
}

fn cover(dist: f32, width: f32, px: f32) -> f32 {
  return clamp(0.5 - (dist - width) / px, 0.0, 1.0);
}

// The distance along the ray from origin toward direction to where it enters the glass of the tube
// centered at the origin, and whether it hits the socket there instead, or a negative distance when
// it misses both.
fn enter(origin: vec3f, direction: vec3f) -> vec2f {
  let a = dot(direction.xz, direction.xz);
  let b = dot(origin.xz, direction.xz);
  let c = dot(origin.xz, origin.xz) - RADIUS * RADIUS;
  let disc = b * b - a * c;
  if (disc < 0.0) {
    return vec2f(-1.0, 0.0);
  }
  let near = (-b - sqrt(disc)) / a;
  let y = origin.y + near * direction.y;
  if (y >= 0.0 && y < SOCKET_TOP) {
    return vec2f(near, 1.0);
  }
  if (y >= SOCKET_TOP && y <= GLASS_TOP) {
    return vec2f(near, 0.0);
  }
  let k = RADIUS / DOME;
  let o = vec3f(origin.x, (origin.y - GLASS_TOP) * k, origin.z);
  let d = vec3f(direction.x, direction.y * k, direction.z);
  let da = dot(d, d);
  let db = dot(o, d);
  let dc = dot(o, o) - RADIUS * RADIUS;
  let ddisc = db * db - da * dc;
  let dome = (-db - sqrt(max(ddisc, 0.0))) / da;
  let hit = ddisc >= 0.0 && origin.y + dome * direction.y >= GLASS_TOP;
  return vec2f(select(-1.0, dome, hit), 0.0);
}

// The tube i seen along the ray from origin toward direction, over the color behind it.
fn tube(i: u32, origin: vec3f, direction: vec3f, behind: vec3f, t: f32) -> vec3f {
  let o = origin - vec3f(SPACING * f32(i), 0.0, 0.0);
  let entry = enter(o, direction);
  if (entry.x < 0.0) {
    return behind;
  }
  let surface = o + entry.x * direction;
  if (entry.y > 0.5) {
    let edge = smoothstep(SOCKET_TOP - 0.04, SOCKET_TOP - 0.02, surface.y);
    return mix(SOCKET, RIM, edge * 0.6);
  }

  let changed = changedAt(t);
  let now = digitAt(i, t);
  let previous = digitAt(i, changed - 1e-3);
  let fading = max(1.0 - (t - changed) / AFTERGLOW, 0.0);

  var c = behind + GLOW * HAZE;
  // Skip all the cathodes if the ray passes far from them between the front and back layers.
  let frontAlong = (LAYER_FRONT - o.z) / direction.z;
  let backAlong = (LAYER_FRONT + LAYER_GAP * 9.0 - o.z) / direction.z;
  let frontH = o + frontAlong * direction;
  let backH = o + backAlong * direction;
  let frontP = vec2f(frontH.x, frontH.y - DIGIT_Y) / DIGIT_SIZE;
  let backP = vec2f(backH.x, backH.y - DIGIT_Y) / DIGIT_SIZE;
  let maxPx = max(frontAlong, backAlong) * PIXEL / max(abs(direction.z), 0.3);
  let maxReach = (GLOW_STEPS.y + maxPx) / DIGIT_SIZE;
  let gap = max(
    max(ALL_DIGITS_BOX.xy - max(frontP, backP), min(frontP, backP) - ALL_DIGITS_BOX.zw),
    vec2f(0.0),
  );
  if (length(gap) <= maxReach) {
    for (var k = 9; k >= 0; k--) {
      let d = LAYERS[k];
      let along = (LAYER_FRONT + LAYER_GAP * f32(k) - o.z) / direction.z;
      let h = o + along * direction;
      let p = vec2f(h.x, h.y - DIGIT_Y) / DIGIT_SIZE;
      let px = along * PIXEL / max(abs(direction.z), 0.3);
      let level = select(select(0.0, fading, d == previous), 1.0, d == now);
      let reach = (select(WIRE_WIDTH, GLOW_STEPS.y, level > 0.0) + px) / DIGIT_SIZE;
      if (outside(p, DIGIT_BOXES[d]) > reach) {
        continue;
      }
      let dist = cathode(p, d, reach) * DIGIT_SIZE;
      let wire = cover(dist, WIRE_WIDTH, px);
      c = mix(c, WIRE, wire * (1.0 - level));
      c += GLOW * level * (
        GLOW_LEVELS.x * cover(dist, GLOW_STEPS.x, px) + GLOW_LEVELS.y * cover(dist, GLOW_STEPS.y, px)
      );
      c = mix(c, CORE, wire * level);
    }
  }

  let meshAlong = (MESH_Z - o.z) / direction.z;
  let m = o + meshAlong * direction;
  let meshPx = meshAlong * PIXEL / max(abs(direction.z), 0.3);
  let meshHalf = sqrt(RADIUS * RADIUS - MESH_Z * MESH_Z);
  let inMesh = abs(m.x) < meshHalf && m.y > SOCKET_TOP && m.y < GLASS_TOP;
  let mesh = cover(hexagons(m.xy / MESH_CELL) * MESH_CELL, MESH_WIDTH, meshPx);
  c = mix(c, MESH, select(0.0, mesh * MESH_HIDE, inMesh));

  let normal = normalize(select(
    vec3f(surface.x, 0.0, surface.z),
    vec3f(surface.x, (surface.y - GLASS_TOP) * RADIUS * RADIUS / (DOME * DOME), surface.z),
    surface.y > GLASS_TOP,
  ));
  let facing = abs(dot(normal, direction));
  c = mix(c, RIM, 0.5 * clamp((RIM_FROM - facing) / 0.03, 0.0, 1.0));
  c = mix(c, RIM_EDGE, 0.7 * clamp((RIM_EDGE_FROM - facing) / 0.03, 0.0, 1.0));
  return c;
}

// The tubes seen along the ray from origin toward direction, over the color behind them.
fn tubes(origin: vec3f, direction: vec3f, behind: vec3f, t: f32) -> vec3f {
  var c = behind;
  for (var i = i32(TUBES) - 1; i >= 0; i--) {
    c = tube(u32(i), origin, direction, c, t);
  }
  return c;
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let t = params.t;
  let yaw = YAW + SWAY * sin(TAU * t / LOOP_BEATS);
  let forward = vec3f(sin(yaw) * cos(PITCH), sin(PITCH), cos(yaw) * cos(PITCH));
  let right = vec3f(cos(yaw), 0.0, -sin(yaw));
  let up = cross(forward, right);
  let camera = LOOK - DISTANCE * forward - SHIFT * right;
  let ndc = vec2f(position.x / 960.0 - 1.0, 1.0 - position.y / 540.0);
  let direction = normalize(forward + TAN_FOV * (ndc.x * ASPECT * right + ndc.y * up));

  var behind = BACKGROUND;
  if (direction.y < 0.0) {
    let along = -camera.y / direction.y;
    let hit = camera + along * direction;
    let mirrored = vec3f(direction.x, -direction.y, direction.z);
    let reflected = tubes(hit, mirrored, vec3f(0.0), t);
    behind = (DESK + REFLECTION * reflected) * exp(-along * DESK_FADE);
  }
  return vec4f(tubes(camera, direction, behind, t), 1.0);
}
`;

/**
 * A row of six large nixie tubes on a dark desk, seen from an angle. Each tube has the cathodes
 * of the ten digits stacked inside, of which the lit one glows orange and the others show as dark
 * wires through the glass, behind a mesh of hexagons. The desk reflects the tubes. The tubes count
 * up through the loop. On its last beat, all of them run through the digits fast, as nixie tubes
 * are cycled to keep their cathodes from wearing out. The camera slowly swings around the row,
 * which shows the depth of the stacked cathodes. The macro is how fast the tubes count, from once a
 * beat to fast enough that the highest digit goes up by 2 a beat.
 */
export const nixieTubes: VideoProgram = fullscreenShaderProgram({
  id: "nixie-tubes",
  name: "nixieTubes",
  loopBeats: LOOP_BEATS,
  fragmentWgsl: NIXIE_TUBES_WGSL,
});
