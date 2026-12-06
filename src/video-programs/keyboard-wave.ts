import type { VideoProgram } from "../video-program.ts";
import { triangleMeshProgram } from "./helpers/triangle-mesh.ts";

const LOOP_BEATS = 32;
const KEY_VERTICES = 5 * 6;

type Vec4 = readonly [number, number, number, number];

/** A key, a modifier or function key, which is in another color, or a gap, with its width. */
type Item = {
  readonly kind: "key" | "modifier" | "gap";
  readonly width: number;
};

function keys(count: number): Item[] {
  return Array.from({ length: count }, () => ({ kind: "key", width: 1 }));
}

function modifiers(count: number, width = 1): Item[] {
  return Array.from({ length: count }, () => ({ kind: "modifier", width }));
}

// The rows of a keyboard from the top, each 15 key units wide: the function keys, and the main
// keys. There is a gap of FUNCTION_GAP key units under the function keys.
const ROWS: ReadonlyArray<readonly Item[]> = [
  [
    ...modifiers(1),
    { kind: "gap", width: 1 },
    ...modifiers(4),
    { kind: "gap", width: 0.5 },
    ...modifiers(4),
    { kind: "gap", width: 0.5 },
    ...modifiers(4),
  ],
  [...keys(13), ...modifiers(1, 2)],
  [...modifiers(1, 1.5), ...keys(12), { kind: "key", width: 1.5 }],
  [...modifiers(1, 1.75), ...keys(11), ...modifiers(1, 2.25)],
  [...modifiers(1, 2.25), ...keys(10), ...modifiers(1, 2.75)],
  [...modifiers(3, 1.25), { kind: "key", width: 6.25 }, ...modifiers(4, 1.25)],
];
const FUNCTION_GAP = 0.5;
const KEYBOARD_DEPTH = ROWS.length + FUNCTION_GAP;

/**
 * The keys, each as the x and z of its center, its width, and 1 for a modifier key or 0 for the
 * others. The keyboard is on the plane y = 0, with x to the right and z away from the viewer, and
 * the top left corner of its keys at x = 0 and z = KEYBOARD_DEPTH.
 */
const KEYS: readonly Vec4[] = ROWS.flatMap((row, r) => {
  const z = ROWS.length - r - 0.5 + (r === 0 ? FUNCTION_GAP : 0);
  return row.flatMap((item, k): Vec4[] => {
    const left = row.slice(0, k).reduce((sum, { width }) => sum + width, 0);
    return item.kind === "gap"
      ? []
      : [[left + item.width / 2, z, item.width, item.kind === "modifier" ? 1 : 0]];
  });
});

// The waves start from the keys whose centers are from ORIGIN_MIN_X to ORIGIN_MAX_X, which are on
// the screen.
const ORIGIN_MIN_X = 1;
const ORIGIN_MAX_X = 8;

function hash(n: number): number {
  const x = (Math.imul(n, 747796405) + 2891336453) >>> 0;
  const y = Math.imul(((x >>> ((x >>> 28) + 4)) ^ x) >>> 0, 277803737) >>> 0;
  return ((y >>> 22) ^ y) >>> 0;
}

const ORIGIN_CANDIDATES = KEYS.flatMap(([x], i) =>
  x >= ORIGIN_MIN_X && x <= ORIGIN_MAX_X ? [i] : [],
);

/** The key that the wave of each beat starts from. */
const ORIGINS = Array.from(
  { length: LOOP_BEATS },
  (_, beat) => ORIGIN_CANDIDATES[hash(beat) % ORIGIN_CANDIDATES.length] ?? 0,
);

function wgslVec4Array(values: readonly Vec4[]): string {
  const items = values.map((v) => `vec4f(${v.map((x) => x.toFixed(4)).join(", ")})`);
  return `array<vec4f, ${values.length}>(${items.join(", ")})`;
}

const KEYBOARD_WAVE_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const ASPECT = 1920.0 / 1080.0;
const LOOP_BEATS = ${LOOP_BEATS}.0;
const KEY_COUNT = ${KEYS.length}u;
const KEYS = ${wgslVec4Array(KEYS)};
const ORIGINS = array<u32, ${ORIGINS.length}>(${ORIGINS.map((i) => `${i}u`).join(", ")});

// The camera looks at TARGET from CAMERA_DISTANCE away, down by PITCH rad, with a vertical field of
// view of FOV rad. It sways by up to SWAY along each axis, once or twice in a loop.
const TARGET = vec3f(4.5, 0.0, 3.0);
const CAMERA_DISTANCE = 7.3;
const PITCH = 0.9;
const FOV = 0.6;
const NEAR = 1.0;
const FAR = 30.0;
const SWAY = vec3f(0.15, 0.1, 0.1);

// A key is KEY_GAP narrower than its place on each side at the bottom, TOP_INSET narrower than its
// bottom on each side at the top, and KEY_HEIGHT high. A pressed key goes down by TRAVEL.
const KEY_GAP = 0.03;
const TOP_INSET = 0.12;
const KEY_HEIGHT = 0.4;
const TRAVEL = 0.2;
// The plate under the keys reaches PLATE_MARGIN beyond the keys.
const PLATE_MARGIN = 3.0;
const KEYBOARD_SIZE = vec2f(15.0, ${KEYBOARD_DEPTH});

// On each beat, a ring spreads from the key of the beat at WAVE_SPEED keys per beat. A key goes
// down and comes back up in PRESS_BEATS from when the ring reaches its center. It is lit at once,
// mixed with LIT_COLOR by strength, and fades back in LIT_BEATS.
const WAVE_SPEED = 10.0;
const PRESS_BEATS = 0.3;
const LIT_BEATS = 0.15;

const KEY_COLOR = vec3f(0.85, 0.82, 0.72);
const MODIFIER_COLOR = vec3f(0.55, 0.55, 0.53);
const LIT_COLOR = vec3f(0.3, 0.85, 0.35);
const PLATE_COLOR = vec3f(0.17, 0.17, 0.16);
// The faces are lit from LIGHT, in one of 4 tones of their color by how much they face it.
const LIGHT = vec3f(-0.4, 1.0, -0.5);

struct Params {
  t: f32,
  strength: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

struct Camera {
  eye: vec3f,
  right: vec3f,
  up: vec3f,
  forward: vec3f,
}

fn camera(t: f32) -> Camera {
  let phase = TAU * t / LOOP_BEATS;
  let sway = SWAY * vec3f(sin(phase), sin(2.0 * phase + 1.0), sin(phase + 2.0));
  let forward = vec3f(0.0, -sin(PITCH), cos(PITCH));
  let eye = TARGET + sway - forward * CAMERA_DISTANCE;
  let right = normalize(cross(vec3f(0.0, 1.0, 0.0), forward));
  return Camera(eye, right, cross(forward, right), forward);
}

fn clip(c: Camera, p: vec3f) -> vec4f {
  let d = p - c.eye;
  let z = dot(d, c.forward);
  let f = 1.0 / tan(FOV / 2.0);
  return vec4f(dot(d, c.right) * f / ASPECT, dot(d, c.up) * f, (z - NEAR) * FAR / (FAR - NEAR), z);
}

fn tone(color: vec3f, normal: vec3f) -> vec3f {
  let lit = dot(normal, normalize(LIGHT));
  if (lit >= 0.8) {
    return mix(color, vec3f(1.0), 0.15);
  }
  if (lit >= 0.5) {
    return color;
  }
  if (lit >= 0.2) {
    return color * 0.8;
  }
  return color * 0.6;
}

// How long it is in beats at t since the ring of the beat reached the key at center, or a negative
// value before it does.
fn sinceReached(center: vec2f, t: f32) -> f32 {
  var keys = KEYS;
  var origins = ORIGINS;
  let beat = u32(floor(t)) % u32(LOOP_BEATS);
  let origin = keys[origins[beat]].xy;
  return fract(t) - distance(center, origin) / WAVE_SPEED;
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) color: vec3f,
}

// Each of the first KEY_COUNT instances is a key, each of whose 5 faces (the top and the 4 sides)
// is 6 vertices: 2 triangles of its 4 corners. The last instance is the plate, which is the first
// 6 vertices.
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VertexOutput {
  var quad = array(0u, 1u, 2u, 0u, 2u, 3u);
  let t = params.t;
  let c = camera(t);
  var output: VertexOutput;

  if (i == KEY_COUNT) {
    if (v >= 6u) {
      output.position = vec4f(0.0, 0.0, 0.0, 1.0);
      return output;
    }
    var corners = array(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
    let q = mix(vec2f(-PLATE_MARGIN), KEYBOARD_SIZE + PLATE_MARGIN, corners[quad[v % 6u]]);
    output.position = clip(c, vec3f(q.x, 0.0, q.y));
    output.color = PLATE_COLOR;
    return output;
  }

  var keys = KEYS;
  let key = keys[i];
  // The corners of the bottom and the top of the key, from the near left one counterclockwise
  // seen from above, as signs along x and z and 0 for the bottom or 1 for the top.
  var bottom = array(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  // The faces: the top, and the sides facing -z, +x, +z, and -x, each as the indices of its 4
  // corners among the 8, the bottom ones first.
  var faces = array(
    vec4u(4u, 5u, 6u, 7u),
    vec4u(0u, 1u, 5u, 4u),
    vec4u(1u, 2u, 6u, 5u),
    vec4u(2u, 3u, 7u, 6u),
    vec4u(3u, 0u, 4u, 7u),
  );
  let face = v / 6u;
  let since = sinceReached(key.xy, t);
  let a = since / PRESS_BEATS;
  let pressed = select(0.0, sin(a * TAU / 2.0), a > 0.0 && a < 1.0);
  let lit = params.strength * clamp(1.0 - since / LIT_BEATS, 0.0, 1.0);
  let half = vec2f(key.z / 2.0 - KEY_GAP, 0.5 - KEY_GAP);
  let drop = -TRAVEL * pressed;
  var points: array<vec3f, 4>;
  for (var k = 0u; k < 4u; k++) {
    let index = faces[face][k];
    let s = bottom[index % 4u];
    let top = index >= 4u;
    let extent = select(half, half - TOP_INSET, top);
    let y = select(0.0, KEY_HEIGHT, top) + drop;
    points[k] = vec3f(key.x + s.x * extent.x, y, key.y + s.y * extent.y);
  }
  let normal = normalize(cross(points[3] - points[0], points[1] - points[0]));
  let base = select(KEY_COLOR, MODIFIER_COLOR, key.w > 0.5);
  output.position = clip(c, points[quad[v % 6u]]);
  output.color = tone(mix(base, LIT_COLOR, select(0.0, lit, since > 0.0)), normal);
  return output;
}

@fragment fn fs(input: VertexOutput) -> @location(0) vec4f {
  return vec4f(input.color, 1.0);
}
`;

/**
 * The keys of a keyboard seen closely from above at an angle, in beige with darker modifier keys,
 * with flat faces in 4 tones by how much they face the light, while the camera sways a little. On
 * each beat, a ring spreads from a key over the screen, and the keys go down and come back up as it
 * passes, lit in green when it reaches them and fading back soon. The macro is how strongly they
 * are lit.
 */
export const keyboardWave: VideoProgram = triangleMeshProgram({
  id: "keyboard-wave",
  name: "keyboardWave",
  loopBeats: LOOP_BEATS,
  wgsl: KEYBOARD_WAVE_WGSL,
  vertexCount: KEY_VERTICES,
  instanceCount: KEYS.length + 1,
});
