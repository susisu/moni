import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const LOOP_BEATS = 16;

const BLACK_HOLE_WGSL = /* wgsl */ `
const PI = 3.14159265;
const TAU = 6.28318531;

const SPACE = vec3f(0.11, 0.09, 0.22);
const HOLE = vec3f(0.0, 0.0, 0.0);
const YELLOW = vec3f(1.0, 0.95, 0.76);
const PINK = vec3f(1.0, 0.71, 0.84);
const LAVENDER = vec3f(0.75, 0.68, 0.98);
const WHITE = vec3f(1.0, 1.0, 1.0);
const PALETTE = array(YELLOW, PINK, LAVENDER, WHITE);

const LOOP_BEATS = ${LOOP_BEATS}.0;
const CENTER = vec2f(960.0, 540.0);

// The hole bends light like a point mass whose Einstein radius is EINSTEIN px, and is a disc of
// HOLE_RADIUS of it with a thin ring of light of RING px around it. It grows by GROWTH for each
// star it swallows.
const EINSTEIN = 175.0;
const HOLE_RADIUS = 0.88;
const RING = 3.0;
const GROWTH = 0.02;

// The disc lies in a plane seen from above it by TILT radians, and turned on the screen by ROLL
// radians. Its bands are between the radii in EINSTEIN, of which the boundaries but the innermost
// go around in waves, each BOUNDARY_TURNS times in the loop.
const TILT = 0.12;
const ROLL = -0.18;
const DISC_RADII = array(1.35, 1.8, 2.4, 3.2);
const DISC_WAVE = 0.015;
const BOUNDARY_TURNS = array(0.0, 2.0, 1.0, 1.0);
const BANDS = array(YELLOW, PINK, LAVENDER);

// The stars are in layers of cells of STAR_CELLS px, the farther ones first. Each cell has a star
// by the chance of its layer, of up to the radius of its layer. The stars go around in a circle of
// STAR_DRIFT px once in the loop.
const STAR_CELLS = array(80.0, 140.0, 220.0);
const STAR_RADII = array(2.5, 4.5, 7.0);
const STAR_CHANCES = array(0.5, 0.4, 0.3);
const STAR_DRIFT = 160.0;

// At each beat before BURP_AT, the hole swallows a white star of FOOD_RADIUS px that has come in
// from off the screen in FOOD_BEATS, so that two of them are on their way at a time. Each starts
// FOOD_START px off the center in one of FOOD_ANGLES by turns, turned at random by up to
// FOOD_JITTER radians, speeds up as it curves in by a random angle between FOOD_CURLS radians, and
// goes into the hole to FOOD_END of its radius. It stretches along its way by up to FOOD_STRETCH
// times as it nears the hole. Up to FOOD_MORE more stars come with it by the macro, one by one
// growing to their size as the macro goes up, from the other FOOD_ANGLES.
const FOOD_RADIUS = 44.0;
const FOOD_BEATS = 2.0;
const FOOD_START = 1200.0;
const FOOD_ANGLES = array(-0.22 * PI, 0.78 * PI, -0.78 * PI, 0.22 * PI);
const FOOD_JITTER = 0.45;
const FOOD_CURLS = vec2f(0.2, 1.2);
const FOOD_END = 0.8;
const FOOD_STRETCH = 2.0;
const FOOD_MORE = 3u;

// At each swallow, the hole wobbles by up to GULP of its radius and the bending by up to
// LENS_WOBBLE of that, in WOBBLE_CYCLES a beat dying away in WOBBLE_DECAY beats. The boundaries of
// the bands wobble by up to DISC_WOBBLE of that, each later than the one inside it by DISC_LAG.
const GULP = 0.12;
const LENS_WOBBLE = 0.6;
const DISC_WOBBLE = 0.8;
const DISC_LAG = 0.04;
const WOBBLE_CYCLES = 2.2;
const WOBBLE_DECAY = 0.22;

// At the beat BURP_AT, the hole burps the stars it has swallowed out at once, wobbling by BURP of
// its radius and going back to its size in SHRINK_BEATS. Each of them is in one of BURP_SLOTS
// equal slots of the angle around the hole, turned at random within it. The ith star is in the
// slot of i with its bits reversed, so that the stars are spread evenly however many they are. The
// stars of BURP_RADIUS px fly out by BURP_REACH px in BURP_BEATS into the start of the loop,
// slowing down, and are off the screen by then. They stretch along their ways more as they fly
// faster, by 1 + BURP_STRETCH times at the start of an average one.
const BURP_AT = LOOP_BEATS - 1.0;
const BURP = 0.25;
const SHRINK_BEATS = 0.5;
const BURP_SLOT_BITS = 6u;
const BURP_SLOTS = 1u << BURP_SLOT_BITS;
const BURP_BEATS = 1.5;
const BURP_REACH = 1800.0;
const BURP_RADIUS = 40.0;
const BURP_STRETCH = 2.5;

struct Params {
  t: f32,
  appetite: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

// How much of the pixel is on the side of the edge where f < 0, where f is the distance from the
// edge in units of which a pixel is px.
fn inside(f: f32, px: f32) -> f32 {
  return clamp(0.5 - f / px, 0.0, 1.0);
}

fn hash(n: u32) -> u32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (x >> 22u) ^ x;
}

fn random(n: u32) -> f32 {
  return f32(hash(n) & 0xffffu) / 65535.0;
}

// The distance from an ellipse, close enough near its edge even when it is long.
fn ellipse(p: vec2f, radii: vec2f) -> f32 {
  let k0 = length(p / radii);
  let k1 = length(p / (radii * radii));
  return k0 * (k0 - 1.0) / max(k1, 1e-6);
}

fn rotate(p: vec2f, angle: f32) -> vec2f {
  let c = cos(angle);
  let s = sin(angle);
  return vec2f(c * p.x - s * p.y, s * p.x + c * p.y);
}

// How far the wobble of a swallow is at dt beats after it, from -1 to 1.
fn wobble(dt: f32) -> f32 {
  return select(0.0, exp(-dt / WOBBLE_DECAY) * sin(TAU * WOBBLE_CYCLES * dt), dt >= 0.0);
}

// The wobble at t, which may be out of the loop, of the swallows and the burp, as a part of the
// radius of the hole.
fn gulp(t: f32) -> f32 {
  let looped = t - LOOP_BEATS * floor(t / LOOP_BEATS);
  let beat = floor(looped);
  if (beat >= BURP_AT) {
    return BURP * wobble(looped - BURP_AT);
  }
  return GULP * wobble(looped - beat);
}

// How many stars the hole has swallowed at t, going up through each swallow and back down to 0
// after the burp.
fn eaten(t: f32) -> f32 {
  let beat = floor(t);
  if (beat >= BURP_AT) {
    return BURP_AT * (1.0 - smoothstep(0.0, SHRINK_BEATS, t - BURP_AT));
  }
  return beat + smoothstep(0.0, 0.15, t - beat);
}

// Where p is in the plane of the disc, in px, with y toward the viewer.
fn onDisc(p: vec2f) -> vec2f {
  let q = rotate(p, -ROLL);
  return vec2f(q.x, q.y / sin(TILT));
}

// How far a point d in the plane of the disc is out of each boundary of its bands, in px, at t with
// the boundaries wobbling by wobbles.
fn boundaries(d: vec2f, einstein: f32, t: f32, wobbles: vec4f) -> vec4f {
  let r = length(d);
  let angle = atan2(d.y, d.x);
  var out = vec4f(0.0);
  for (var j = 0u; j < 4u; j++) {
    let phase = angle - TAU * BOUNDARY_TURNS[j] * t / LOOP_BEATS;
    let wave = select(
      DISC_WAVE * (sin(6.0 * phase) + 0.6 * sin(9.0 * phase + 1.0)),
      0.0,
      j == 0u,
    );
    out[j] = r - einstein * DISC_RADII[j] * (1.0 + wave) * (1.0 + wobbles[j]);
  }
  return out;
}

// The color of the disc and how much of the pixel it covers, from how far the pixel is out of each
// boundary and the size of the pixel in px of the plane.
fn disc(out: vec4f, px: f32) -> vec4f {
  var color = BANDS[2];
  color = mix(color, BANDS[1], inside(out[2], px));
  color = mix(color, BANDS[0], inside(out[1], px));
  return vec4f(color, inside(out[3], px) * (1.0 - inside(out[0], px)));
}

// The colors of the stars, which are in cells of q.
fn stars(q: vec2f, px: f32, base: vec3f) -> vec3f {
  var c = base;
  for (var k = 0u; k < 3u; k++) {
    let size = STAR_CELLS[k];
    let cell = floor(q / size);
    let index = bitcast<vec2u>(vec2i(cell)) * vec2u(0x9e3779b1u, 0x85ebca77u);
    let id = hash(index.x ^ index.y ^ k);
    let bits = hash(id);
    let r = vec4f(vec4u(bits, bits >> 8u, bits >> 16u, bits >> 24u) & vec4u(0xffu)) / 255.0;
    let radius = STAR_RADII[k] * mix(0.5, 1.0, r.x);
    let center = (cell + r.yz * (1.0 - 2.0 * radius / size)) * size + radius;
    let has = select(0.0, 1.0, f32(id & 0xffu) / 256.0 < STAR_CHANCES[k]);
    let color = PALETTE[u32(r.w * 3.99)];
    c = mix(c, color, has * inside(length(q - center) - radius, px));
  }
  return c;
}

// How far the stars on their way in are from the center at v of the way in.
fn foodDistance(v: f32, holeRadius: f32) -> f32 {
  return mix(FOOD_START, FOOD_END * holeRadius, pow(v, 1.5));
}

// Where the jth star swallowed at the beat of the index is on the screen at v of the way in, from
// the center.
fn food(index: u32, j: u32, v: f32, holeRadius: f32) -> vec2f {
  let seed = index * 4u + j;
  let jitter = FOOD_JITTER * (2.0 * random(seed) - 1.0);
  let curl = mix(FOOD_CURLS.x, FOOD_CURLS.y, random(seed + 64u));
  let angle = FOOD_ANGLES[(index + j) % 4u] + jitter + curl * v;
  return foodDistance(v, holeRadius) * vec2f(cos(angle), sin(angle));
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let t = params.t;
  let p = position.xy - CENTER;
  let distance = max(length(p), 1e-3);

  let swell = gulp(t);
  let einstein = EINSTEIN * (1.0 + GROWTH * eaten(t));
  let bend = einstein * einstein * (1.0 + LENS_WOBBLE * swell);

  // The stars are far behind, so the whole of them is bent.
  let drift = STAR_DRIFT * vec2f(cos(TAU * t / LOOP_BEATS), sin(TAU * t / LOOP_BEATS));
  let lensed = p - bend * p / (distance * distance) + drift;
  let starPx = max(fwidth(lensed.x), fwidth(lensed.y));
  var c = stars(lensed, starPx, SPACE);

  // The far half of the disc is bent in proportion to how far it is behind the hole, as it would be
  // without the bending, up to its far edge, but fully close to the hole.
  let near = onDisc(p);
  let behind = max(
    clamp(-near.y / (DISC_RADII[3] * einstein), 0.0, 1.0),
    1.0 - smoothstep(einstein, 1.4 * einstein, distance),
  );
  let far = onDisc(p - behind * bend * p / (distance * distance));
  var wobbles = vec4f(0.0);
  for (var j = 0u; j < 4u; j++) {
    wobbles[j] = DISC_WOBBLE * gulp(t - DISC_LAG * f32(j));
  }
  let farOut = boundaries(far, einstein, t, wobbles);
  let nearOut = boundaries(near, einstein, t, wobbles);
  let farPx = max(fwidth(farOut[3]), 1e-3);
  let nearPx = max(fwidth(nearOut[3]), 1e-3);
  let farHalf = inside(far.y, max(fwidth(far.y), 1e-3));
  // The near half goes a pixel over the far half so that no gap shows between them.
  let nearStep = max(fwidth(near.y), 1e-3);
  let nearHalf = inside(-near.y - nearStep, nearStep);

  let farDisc = disc(farOut, farPx);
  c = mix(c, farDisc.rgb, farDisc.a * farHalf);

  let holeRadii = HOLE_RADIUS * einstein * vec2f(1.0 + swell, 1.0 - swell);
  let hole = ellipse(p, holeRadii);
  c = mix(c, YELLOW, inside(hole - RING, 1.0));
  c = mix(c, HOLE, inside(hole, 1.0));

  let nearDisc = disc(nearOut, nearPx);
  c = mix(c, nearDisc.rgb, nearDisc.a * nearHalf);

  // The stars on their way in, to be swallowed at the next two beats, stretched along their ways
  // and gone into the hole. They can cover only the pixels within their longest radius of them.
  let beat = floor(t);
  let holeRadius = HOLE_RADIUS * einstein;
  let more = f32(FOOD_MORE) * params.appetite;
  let foodReach = FOOD_RADIUS * (1.0 + FOOD_STRETCH) + 1.0;
  for (var k = 1u; k <= 2u; k++) {
    let swallow = beat + f32(k);
    let index = u32(swallow) % u32(LOOP_BEATS);
    let v = 1.0 - (swallow - t) / FOOD_BEATS;
    if (f32(index) >= BURP_AT || abs(distance - foodDistance(v, holeRadius)) > foodReach) {
      continue;
    }
    for (var j = 0u; j <= FOOD_MORE; j++) {
      let size = select(1.0, clamp(more - f32(j - 1u), 0.0, 1.0), j > 0u);
      if (size <= 0.0) {
        break;
      }
      let at = food(index, j, v, holeRadius);
      if (length(p - at) > foodReach) {
        continue;
      }
      let before = food(index, j, max(v - 0.01, 0.0), holeRadius);
      let way = normalize(at - before + vec2f(1e-4, 0.0));
      let closeness = 1.0 - clamp(length(at) / (3.0 * einstein), 0.0, 1.0);
      let stretch = 1.0 + FOOD_STRETCH * closeness * closeness;
      let d = p - at;
      let local = vec2f(dot(d, way), dot(d, vec2f(-way.y, way.x)));
      let radii = size * FOOD_RADIUS * vec2f(stretch, 1.0 / sqrt(stretch));
      c = mix(c, WHITE, inside(ellipse(local, radii), 1.0) * (1.0 - inside(hole, 1.0)));
    }
  }

  // The burped stars fly out from the hole. They can cover only the pixels within their longest
  // radius of them and within their largest radius of the line through the center along their
  // ways. So only the stars in the slots within that of the pixel's way out can cover it, and of
  // the opposite way too when it is near the center; when it is nearer, any can. The slots are
  // gone through in the same order for every pixel, so that the stars overlap the same way.
  let sinceBurp = t - BURP_AT + select(0.0, LOOP_BEATS, t < BURP_AT);
  let w = sinceBurp / BURP_BEATS;
  let reach = BURP_REACH * (1.0 - (1.0 - w) * (1.0 - w));
  let largest = 1.2 * BURP_RADIUS;
  let longest = largest * (1.0 + 1.2 * BURP_STRETCH * (1.0 - w));
  if (
    sinceBurp < BURP_BEATS &&
    distance < 1.2 * reach + longest &&
    distance > 0.8 * reach - longest
  ) {
    let count = BURP_AT * (1.0 + more);
    let slotAngle = TAU / f32(BURP_SLOTS);
    // The slots in the way of the pixel are slots from first, in each part of the slots around
    // that repeat around the whole. In each part, they are gone through in the order of their
    // numbers, from the one after the wrap if they wrap.
    var first = 0;
    var slots = i32(BURP_SLOTS);
    var around = i32(BURP_SLOTS);
    if (distance >= largest) {
      let angle = atan2(p.y, p.x);
      let spread = asin(largest / distance);
      first = i32(floor((angle - spread) / slotAngle));
      slots = i32(floor((angle + spread) / slotAngle)) - first + 1;
      if (distance < longest) {
        around = i32(BURP_SLOTS / 2u);
        slots = min(slots, around);
      }
    }
    let start = first & (around - 1);
    let wrap = select(0, around - start, start + slots > around);
    for (var part = 0; part < i32(BURP_SLOTS); part += around) {
      for (var n = 0; n < slots; n++) {
        let k = select(n + wrap, n + wrap - slots, n + wrap >= slots);
        let slot = u32(part + ((start + k) & (around - 1)));
        let i = reverseBits(slot) >> (32u - BURP_SLOT_BITS);
        let size = clamp(count - f32(i), 0.0, 1.0);
        if (size <= 0.0) {
          continue;
        }
        let speed = mix(0.8, 1.2, random(slot + 100u));
        if (abs(distance - reach * speed) > longest) {
          continue;
        }
        let angle = (f32(slot) + random(slot + 300u)) * slotAngle;
        let way = vec2f(cos(angle), sin(angle));
        let at = reach * speed * way;
        let radius = size * BURP_RADIUS * mix(0.8, 1.2, random(slot + 200u));
        let stretch = 1.0 + BURP_STRETCH * speed * (1.0 - w);
        let d = p - at;
        let local = vec2f(dot(d, way), dot(d, vec2f(-way.y, way.x)));
        let radii = radius * vec2f(stretch, 1.0 / sqrt(stretch));
        c = mix(c, PALETTE[hash(slot + 400u) % 4u], inside(ellipse(local, radii), 1.0));
      }
    }
  }

  return vec4f(c, 1.0);
}
`;

/**
 * A black hole in dark space, with a tilted disc of three pastel bands around it whose far half is
 * bent over and under it. Pastel stars go around behind it and bend around it. At each beat but
 * the last, the hole swallows a large white star that has come in at a slant from off the screen
 * in two beats, wobbling and growing a little, and the disc and the stars wobble with it. On the
 * last beat, it burps pastel stars out all around at once and goes back to its size. The macro is
 * how many stars come in at a time, from one to four, and so how many it burps out.
 */
export const blackHole: VideoProgram = fullscreenShaderProgram({
  id: "black-hole",
  name: "blackHole",
  loopBeats: LOOP_BEATS,
  fragmentWgsl: BLACK_HOLE_WGSL,
});
