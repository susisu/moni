import { FULLSCREEN_VERTEX_WGSL } from "../gpu.ts";
import type { VideoProgram } from "../video-program.ts";

const LOOP_BEATS = 16;

const TAU = 2 * Math.PI;

// Each block is four round cones from its middle, LEG long, standing at x and z on the sea. One leg
// points up and the others down and out, turned by the yaw of the block.
const LEG = 1.5;
const BLOCKS = [
  { x: -4.8, z: 3.1, yaw: 0.3 },
  { x: 0, z: 2.9, yaw: 1.4 },
  { x: 4.8, z: 3.2, yaw: 2.2 },
  { x: -2.5, z: 0, yaw: 2.8 },
  { x: 2.6, z: -0.1, yaw: 0.1 },
  { x: -5.2, z: -3.1, yaw: 2.5 },
  { x: 0.1, z: -3.3, yaw: 0.7 },
  { x: 5.1, z: -3, yaw: 1.6 },
];
const LEG_ENDS = BLOCKS.flatMap(({ yaw }) => [
  [0, LEG, 0],
  ...[0, 1, 2].map((k) => {
    const angle = yaw + (TAU * k) / 3;
    const out = LEG * Math.sqrt(8 / 9);
    return [out * Math.cos(angle), -LEG / 3, out * Math.sin(angle)];
  }),
]);

// A wave starts every WAVE_EVERY beats and goes across the sea along its way in WAVE_BEATS, its
// crest going from WAVE_FROM before the middle to as far after it at a steady speed, wavy by
// CREST_WAVE. The way of each wave of the loop is given as the angle in radians from +x toward +z,
// which is toward the camera. Each wave is SMALL, but the BIG_WAVE-th from zero is BIG, and the
// LAST_WAVE-th, which goes across the sea over the end of the loop, is LAST.
const WAVE_EVERY = 2;
const WAVE_BEATS = 4;
const WAVE_FROM = 14;
const CREST_WAVE = 0.4;
const WAVE_ANGLES = [0, 3.4, -0.6, 2.5, 0.4, 3.9, Math.PI / 2, -1.2];
const SMALL = 0.6;
const BIG = 1;
const LAST = 1.2;
const BIG_WAVE = 3;
const LAST_WAVE = 6;

const WAVES = WAVE_ANGLES.map((angle, index) => ({
  wayX: Math.cos(angle),
  wayZ: Math.sin(angle),
  size: index === LAST_WAVE ? LAST : index === BIG_WAVE ? BIG : SMALL,
}));

// When the crest of a wave reaches a block, it squashes down by up to SQUASHES of its height by the
// macro times the size of the wave, and leans the way of the wave by LEAN of that, LEAN_LAG beats
// later, in JIGGLE_CYCLES a beat dying away in JIGGLE_DECAYS beats by the macro, and stops after
// JIGGLE_BEATS. The LAST_WAVE-th wave squashes them by SHAKES by the macro instead.
const SQUASHES: readonly [number, number] = [0.12, 0.4];
const LEAN = 0.8;
const LEAN_LAG = 0.06;
const JIGGLE_CYCLES: readonly [number, number] = [2.5, 1.5];
const JIGGLE_DECAYS: readonly [number, number] = [0.2, 0.4];
const JIGGLE_BEATS = 2.5;
const SHAKES: readonly [number, number] = [0.25, 0.5];

function mix(a: number, b: number, x: number): number {
  return a + (b - a) * x;
}

function jiggle(dt: number, cycles: number, decay: number): number {
  return dt >= 0 ? Math.exp(-dt / decay) * Math.sin(TAU * cycles * dt) : 0;
}

function wgslVec2(v: readonly number[]): string {
  return `vec2f(${v.map((x) => x.toFixed(4)).join(", ")})`;
}

function wgslVec3(v: readonly number[]): string {
  return `vec3f(${v.map((x) => x.toFixed(4)).join(", ")})`;
}

const GUMMY_BLOCKS_WGSL = /* wgsl */ `
const TAU = 6.28318531;

// Each gummy is lighter where it is thin and deeper where it is thick.
const GUMMY_LIGHTS = array(vec3f(1.0, 0.8, 0.86), vec3f(0.78, 0.97, 0.88));
const GUMMY_MIDS = array(vec3f(0.98, 0.6, 0.72), vec3f(0.5, 0.88, 0.74));
const GUMMY_DEEPS = array(vec3f(0.9, 0.38, 0.53), vec3f(0.26, 0.72, 0.58));
const SEA = vec3f(0.27, 0.56, 0.8);
const SEA_LIGHT = vec3f(0.38, 0.68, 0.88);
const FOAM = vec3f(1.0, 1.0, 1.0);
const WHITE = vec3f(1.0, 1.0, 1.0);

const LOOP_BEATS = ${LOOP_BEATS}.0;

// The camera looks at LOOK from EYE, with a vertical field of view of 2 * atan(TAN_FOV).
const EYE = vec3f(0.0, 9.0, 9.5);
const LOOK = vec3f(0.0, 0.0, -0.5);
const TAN_FOV = 0.3;
const PIXEL = TAN_FOV / 540.0;

// The legs of the blocks are round cones of radius HUB at the middle and TIP at the ends. The
// blocks stand on the sea floor with the ends of their lower legs SINK under the still surface at
// y = 0, within REACH of their middles. Their edges and the rings of foam around them are within
// MARGIN of them.
const LEG = ${LEG};
const LEG_ENDS = array(${LEG_ENDS.map((end) => wgslVec3(end)).join(", ")});
const HUB = 0.42;
const TIP = 0.26;
const SINK = 0.5;
const MIDDLE_Y = LEG / 3.0 + TIP - SINK;
const BOTTOM_Y = -SINK;
const REACH = LEG + TIP;
const MARGIN = 0.3;

// The blocks, at x and z with their color.
const BLOCKS = ${BLOCKS.length}u;
const BLOCK_XZ = array(${BLOCKS.map(({ x, z }) => wgslVec2([x, z])).join(", ")});
const BLOCK_COLORS = array(0u, 1u, 0u, 1u, 0u, 1u, 0u, 1u);


// The water rises at the crest of a wave by HEIGHT times the size of the wave, about CREST wide,
// and is lighter where it is over LIGHT_FROM high. Behind the crest is foam, thinning out over
// TRAIL times the size of the wave, or over LAST_TRAIL for the last wave,
// which goes away from FADE_FROM of the way through the wave.
const WAVE_WAYS = array(${WAVES.map(({ wayX, wayZ }) => wgslVec2([wayX, wayZ])).join(", ")});
const WAVE_SIZES = array(${WAVES.map(({ size }) => size.toFixed(4)).join(", ")});
const WAVE_EVERY = ${WAVE_EVERY}.0;
const WAVE_BEATS = ${WAVE_BEATS}.0;
const WAVE_FROM = ${WAVE_FROM}.0;
const CREST_WAVE = ${CREST_WAVE};
const LAST_WAVE = ${LAST_WAVE}u;
const HEIGHT = 0.4;
const CREST = 1.2;
const LIGHT_FROM = 0.06;
const TRAIL = 4.0;
const FADE_FROM = 0.6;
const LAST_TRAIL = 30.0;

// The foam is round bubbles, one in each cell of BUBBLE_CELL on the sea, up to BUBBLE in radius.
// Each shows where the foam is thicker than its own random level, and is the larger the more it is.
// There are no bubbles to speak of where the foam is under FOAM_FROM. The blocks have rings of foam
// RING wide where they come out of the water, wider by RING_RISE at the crests.
const BUBBLE_CELL = 0.5;
const BUBBLE = 0.42;
const FOAM_FROM = 0.02;
const RING = 0.06;
const RING_RISE = 0.12;

// The light comes from LIGHT. The gummies show what is behind them by up to SEE_THROUGH where they
// are thin, and are fully deep through THICK. Where they face away from the camera by more than
// the cosine RIM, they are lighter, and they shine white where the cosine of the light is over
// SHINE. Under the water, they are seen through it by UNDER_WATER.
const LIGHT = vec3f(-0.45, 0.85, 0.3);
const SEE_THROUGH = 0.45;
const THICK = 1.4;
const RIM = 0.3;
const SHINE = 0.96;
const UNDER_WATER = 0.5;

const SURFACE_STEPS = 3u;
// Far beyond anything, for where a ray misses.
const MISS = 1e6;

// How far each block is squashed and leaned along x and z in xyz of moves.
struct Params {
  t: f32,
  moves: array<vec4f, ${BLOCKS.length}>,
}

@group(0) @binding(0) var<uniform> params: Params;

// Where the ray goes into and out of a round cone, and the normal where it goes in.
struct Span {
  near: f32,
  far: f32,
  normal: vec3f,
}

// The wave that started at a beat, which is age beats old. The crest is at front along way.
struct Wave {
  index: u32,
  way: vec2f,
  front: f32,
  size: f32,
  trail: f32,
  age: f32,
}

fn hash(n: u32) -> u32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (x >> 22u) ^ x;
}

// Four random values from 0 to 1 for the cell.
fn cellRandoms(cell: vec2u) -> vec4f {
  let h = hash((cell.x * 73856093u) ^ (cell.y * 19349663u));
  return vec4f((vec4u(h) >> vec4u(0u, 8u, 16u, 24u)) & vec4u(0xffu)) / 255.0;
}

// Where the ray from o along the unit d goes into and out of the round cone from the origin with
// radius HUB to b with radius TIP. It misses if near is over far.
fn roundCone(o: vec3f, d: vec3f, b: vec3f) -> Span {
  var span = Span(MISS, -MISS, vec3f(0.0));
  let rr = HUB - TIP;
  let m0 = dot(b, b);
  let m1 = dot(b, o);
  let m2 = dot(b, d);
  let m3 = dot(d, o);
  let m5 = dot(o, o);
  let ob = o - b;
  let m6 = dot(ob, d);
  let m7 = dot(ob, ob);
  // The side, between the circles where it touches the round ends.
  let d2 = m0 - rr * rr;
  let k2 = d2 - m2 * m2;
  let k1 = d2 * m3 - m1 * m2 + m2 * rr * HUB;
  let k0 = d2 * m5 - m1 * m1 + 2.0 * m1 * rr * HUB - m0 * HUB * HUB;
  let h = k1 * k1 - k0 * k2;
  if (h >= 0.0) {
    let roots = (vec2f(-1.0, 1.0) * sqrt(h) - k1) / k2;
    for (var k = 0u; k < 2u; k++) {
      let t = roots[k];
      let y = m1 - HUB * rr + t * m2;
      if (y > 0.0 && y < d2) {
        if (t < span.near) {
          span.near = t;
          span.normal = d2 * (o + t * d) - b * y;
        }
        span.far = max(span.far, t);
      }
    }
  }
  // The round ends. They are inside the cone except where they are its surface, so the nearest and
  // the farthest of all are where the ray goes in and out.
  let h1 = m3 * m3 - m5 + HUB * HUB;
  if (h1 >= 0.0) {
    let t = -m3 - sqrt(h1);
    if (t < span.near) {
      span.near = t;
      span.normal = o + t * d;
    }
    span.far = max(span.far, -m3 + sqrt(h1));
  }
  let h2 = m6 * m6 - m7 + TIP * TIP;
  if (h2 >= 0.0) {
    let t = -m6 - sqrt(h2);
    if (t < span.near) {
      span.near = t;
      span.normal = ob + t * d;
    }
    span.far = max(span.far, -m6 + sqrt(h2));
  }
  return span;
}

// About how far p is out of the round cone from the origin to b, in w, and the way out of it in
// xyz.
fn outOfCone(p: vec3f, b: vec3f) -> vec4f {
  let s = clamp(dot(p, b) / dot(b, b), 0.0, 1.0);
  let out = p - s * b;
  return vec4f(out, length(out) - mix(HUB, TIP, s));
}

// The span of a and b that starts first in xy, and the other in zw.
fn ordered(a: vec2f, b: vec2f) -> vec4f {
  return select(vec4f(b, a), vec4f(a, b), a.x <= b.x);
}

// The length of the union of the spans from nears to fars, each cut at end.
fn unionLength(nears: vec4f, fars: vec4f, end: f32) -> f32 {
  let p01 = ordered(vec2f(nears.x, fars.x), vec2f(nears.y, fars.y));
  let p23 = ordered(vec2f(nears.z, fars.z), vec2f(nears.w, fars.w));
  let p02 = ordered(p01.xy, p23.xy);
  let p13 = ordered(p01.zw, p23.zw);
  let p12 = ordered(p02.zw, p13.xy);
  let sorted = array(p02.xy, p12.xy, p12.zw, p13.zw);
  var total = 0.0;
  var reach = -MISS;
  for (var i = 0; i < 4; i++) {
    let span = vec2f(sorted[i].x, min(sorted[i].y, end));
    if (span.y > span.x) {
      total += max(span.y - max(span.x, reach), 0.0);
      reach = max(reach, span.y);
    }
  }
  return total;
}

// The wave that started at beat b, which may be before the loop.
fn waveFrom(b: f32, t: f32) -> Wave {
  let index = u32((b - LOOP_BEATS * floor(b / LOOP_BEATS)) / WAVE_EVERY);
  let last = index == LAST_WAVE;
  let size = WAVE_SIZES[index];
  let trail = select(TRAIL * size, LAST_TRAIL, last);
  let age = t - b;
  let front = WAVE_FROM * (2.0 * age / WAVE_BEATS - 1.0);
  return Wave(index, WAVE_WAYS[index], front, size, trail, age);
}

// How far p on the sea is ahead of the crest of the wave.
fn ahead(w: Wave, p: vec2f) -> f32 {
  let across = dot(p, vec2f(-w.way.y, w.way.x));
  return dot(p, w.way) - w.front + CREST_WAVE * sin(0.8 * across + 1.7 * f32(w.index));
}

fn waveHeight(w: Wave, p: vec2f) -> f32 {
  let q = ahead(w, p) / CREST;
  return w.size * HEIGHT * exp(-q * q);
}

fn foamOf(w: Wave, p: vec2f) -> f32 {
  let q = ahead(w, p);
  let fade = 1.0 - smoothstep(FADE_FROM * WAVE_BEATS, WAVE_BEATS, w.age);
  return select(0.0, w.size * exp(q / w.trail) * fade, q <= 0.0);
}

fn seaHeight(p: vec2f, waves: array<Wave, 2>) -> f32 {
  return waveHeight(waves[0], p) + waveHeight(waves[1], p);
}

fn foamAt(p: vec2f, waves: array<Wave, 2>) -> f32 {
  return max(foamOf(waves[0], p), foamOf(waves[1], p));
}

// How much of a pixel px wide at p on the sea the bubbles of foam cover.
fn bubbles(p: vec2f, waves: array<Wave, 2>, px: f32) -> f32 {
  let home = floor(p / BUBBLE_CELL);
  var cover = 0.0;
  // The cells around home, starting from home, which covers p the most often.
  for (var n = 0; n < 9; n++) {
    let k = (n + 4) % 9;
    let cell = home + vec2f(f32(k % 3 - 1), f32(k / 3 - 1));
    let random = cellRandoms(bitcast<vec2u>(vec2i(cell)));
    let at = (cell + 0.2 + 0.6 * random.xy) * BUBBLE_CELL;
    let maxRadius = BUBBLE * mix(0.6, 1.0, random.w);
    if (distance(p, at) >= maxRadius + 0.5 * px) {
      continue;
    }
    let more = foamAt(at, waves) - random.z;
    let radius = maxRadius * clamp(4.0 * more, 0.0, 1.0);
    cover = max(cover, clamp((radius - distance(p, at)) / px + 0.5, 0.0, 1.0));
    if (cover >= 1.0) {
      break;
    }
  }
  return cover;
}

// How far from its middle before it moves a block and the edges around it can be, when it is
// squashed by up to squash and leaned by up to lean.
fn reachOf(squash: f32, lean: f32) -> f32 {
  let rise = MIDDLE_Y - BOTTOM_Y;
  return REACH * (1.0 + squash) + rise * squash + lean * (rise + REACH) * (1.0 + squash) + MARGIN;
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let t = params.t;
  let first = WAVE_EVERY * floor(t / WAVE_EVERY);
  let waves = array(waveFrom(first, t), waveFrom(first - WAVE_EVERY, t));

  let forward = normalize(LOOK - EYE);
  let right = normalize(cross(forward, vec3f(0.0, 1.0, 0.0)));
  let up = cross(right, forward);
  let uv = (position.xy - vec2f(960.0, 540.0)) / 540.0 * vec2f(1.0, -1.0);
  let ray = normalize(forward + TAN_FOV * (uv.x * right + uv.y * up));

  // The ray ends at the sea, found by going to the height of the water where it was a few times.
  var seaT = EYE.y / -ray.y;
  for (var n = 0u; n < SURFACE_STEPS; n++) {
    let p = EYE + ray * seaT;
    seaT = (EYE.y - seaHeight(p.xz, waves)) / -ray.y;
  }
  let seaPoint = EYE + ray * seaT;
  let height = seaHeight(seaPoint.xz, waves);
  let px = PIXEL * seaT;
  let light = clamp((height - LIGHT_FROM) / max(fwidth(height), 1e-5) + 0.5, 0.0, 1.0);
  var c = mix(SEA, SEA_LIGHT, light);
  var foam = 0.0;
  if (foamAt(seaPoint.xz, waves) > FOAM_FROM) {
    foam = bubbles(seaPoint.xz, waves, px);
  }

  // The nearest block the ray goes into, the one it comes closest to above the water in pixels for
  // the edges, with the normals where they are, and how far the end of the ray is out of the
  // blocks.
  var nearest = MISS;
  var hitBlock = 0u;
  var hitNormal = vec3f(0.0);
  var thickness = 0.0;
  var closest = MISS;
  var closeBlock = 0u;
  var closeNormal = vec3f(0.0);
  var ringGap = MISS;
  for (var i = 0u; i < BLOCKS; i++) {
    let moves = params.moves[i];
    let lean = moves.yz;
    let reach = reachOf(abs(moves.x), length(lean));
    let oc = EYE - vec3f(BLOCK_XZ[i].x, MIDDLE_Y, BLOCK_XZ[i].y);
    let along = dot(oc, ray);
    if (along * along - dot(oc, oc) + reach * reach <= 0.0) {
      continue;
    }

    // The ray and the end of it in the space of the block before it is squashed down and leaned
    // about its bottom, with the distances along the ray scaled by scale.
    let a = 1.0 / (1.0 + 0.5 * moves.x);
    let b = 1.0 / (1.0 - moves.x);
    let rise = oc.y + MIDDLE_Y - BOTTOM_Y;
    let o = vec3f(oc.x - lean.x * rise, 0.0, oc.z - lean.y * rise) * a +
      vec3f(0.0, BOTTOM_Y - MIDDLE_Y + rise * b, 0.0);
    let way = vec3f(ray.x - lean.x * ray.y, 0.0, ray.z - lean.y * ray.y) * a +
      vec3f(0.0, ray.y * b, 0.0);
    let scale = length(way);
    let d = way / scale;
    let sea = seaT * scale;
    let end = o + way * seaT;

    var nears = vec4f(MISS);
    var fars = vec4f(-MISS);
    var near = MISS;
    var normal = vec3f(0.0);
    for (var k = 0u; k < 4u; k++) {
      let leg = LEG_ENDS[i * 4u + k];
      let toLeg = o - 0.5 * leg;
      let legAlong = dot(toLeg, d);
      let legReach = 0.5 * LEG + HUB + MARGIN;
      if (legAlong * legAlong - dot(toLeg, toLeg) + legReach * legReach <= 0.0) {
        continue;
      }
      let span = roundCone(o, d, leg);
      nears[k] = span.near;
      fars[k] = span.far;
      if (span.near < near) {
        near = span.near;
        normal = span.normal;
      }
      ringGap = min(ringGap, outOfCone(end, leg).w);
      if (span.near < sea) {
        continue;
      }
      // Where the ray comes closest to the axis of the leg, up to the sea.
      let bd = dot(leg, d);
      let s = clamp((dot(leg, o) - dot(d, o) * bd) / max(dot(leg, leg) - bd * bd, 1e-6), 0.0, 1.0);
      let at = clamp(s * bd - dot(d, o), 0.0, sea);
      let out = outOfCone(o + at * d, leg);
      let ratio = out.w / (PIXEL * at / scale);
      if (ratio < closest) {
        closest = ratio;
        closeBlock = i;
        closeNormal = vec3f(a * out.x, b * out.y - a * dot(lean, out.xz), a * out.z);
      }
    }
    if (near < MISS && near / scale < nearest) {
      nearest = near / scale;
      hitBlock = i;
      hitNormal = vec3f(a * normal.x, b * normal.y - a * dot(lean, normal.xz), a * normal.z);
      thickness = unionLength(nears, fars, select(MISS, sea, near < sea)) / scale;
    }
  }

  // The blocks under the water are seen through it, under the foam.
  if (nearest >= seaT && nearest < MISS) {
    c = mix(GUMMY_MIDS[BLOCK_COLORS[hitBlock]], c, UNDER_WATER);
  }
  c = mix(c, FOAM, foam);
  let ring = RING + RING_RISE * height / HEIGHT;
  c = mix(c, FOAM, clamp((ring - ringGap) / px + 0.5, 0.0, 1.0));

  let hit = nearest < seaT;
  let cover = select(clamp(0.5 - closest, 0.0, 1.0), 1.0, hit);
  if (cover <= 0.0) {
    return vec4f(c, 1.0);
  }
  let i = select(closeBlock, hitBlock, hit);
  let normal = normalize(select(closeNormal, hitNormal, hit));

  let color = BLOCK_COLORS[i];
  let depth = clamp(select(0.0, thickness, hit) / THICK, 0.0, 1.0);
  var gummy = select(
    select(GUMMY_DEEPS[color], GUMMY_MIDS[color], depth < 0.66),
    GUMMY_LIGHTS[color],
    depth < 0.33,
  );
  let toLight = normalize(LIGHT);
  let diffuse = dot(normal, toLight);
  gummy *= select(select(0.78, 0.9, diffuse > 0.1), 1.0, diffuse > 0.6);
  gummy = mix(gummy, GUMMY_LIGHTS[color], select(0.0, 0.5, dot(normal, -ray) < RIM));
  let shine = dot(normal, normalize(toLight - ray));
  gummy = select(gummy, WHITE, shine > SHINE);

  let seeThrough = SEE_THROUGH * (1.0 - depth);
  gummy = mix(gummy, c * GUMMY_MIDS[color], seeThrough);
  return vec4f(mix(c, gummy, cover), 1.0);
}
`;

/**
 * Pink and mint gummy wave-breaking blocks standing in a blue sea, seen from above at a slant, with
 * their lower parts seen through the water. A wave comes in every two beats from a different way
 * and goes across the sea in four beats, passing the middle on a beat. It raises the water at its
 * crest and leaves round bubbles of foam behind it, which shrink away one by one. The fourth wave
 * is larger. The blocks squash and jiggle as the crests reach them, with rings of foam where they
 * come out of the water. Over the last four beats of the loop a wave comes from the far side,
 * covers the sea with foam and shakes the blocks hard. The macro is how soft the blocks are, which
 * is how much they squash and how slowly and long they jiggle.
 */
export const gummyBlocks: VideoProgram = {
  id: "gummy-blocks",
  name: "gummyBlocks",
  loopBeats: LOOP_BEATS,
  create: async ({ device, target }) => {
    const module = device.createShaderModule({
      code: `${FULLSCREEN_VERTEX_WGSL}\n${GUMMY_BLOCKS_WGSL}`,
    });
    const pipeline = await device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module },
      fragment: { module, targets: [{ format: target.format }] },
    });
    const paramsData = new Float32Array(4 + 4 * BLOCKS.length);
    const paramsBuffer = device.createBuffer({
      size: paramsData.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    // The moves of the blocks are the same for every pixel, so they are worked out here once a
    // frame and passed in the params, which fullscreenShaderProgram does not allow.
    const writeMoves = (t: number, macro: number): void => {
      const squashBy = mix(SQUASHES[0], SQUASHES[1], macro);
      const shakeBy = mix(SHAKES[0], SHAKES[1], macro);
      const cycles = mix(JIGGLE_CYCLES[0], JIGGLE_CYCLES[1], macro);
      const decay = mix(JIGGLE_DECAYS[0], JIGGLE_DECAYS[1], macro);
      const first = WAVE_EVERY * Math.floor(t / WAVE_EVERY);
      for (const [i, block] of BLOCKS.entries()) {
        let squash = 0;
        let leanX = 0;
        let leanZ = 0;
        for (let k = 0; k < 3; k++) {
          const start = first - WAVE_EVERY * k;
          const index = Math.floor(
            (start - LOOP_BEATS * Math.floor(start / LOOP_BEATS)) / WAVE_EVERY,
          );
          const wave = WAVES[index];
          if (wave === undefined) {
            continue;
          }
          // The same as ahead in the shader.
          const front = WAVE_FROM * ((2 * (t - start)) / WAVE_BEATS - 1);
          const across = wave.wayX * block.z - wave.wayZ * block.x;
          const ahead =
            wave.wayX * block.x
            + wave.wayZ * block.z
            - front
            + CREST_WAVE * Math.sin(0.8 * across + 1.7 * index);
          const since = (-ahead / (2 * WAVE_FROM)) * WAVE_BEATS;
          if (since < 0 || since > JIGGLE_BEATS) {
            continue;
          }
          const by = index === LAST_WAVE ? shakeBy : squashBy * wave.size;
          squash += by * jiggle(since, cycles, decay);
          const lean = LEAN * by * jiggle(since - LEAN_LAG, cycles, decay);
          leanX += wave.wayX * lean;
          leanZ += wave.wayZ * lean;
        }
        paramsData[4 + 4 * i] = squash;
        paramsData[4 + 4 * i + 1] = leanX;
        paramsData[4 + 4 * i + 2] = leanZ;
      }
    };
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
        writeMoves(t, macro);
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
