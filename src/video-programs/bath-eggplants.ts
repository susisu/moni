import { FULLSCREEN_VERTEX_WGSL } from "../gpu.ts";
import type { VideoProgram } from "../video-program.ts";

const LOOP_BEATS = 16;

const TAU = 2 * Math.PI;

// Each eggplant is a body from its bottom back behind its middle to a joint front ahead of it, and
// a neck from there, bent by bend toward its left or right. They are round cones of radius bottomR
// at the bottom, jointR at the joint and topR at the top. Each takes the shape of PINEAPPLE as the
// macro goes from its morphFrom to MORPH_SPAN more. They float with their middles at FLOAT_Y, going
// around a small loop ORBIT wide over the loop and turning by up to YAW_SWAY, and bob by BOB every
// BOB_BEATS.
const EGGPLANT = {
  back: 0.95,
  front: 0.4,
  neck: 0.8,
  bend: 0.5,
  bottomR: 0.62,
  jointR: 0.5,
  topR: 0.3,
};
const PINEAPPLE = {
  back: 0.55,
  front: -0.25,
  neck: 0.65,
  bend: 0,
  bottomR: 0.7,
  jointR: 0.78,
  topR: 0.62,
};
const MORPH_SPAN = 0.4;
const FLOAT_Y = 0.1;
const ORBIT = 0.5;
const YAW_SWAY = 0.3;
const BOB = 0.05;
const BOB_BEATS = 4;
const EGGPLANTS = [
  { x: -6.6, z: -3.6, yaw: 0.4, morphFrom: 0.3 },
  { x: -1.6, z: -4.4, yaw: 2.6, morphFrom: 0.15 },
  { x: 3.6, z: -3.8, yaw: 1.1, morphFrom: 0.5 },
  { x: 8.2, z: -2.8, yaw: 2.0, morphFrom: 0.6 },
  { x: -7.8, z: 0.9, yaw: 1.6, morphFrom: 0.4 },
  { x: -2.8, z: 0.4, yaw: 0.2, morphFrom: 0 },
  { x: 6.0, z: 1.4, yaw: 2.9, morphFrom: 0.25 },
  { x: 0.2, z: 3.4, yaw: 0.9, morphFrom: 0.1 },
];

// The leaves of the pineapple in rings from the outside in, each leaf going from LEAF_BASE out from
// the top of the pineapple through a bend to a tip, given as how far out and up along its axis.
// Each leaf has its points and a ball around them, as its middle and how far it goes from there.
const LEAF_BASE = 0.08;
const LEAF_RINGS = [
  { count: 6, turn: 0, bend: { out: 0.35, up: 0.2 }, tip: { out: 0.75, up: 0.25 } },
  { count: 6, turn: 0.5, bend: { out: 0.25, up: 0.45 }, tip: { out: 0.55, up: 0.85 } },
  { count: 4, turn: 0.25, bend: { out: 0.1, up: 0.55 }, tip: { out: 0.2, up: 1.15 } },
];
const LEAVES = LEAF_RINGS.flatMap(({ count, turn, bend, tip }) =>
  Array.from({ length: count }, (_, k) => {
    const angle = (TAU * (k + turn)) / count;
    const at = (out: number, up: number): number[] => [
      out * Math.cos(angle),
      up,
      out * Math.sin(angle),
    ];
    const points = [{ out: LEAF_BASE, up: 0 }, bend, tip];
    const outs = points.map((point) => point.out);
    const ups = points.map((point) => point.up);
    const middle = {
      out: (Math.min(...outs) + Math.max(...outs)) / 2,
      up: (Math.min(...ups) + Math.max(...ups)) / 2,
    };
    const reach = Math.max(
      ...points.map((point) => Math.hypot(point.out - middle.out, point.up - middle.up)),
    );
    return {
      points: points.map((point) => at(point.out, point.up)),
      ball: [...at(middle.out, middle.up), reach],
    };
  }),
);

// How far the leaves go from the top of the pineapple.
const LEAF_REACH = Math.max(
  ...LEAVES.flatMap((leaf) => leaf.points).map((point) => Math.hypot(...point)),
);

// How far the surface of an eggplant goes from its middle, without the stem, and how far the end of
// the pineapple does from its middle.
const EGGPLANT_HALF = (EGGPLANT.back + EGGPLANT.front + EGGPLANT.neck) / 2 + EGGPLANT.bottomR;
const PINEAPPLE_HALF = (PINEAPPLE.back + PINEAPPLE.front + PINEAPPLE.neck) / 2 + PINEAPPLE.topR;

function wgslVec3(v: readonly number[]): string {
  return `vec3f(${v.map((x) => x.toFixed(4)).join(", ")})`;
}

const BATH_EGGPLANTS_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const EGGPLANT_LIGHT = vec3f(0.58, 0.34, 0.68);
const EGGPLANT_MID = vec3f(0.4, 0.18, 0.5);
const EGGPLANT_DEEP = vec3f(0.25, 0.09, 0.33);
const GLOSS = vec3f(0.86, 0.76, 0.92);
const CALYX_LIGHT = vec3f(0.5, 0.66, 0.32);
const CALYX_MID = vec3f(0.3, 0.48, 0.22);
const CALYX_DEEP = vec3f(0.17, 0.32, 0.15);
const PINEAPPLE_LIGHT = vec3f(0.98, 0.82, 0.36);
const PINEAPPLE_MID = vec3f(0.9, 0.64, 0.2);
const PINEAPPLE_LINE = vec3f(0.62, 0.4, 0.12);
const WATER = vec3f(1.0, 0.96, 0.97);
const RIPPLE = vec3f(0.9, 0.9, 0.9);
const WHITE = vec3f(1.0, 1.0, 1.0);

const LOOP_BEATS = ${LOOP_BEATS}.0;

// The camera looks at LOOK from EYE, with a vertical field of view of 2 * atan(TAN_FOV).
const EYE = vec3f(0.0, 12.0, 6.5);
const LOOK = vec3f(0.0, 0.0, 0.3);
const TAN_FOV = 0.42;
const PIXEL = TAN_FOV / 540.0;

// The water is flat at y = 0 over the floor of the bath DEPTH under it. Things under the water are
// seen through it by up to SEE_UNDER, fading out by VANISH deep.
const DEPTH = 4.0;
const SEE_UNDER = 0.6;
const VANISH = 1.2;

// The stems of the eggplants are STEM long from radius STEM_R0 to STEM_R1, shorter as they take the
// shape of the pineapple. The calyx covers the neck from CALYX_FROM of the way along it, and its
// five sepals from CALYX_LOBE less. As the eggplant takes the shape of the pineapple, the calyx
// draws back to the end of the neck.
const STEM = 0.35;
const STEM_R0 = 0.1;
const STEM_R1 = 0.07;
const CALYX_FROM = 0.9;
const CALYX_LOBE = 0.45;
const EGGPLANT_REACH = max(
  ${EGGPLANT_HALF.toFixed(4)} + STEM,
  ${PINEAPPLE_HALF.toFixed(4)} + LEAF_REACH,
);

// As an eggplant takes the shape of the pineapple by its morph, LEAVES grow from CROWN of the way
// from the top of its body to its end, of radii LEAF_RADII at their bases, bends and tips, and its
// skin turns into a grid of PINEAPPLE_GRID diamonds around and PINEAPPLE_ROWS along a unit length,
// one by one at random. Each diamond bulges by PINEAPPLE_BULGE.
const LEAVES = array(${LEAVES.map(
  (leaf) => `array(${leaf.points.map((point) => wgslVec3(point)).join(", ")})`,
).join(", ")});
const CROWN = 0.85;
const LEAF_RADII = array<f32, 3>(0.12, 0.08, 0.015);
const LEAF_REACH = ${LEAF_REACH.toFixed(4)} + LEAF_RADII[0];
const LEAF_BALLS = array(${LEAVES.map(
  (leaf) => `vec4f(${leaf.ball.map((x) => x.toFixed(4)).join(", ")})`,
).join(", ")});
const PINEAPPLE_GRID = 8.0;
const PINEAPPLE_ROWS = 4.0;
const PINEAPPLE_BULGE = 2.5;

// The light comes from LIGHT. The water has a white ring RING wide around the eggplants, and
// ripples RIPPLE_GAP apart and RIPPLE_WIDTH thick around them out to RIPPLE_REACH, going out by
// RIPPLE_SPEED a beat.
const LIGHT = vec3f(-0.25, 0.92, -0.3);
const RING = 0.07;
const RIPPLE_GAP = 0.5;
const RIPPLE_WIDTH = 0.04;
const RIPPLE_REACH = 1.6;
const RIPPLE_SPEED = 0.25;

// Things shine white where the cosine of the light is over SHINE, and a bit lighter over GLOSSY.
const SHINE = 0.985;
const GLOSSY = 0.94;

const MARGIN = 0.3;
// Far beyond anything, for where a ray misses.
const MISS = 1e6;

const EGGPLANT = 0u;
const STEM_PART = 1u;
const LEAF = 2u;

// The bottom, the joint and the top of the body of an eggplant in xyz with its radii there in w,
// the way its neck bends in xyz, and how far it has taken the shape of the pineapple in w.
struct Eggplant {
  bottom: vec4f,
  joint: vec4f,
  top: vec4f,
  bend: vec4f,
}

struct Params {
  t: f32,
  eggplants: array<Eggplant, ${EGGPLANTS.length}>,
}

@group(0) @binding(0) var<uniform> params: Params;

// Where the ray from o along the unit d goes into the round cone from a with radius ra to b with
// radius rb in x, and the normal there in yzw. It misses if x is MISS.
fn roundCone(o: vec3f, d: vec3f, a: vec3f, b: vec3f, ra: f32, rb: f32) -> vec4f {
  let ba = b - a;
  let oa = o - a;
  let ob = o - b;
  let rr = ra - rb;
  let m0 = dot(ba, ba);
  let m1 = dot(ba, oa);
  let m2 = dot(ba, d);
  let m3 = dot(d, oa);
  let m5 = dot(oa, oa);
  let m6 = dot(ob, d);
  let m7 = dot(ob, ob);
  let d2 = m0 - rr * rr;
  let k2 = d2 - m2 * m2;
  let k1 = d2 * m3 - m1 * m2 + m2 * rr * ra;
  let k0 = d2 * m5 - m1 * m1 + 2.0 * m1 * rr * ra - m0 * ra * ra;
  let h = k1 * k1 - k0 * k2;
  if (h < 0.0) {
    return vec4f(MISS, 0.0, 0.0, 0.0);
  }
  let side = (-sqrt(h) - k1) / k2;
  let y = m1 - ra * rr + side * m2;
  if (y > 0.0 && y < d2) {
    return vec4f(side, normalize(d2 * (oa + side * d) - ba * y));
  }
  // The round ends.
  var hit = vec4f(MISS, 0.0, 0.0, 0.0);
  let h1 = m3 * m3 - m5 + ra * ra;
  if (h1 > 0.0) {
    let s = -m3 - sqrt(h1);
    hit = vec4f(s, (oa + s * d) / ra);
  }
  let h2 = m6 * m6 - m7 + rb * rb;
  if (h2 > 0.0) {
    let s = -m6 - sqrt(h2);
    if (s < hit.x) {
      hit = vec4f(s, (ob + s * d) / rb);
    }
  }
  return hit;
}

// How far p is out of the round cone from a with radius ra to b with radius rb.
fn roundConeOut(p: vec3f, a: vec3f, b: vec3f, ra: f32, rb: f32) -> f32 {
  let ba = b - a;
  let l2 = dot(ba, ba);
  let rr = ra - rb;
  let a2 = l2 - rr * rr;
  let il2 = 1.0 / l2;
  let pa = p - a;
  let y = dot(pa, ba);
  let z = y - l2;
  let xv = pa * l2 - ba * y;
  let x2 = dot(xv, xv);
  let y2 = y * y * l2;
  let z2 = z * z * l2;
  let k = sign(rr) * rr * rr * x2;
  if (sign(z) * a2 * z2 > k) {
    return sqrt(x2 + z2) * il2 - rb;
  }
  if (sign(y) * a2 * y2 < k) {
    return sqrt(x2 + y2) * il2 - ra;
  }
  return (sqrt(x2 * a2 * il2) + y * rr) * il2 - ra;
}

// Where along the ray from o along the unit d it comes closest to the segment from a to b, in x,
// and how far along the segment that is, in y.
fn closestTo(o: vec3f, d: vec3f, a: vec3f, b: vec3f) -> vec2f {
  let ba = b - a;
  let oa = o - a;
  let bd = dot(ba, d);
  let s = clamp((dot(ba, oa) - dot(d, oa) * bd) / max(dot(ba, ba) - bd * bd, 1e-6), 0.0, 1.0);
  return vec2f(max(dot(a + s * ba - o, d), 0.0), s);
}

fn hash(n: u32) -> u32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (x >> 22u) ^ x;
}

fn stemOf(e: Eggplant) -> array<vec3f, 2> {
  let way = normalize(e.top.xyz - e.joint.xyz);
  let stem = STEM * (1.0 - e.bend.w);
  return array(e.top.xyz + way * 0.5 * e.top.w, e.top.xyz + way * (e.top.w + stem));
}

// How far p is out of eggplant e.
fn eggplantOut(p: vec3f, e: Eggplant) -> f32 {
  let stem = stemOf(e);
  return min(
    min(
      roundConeOut(p, e.bottom.xyz, e.joint.xyz, e.bottom.w, e.joint.w),
      roundConeOut(p, e.joint.xyz, e.top.xyz, e.joint.w, e.top.w),
    ),
    roundConeOut(p, stem[0], stem[1], STEM_R0, STEM_R1),
  );
}

fn tone(light: vec3f, mid: vec3f, deep: vec3f, normal: vec3f) -> vec3f {
  let lit = dot(normal, LIGHT);
  return select(select(deep, mid, lit > 0.15), light, lit > 0.6);
}

fn shade(part: u32, index: u32, p: vec3f, normal: vec3f, ray: vec3f) -> vec3f {
  let gloss = dot(normal, normalize(LIGHT - ray));
  if (part == EGGPLANT) {
    let e = params.eggplants[index];
    let neck = e.top.xyz - e.joint.xyz;
    let along = dot(p - e.joint.xyz, neck) / dot(neck, neck);
    let way = normalize(neck);
    let side = normalize(e.bend.xyz - way * dot(e.bend.xyz, way));
    let round = p - e.joint.xyz - neck * along;
    let angle = atan2(dot(round, cross(way, side)), dot(round, side));
    let lobe = pow(0.5 + 0.5 * cos(5.0 * angle), 1.5);
    let end = 1.0 + e.top.w / length(neck);
    if (along > mix(CALYX_FROM - CALYX_LOBE * lobe, end, e.bend.w)) {
      return tone(CALYX_LIGHT, CALYX_MID, CALYX_DEEP, normal);
    }
    if (e.bend.w > 0.0) {
      let axis = normalize(e.top.xyz - e.bottom.xyz);
      let flat = normalize(e.bend.xyz - axis * dot(e.bend.xyz, axis));
      let rel = p - e.bottom.xyz;
      let rows = dot(rel, axis) * PINEAPPLE_ROWS;
      let ring = rel - axis * dot(rel, axis);
      let around = atan2(dot(ring, cross(axis, flat)), dot(ring, flat)) / TAU * PINEAPPLE_GRID;
      let grid = vec2f(around + rows, around - rows);
      let cell = vec2i(floor(grid));
      let key = vec2i(cell.x - cell.y, ((cell.x + cell.y) % 16 + 16) % 16);
      let seed = (bitcast<u32>(key.x) * 73856093u) ^ (bitcast<u32>(key.y) * 19349663u) ^ index;
      let random = f32(hash(seed) & 0xffffu) / 65536.0;
      if (random < e.bend.w) {
        let u = fract(grid.x);
        let v = fract(grid.y);
        let line = min(min(u, 1.0 - u), min(v, 1.0 - v));
        let turn = cross(axis, normal);
        let aroundWay = turn / max(length(turn), 1e-4);
        let alongWay = cross(normal, aroundWay);
        let off = vec2f(u + v - 1.0, u - v) * 0.5;
        let bulge = normalize(normal + PINEAPPLE_BULGE * (off.x * aroundWay + off.y * alongWay));
        let c = tone(PINEAPPLE_LIGHT, PINEAPPLE_MID, PINEAPPLE_LINE, bulge);
        return select(c, PINEAPPLE_LINE, line < 0.06);
      }
    }
    var c = tone(EGGPLANT_LIGHT, EGGPLANT_MID, EGGPLANT_DEEP, normal);
    c = select(c, GLOSS, gloss > GLOSSY);
    return select(c, WHITE, gloss > SHINE);
  }
  if (part == STEM_PART) {
    return tone(CALYX_MID, CALYX_DEEP, CALYX_DEEP, normal);
  }
  return tone(CALYX_LIGHT, CALYX_MID, CALYX_DEEP, normal);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let t = params.t;

  let forward = normalize(LOOK - EYE);
  let right = normalize(cross(forward, vec3f(0.0, 1.0, 0.0)));
  let up = cross(right, forward);
  let uv = (position.xy - vec2f(960.0, 540.0)) / 540.0 * vec2f(1.0, -1.0);
  let ray = normalize(forward + TAN_FOV * (uv.x * right + uv.y * up));

  let waterT = EYE.y / -ray.y;
  let water = EYE + ray * waterT;
  let floorT = (EYE.y + DEPTH) / -ray.y;
  let px = PIXEL * waterT;

  // The nearest thing the ray goes into, the one it comes closest to above the water in pixels for
  // the edges, and how far the water where the ray goes into it is out of things.
  var nearest = MISS;
  var hitPart = 0u;
  var hitIndex = 0u;
  var hitNormal = vec3f(0.0);
  var closest = MISS;
  var closePart = 0u;
  var closeIndex = 0u;
  var closePoint = vec3f(0.0);
  var closeNormal = vec3f(0.0);
  var gap = MISS;
  for (var i = 0u; i < ${EGGPLANTS.length}u; i++) {
    let e = params.eggplants[i];
    let middle = 0.5 * (e.bottom.xyz + e.top.xyz);
    if (distance(water, middle) < EGGPLANT_REACH + RIPPLE_REACH) {
      gap = min(gap, eggplantOut(water, e));
    }
    let oc = EYE - middle;
    let along = dot(oc, ray);
    let reach = EGGPLANT_REACH + MARGIN;
    if (along * along - dot(oc, oc) + reach * reach <= 0.0) {
      continue;
    }
    let stem = stemOf(e);
    var cones = array(
      array(e.bottom.xyz, e.joint.xyz),
      array(e.joint.xyz, e.top.xyz),
      array(stem[0], stem[1]),
    );
    var radii = array(
      vec2f(e.bottom.w, e.joint.w),
      vec2f(e.joint.w, e.top.w),
      vec2f(STEM_R0, STEM_R1),
    );
    for (var k = 0u; k < 3u; k++) {
      let a = cones[k][0];
      let b = cones[k][1];
      // Skip the cone if the ray passes out of a ball around it, wider by a pixel for the edge.
      let ballAt = 0.5 * (a + b) - EYE;
      let ballAlong = dot(ballAt, ray);
      let ballReach = 0.5 * distance(a, b) + max(radii[k].x, radii[k].y) + px;
      if (ballAlong * ballAlong - dot(ballAt, ballAt) + ballReach * ballReach <= 0.0) {
        continue;
      }
      let hit = roundCone(EYE, ray, a, b, radii[k].x, radii[k].y);
      if (hit.x < nearest) {
        nearest = hit.x;
        hitPart = select(EGGPLANT, STEM_PART, k == 2u);
        hitIndex = i;
        hitNormal = hit.yzw;
      }
      let at = closestTo(EYE, ray, a, b);
      let s = min(at.x, waterT);
      let p = EYE + ray * s;
      let ratio = roundConeOut(p, a, b, radii[k].x, radii[k].y) / (PIXEL * s);
      if (ratio < closest) {
        closest = ratio;
        closePart = select(EGGPLANT, STEM_PART, k == 2u);
        closeIndex = i;
        closePoint = p;
        closeNormal = normalize(p - mix(a, b, at.y));
      }
    }
    if (e.bend.w <= 0.0) {
      continue;
    }
    let way = normalize(e.top.xyz - e.joint.xyz);
    let flat = normalize(e.bend.xyz - way * dot(e.bend.xyz, way));
    let crown = e.top.xyz + way * CROWN * e.top.w;
    let around = EYE - crown;
    let toward = dot(around, ray);
    let leafReach = LEAF_REACH * e.bend.w + px;
    if (toward * toward - dot(around, around) + leafReach * leafReach <= 0.0) {
      continue;
    }
    let across = cross(way, flat);
    for (var k = 0u; k < ${LEAVES.length}u; k++) {
      let ball = LEAF_BALLS[k];
      let ballAt = crown + e.bend.w * (ball.x * flat + ball.y * way + ball.z * across) - EYE;
      let ballAlong = dot(ballAt, ray);
      let ballReach = (ball.w + LEAF_RADII[0]) * e.bend.w + px;
      if (ballAlong * ballAlong - dot(ballAt, ballAt) + ballReach * ballReach <= 0.0) {
        continue;
      }
      var leaf = LEAVES[k];
      for (var j = 0u; j < 2u; j++) {
        let start = leaf[j];
        let end = leaf[j + 1u];
        let a = crown + e.bend.w * (start.x * flat + start.y * way + start.z * across);
        let b = crown + e.bend.w * (end.x * flat + end.y * way + end.z * across);
        let ra = LEAF_RADII[j] * e.bend.w;
        let rb = LEAF_RADII[j + 1u] * e.bend.w;
        let at = closestTo(EYE, ray, a, b);
        let s = min(at.x, waterT);
        // Most rays pass far from most leaves, and those need neither the hit nor the edge.
        if (distance(EYE + ray * at.x, mix(a, b, at.y)) > max(ra, rb) + PIXEL * s) {
          continue;
        }
        let hit = roundCone(EYE, ray, a, b, ra, rb);
        if (hit.x < nearest) {
          nearest = hit.x;
          hitPart = LEAF;
          hitIndex = i;
          hitNormal = hit.yzw;
        }
        let p = EYE + ray * s;
        let ratio = roundConeOut(p, a, b, ra, rb) / (PIXEL * s);
        if (ratio < closest) {
          closest = ratio;
          closePart = LEAF;
          closeIndex = i;
          closePoint = p;
          closeNormal = normalize(p - mix(a, b, at.y));
        }
      }
    }
  }

  // What is under the water, seen through it.
  var c = WATER;
  if (nearest >= waterT && nearest < floorT) {
    let p = EYE + ray * nearest;
    let see = SEE_UNDER * (1.0 - smoothstep(0.0, VANISH, -p.y));
    c = mix(WATER, shade(hitPart, hitIndex, p, hitNormal, ray), see);
  }

  // The rings and the ripples on the water.
  let inRing = clamp((RING - gap) / px + 0.5, 0.0, 1.0);
  let ringCover = inRing * clamp((gap + 0.02) / px + 0.5, 0.0, 1.0);
  let wave = (gap - RIPPLE_SPEED * t) / RIPPLE_GAP;
  let fromRipple = min(fract(wave), 1.0 - fract(wave)) * RIPPLE_GAP;
  let fade = 1.0 - smoothstep(0.3, RIPPLE_REACH, gap);
  let rippleCover = clamp((0.5 * RIPPLE_WIDTH - fromRipple) / px + 0.5, 0.0, 1.0) * fade;
  c = mix(c, RIPPLE, select(rippleCover, 0.0, gap < RING));
  c = mix(c, WHITE, ringCover);

  let hit = nearest < waterT;
  let cover = select(clamp(0.5 - closest, 0.0, 1.0), 1.0, hit);
  if (cover <= 0.0) {
    return vec4f(c, 1.0);
  }
  let thing = select(
    shade(closePart, closeIndex, closePoint, closeNormal, ray),
    shade(hitPart, hitIndex, EYE + ray * nearest, hitNormal, ray),
    hit,
  );
  return vec4f(mix(c, thing, cover), 1.0);
}
`;

/**
 * Glossy eggplants floating in a white bath, seen from above at a slant, with ripples around them.
 * They drift and bob. The macro turns them into pineapples bit by bit, each from its own point and
 * all of them by 1: each rounds out, its skin turns into yellow diamonds one by one, and its calyx
 * draws back as leaves grow.
 */
export const bathEggplants: VideoProgram = {
  id: "bath-eggplants",
  name: "bathEggplants",
  loopBeats: LOOP_BEATS,
  create: async ({ device, target }) => {
    const module = device.createShaderModule({
      code: `${FULLSCREEN_VERTEX_WGSL}\n${BATH_EGGPLANTS_WGSL}`,
    });
    const pipeline = await device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module },
      fragment: { module, targets: [{ format: target.format }] },
    });
    const paramsData = new Float32Array(4 + 16 * EGGPLANTS.length);
    const paramsBuffer = device.createBuffer({
      size: paramsData.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    // Where the eggplants are and their shapes are the same for every pixel, so they are worked
    // out here once a frame and passed in the params, which fullscreenShaderProgram does not allow.
    const writeParams = (t: number, macro: number): void => {
      paramsData[0] = t;
      const phase = (TAU * t) / LOOP_BEATS;
      for (const [i, eggplant] of EGGPLANTS.entries()) {
        const morph = Math.min(Math.max((macro - eggplant.morphFrom) / MORPH_SPAN, 0), 1);
        const shape = (key: keyof typeof EGGPLANT): number =>
          EGGPLANT[key] + (PINEAPPLE[key] - EGGPLANT[key]) * morph;
        const side = i % 2 === 0 ? 1 : -1;
        const yaw = eggplant.yaw + YAW_SWAY * Math.sin(phase + 2.3 * i);
        const x = eggplant.x + ORBIT * Math.cos(phase + 1.7 * i);
        const y = FLOAT_Y + BOB * Math.sin((TAU * t) / BOB_BEATS + i);
        const z = eggplant.z + 0.7 * ORBIT * Math.sin(phase + 1.7 * i);
        const wayX = Math.cos(yaw);
        const wayZ = Math.sin(yaw);
        const bendX = -wayZ * side;
        const bendZ = wayX * side;
        const jointX = x + wayX * shape("front");
        const jointZ = z + wayZ * shape("front");
        const bend = shape("bend");
        const neckX = (wayX * Math.cos(bend) + bendX * Math.sin(bend)) * shape("neck");
        const neckZ = (wayZ * Math.cos(bend) + bendZ * Math.sin(bend)) * shape("neck");
        paramsData.set(
          [
            [x - wayX * shape("back"), y, z - wayZ * shape("back"), shape("bottomR")],
            [jointX, y, jointZ, shape("jointR")],
            [jointX + neckX, y, jointZ + neckZ, shape("topR")],
            [bendX, 0, bendZ, morph],
          ].flat(),
          4 + 16 * i,
        );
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
        writeParams(t, macro);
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
