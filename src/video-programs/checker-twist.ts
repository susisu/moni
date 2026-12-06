import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const LOOP_BEATS = 16;

const CHECKER_TWIST_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const CENTER = vec2f(960.0, 540.0);
// The checkerboard lies on a plane through the point at depth FOCAL in front of the center of the
// screen, so that a length on the plane appears as the same number of px when the plane is not
// tilted.
const FOCAL = 1000.0;
// The plane is tilted by tilt rad, which goes from WEAK_TILT with tiltiness = 0 to STRONG_TILT with
// tiltiness = 1, about an axis that makes a turn in TILT_TURN_BEATS, which must divide
// ${LOOP_BEATS}. FOCAL / tan(STRONG_TILT) must be beyond the corners of the screen, so that the
// horizon of the plane is out of the screen.
const WEAK_TILT = 0.14;
const STRONG_TILT = 0.52;
const TILT_TURN_BEATS = 16.0;
// The checkerboard has cells of CELL px on the plane, one of which is at the center.
const CELL = 216.0;
const BLACK = vec3f(0.0);
const DARK_RED = vec3f(0.5, 0.08, 0.09);

struct Params {
  t: f32,
  tiltiness: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

// Rotates v by angle rad about the unit vector axis.
fn rotate(v: vec3f, axis: vec3f, angle: f32) -> vec3f {
  let c = cos(angle);
  let s = sin(angle);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}

fn parity(cell: vec2i) -> u32 {
  return u32((cell.x + cell.y) & 1);
}

fn color(parity: u32) -> vec3f {
  return select(DARK_RED, BLACK, parity == 1u);
}

// How much of the pixel at uv on the plane, which is pixel px wide on the plane, the square of the
// cell covers when it has turned by progress of 90 degrees clockwise.
fn coverage(uv: vec2f, pixel: f32, cell: vec2i, progress: f32) -> f32 {
  let angle = progress * TAU / 4.0;
  let d = uv - vec2f(cell) * CELL;
  let local = vec2f(cos(angle) * d.x + sin(angle) * d.y, -sin(angle) * d.x + cos(angle) * d.y);
  let q = abs(local) - CELL / 2.0;
  let sdf = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0);
  return clamp(0.5 - sdf / pixel, 0.0, 1.0);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let t = params.t;

  // The ray from the eye through the pixel meets the tilted plane at q, whose coordinates on the
  // plane are uv.
  let tilt = mix(WEAK_TILT, STRONG_TILT, params.tiltiness);
  let axisAngle = TAU * t / TILT_TURN_BEATS;
  let axis = vec3f(cos(axisAngle), sin(axisAngle), 0.0);
  let normal = rotate(vec3f(0.0, 0.0, 1.0), axis, tilt);
  let ray = vec3f(position.xy - CENTER, FOCAL);
  let center = vec3f(0.0, 0.0, FOCAL);
  let q = ray * (dot(center, normal) / dot(ray, normal)) - center;
  let uv = vec2f(
    dot(q, rotate(vec3f(1.0, 0.0, 0.0), axis, tilt)),
    dot(q, rotate(vec3f(0.0, 1.0, 0.0), axis, tilt)),
  );
  let pixel = (length(dpdx(uv)) + length(dpdy(uv))) / 2.0;

  // On each beat, the squares of the cells of the parity of the beat turn by 90 degrees in the
  // beat, over the color of the other cells. A turning square reaches into the cells next to it on
  // the sides but not into the others.
  let beat = u32(floor(t));
  let progress = fract(t);
  let figure = beat & 1u;
  let cell = vec2i(floor(uv / CELL + 0.5));
  var cells = array(cell, cell + vec2i(1, 0), cell + vec2i(-1, 0), cell + vec2i(0, 1), cell + vec2i(0, -1));
  var result = color(1u - figure);
  for (var i = 0u; i < 5u; i++) {
    if (parity(cells[i]) == figure) {
      result = mix(result, color(figure), coverage(uv, pixel, cells[i], progress));
    }
  }
  return vec4f(result, 1.0);
}
`;

/**
 * A checkerboard of black and dark red on a tilted plane, while the direction of the tilt keeps
 * turning. On each beat, the squares of one of the colors turn by 90 degrees about their centers,
 * with the other color behind them, and the colors take turns. The macro is how much the plane
 * tilts.
 */
export const checkerTwist: VideoProgram = fullscreenShaderProgram({
  id: "checker-twist",
  name: "checkerTwist",
  loopBeats: LOOP_BEATS,
  fragmentWgsl: CHECKER_TWIST_WGSL,
});
