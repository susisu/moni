import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const LOOP_BEATS = 8;

const ANIME_EYE_WGSL = /* wgsl */ `
const TAU = 6.28318531;

const WHITE = vec3f(0.96, 0.95, 0.95);
const WHITE_SHADOW = vec3f(0.8, 0.78, 0.79);
const SKIN = vec3f(1.0, 0.93, 0.88);
const LID = vec3f(0.06, 0.04, 0.04);
const RIM = vec3f(0.24, 0.06, 0.04);
const PUPIL = vec3f(0.1, 0.03, 0.02);
// The shade of the iris under the lid, the tones of the iris from the top to the bottom, and the
// glow at its bottom.
const IRIS_SHADOW = vec3f(0.22, 0.06, 0.05);
const IRIS_DARK = vec3f(0.42, 0.12, 0.08);
const IRIS_MIDDLE = vec3f(0.66, 0.12, 0.1);
const IRIS_LIGHT = vec3f(0.85, 0.17, 0.14);
const IRIS_GLOW = vec3f(0.98, 0.42, 0.36);
const HIGHLIGHT = vec3f(1.0, 1.0, 1.0);

// The camera moves toward the pupil at a constant speed, so that the view zooms in faster as it
// gets closer, by ZOOM in the loop of LOOP_BEATS. It jumps back at the end of the loop.
const ZOOM = 1.5;
const LOOP_BEATS = ${LOOP_BEATS}.0;

const IRIS_CENTER = vec2f(960.0, 560.0);
const IRIS_RADII = vec2f(380.0, 500.0);
const RIM_WIDTH = 0.06;
// The tones change at these heights in the iris, 0 at its top and 1 at its bottom, along curves
// that are higher by BULGE in the middle of the iris than at its sides.
const DARK_TO_MIDDLE = 0.5;
const MIDDLE_TO_LIGHT = 0.75;
const BULGE = 0.12;
// The glow is the part of the iris out of an ellipse of GLOW_RADII px moved up from the iris by
// GLOW_SHIFT px, which leaves a crescent at the bottom.
const GLOW_SHIFT = 80.0;
const GLOW_RADII = vec2f(400.0, 470.0);

// The pupil fades as the camera gets closer, to PUPIL_FADE at the middle at the end of the loop,
// and less toward its edge, from PUPIL_EDGE_START of the way from the middle, until it fades by
// PUPIL_EDGE_FADE of that on the edge.
const PUPIL_CENTER = vec2f(960.0, 600.0);
const PUPIL_RADII = vec2f(110.0, 190.0);
const PUPIL_FADE = 0.5;
const PUPIL_EDGE_START = 0.2;
const PUPIL_EDGE_FADE = 0.3;

// The lower edge of the upper lid is the upper part of an ellipse of LID_RADII px around the center
// of the iris, turned by LID_TILT so that the outer corner on the right is lower. The lid ends at
// INNER_END px above the center along the turned ellipse on the left and at OUTER_END px on the
// right. It is a line from INNER_THICKNESS px thick on the left to OUTER_THICKNESS px on the right,
// which thins to nothing over LID_TAPER px toward its ends. It shades the iris for IRIS_SHADE px
// below it and the white for WHITE_SHADE px.
const LID_RADII = vec2f(570.0, 390.0);
const LID_TILT = 0.1;
const INNER_END = 150.0;
const OUTER_END = 40.0;
const LID_TAPER = 280.0;
const INNER_THICKNESS = 50.0;
const OUTER_THICKNESS = 85.0;
const IRIS_SHADE = 90.0;
const WHITE_SHADE = 60.0;
// The eye is open between the lid and a lower edge that leaves the ends of the lid straight down
// and sags by LOWER_SAG px below the line between them, as the lower half of an ellipse stretched
// so that it sags the most at LOWEST_AT of the way from the inner end to the outer one. The skin
// is out of it.
const LOWER_SAG = 590.0;
const LOWEST_AT = 0.42;
// The crease is a line CREASE_GAP px above the line of the lid, along it from CREASE_START px to
// CREASE_END px across the turned ellipse from the center of the iris. It is CREASE_WIDTH px thick
// in the middle and thins to nothing toward its ends.
const CREASE_GAP = 35.0;
const CREASE_START = -500.0;
const CREASE_END = -170.0;
const CREASE_WIDTH = 14.0;
// The lashes flick out of the lid near the outer corner. Each is an arc from its base to its tip
// that bulges up by its bend px, and thins from its width px at the base to nothing at the tip.
const LASH_BASES = array(vec2f(1460.0, 310.0), vec2f(1520.0, 380.0), vec2f(1548.0, 452.0));
const LASH_TIPS = array(vec2f(1660.0, 228.0), vec2f(1720.0, 330.0), vec2f(1722.0, 478.0));
const LASH_BENDS = array(30.0, 25.0, 20.0);
const LASH_WIDTHS = array(40.0, 36.0, 30.0);

// The large highlight is an ellipse and the small one a circle, and the faint one is a larger
// ellipse in the lower part of the iris that lightens it by FAINT. Each of them shakes by up to
// a size in px that goes from SMALL_SHAKE with glitter = 0 to LARGE_SHAKE with glitter = 1.
const LARGE_HIGHLIGHT_CENTER = vec2f(790.0, 360.0);
const LARGE_HIGHLIGHT_RADII = vec2f(95.0, 120.0);
const SMALL_HIGHLIGHT_CENTER = vec2f(1130.0, 800.0);
const SMALL_HIGHLIGHT_RADIUS = 40.0;
const FAINT_HIGHLIGHT_CENTER = vec2f(1010.0, 800.0);
const FAINT_HIGHLIGHT_RADII = vec2f(270.0, 170.0);
const FAINT = 0.3;
const SMALL_SHAKE = 3.0;
const LARGE_SHAKE = 12.0;
// On each beat, a four-pointed sparkle grows from the large highlight to glitter times
// SPARKLE_REACH px and shrinks away in SPARKLE_BEATS, and the iris lightens by up to FLASH and
// darkens back in FLASH_BEATS.
const SPARKLE_REACH = 260.0;
const SPARKLE_BEATS = 0.3;
const FLASH = 0.15;
const FLASH_BEATS = 0.4;
// As the camera gets closer, the shakes and the sparkle grow from EARLY_GROWTH times their size at
// the start of the loop to LATE_GROWTH times at its end.
const EARLY_GROWTH = 0.5;
const LATE_GROWTH = 1.5;

// The screen fades toward its edges, to white on them, from VIGNETTE_START of the way from the
// center. The way is measured along a rounded rectangle, rounder with a smaller VIGNETTE_ROUNDNESS.
const SCREEN_CENTER = vec2f(960.0, 540.0);
const VIGNETTE_START = 0.5;
const VIGNETTE_ROUNDNESS = 4.0;

struct Params {
  t: f32,
  glitter: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

// How much of the pixel is on the side of the edge where f < 0, where f changes smoothly across the
// pixel.
fn inside(f: f32) -> f32 {
  return clamp(0.5 - f / max(fwidth(f), 1e-6), 0.0, 1.0);
}

// The position in an ellipse, which is 1 on its edge.
fn ellipse(p: vec2f, center: vec2f, radii: vec2f) -> f32 {
  return length((p - center) / radii);
}

// How much of the pixel is on a lash from base to tip.
fn lash(p: vec2f, base: vec2f, tip: vec2f, bend: f32, width: f32) -> f32 {
  let chord = tip - base;
  let l = length(chord);
  let along = chord / l;
  let up = vec2f(along.y, -along.x);
  let radius = (l * l / 4.0 + bend * bend) / (2.0 * bend);
  let center = (base + tip) / 2.0 + up * (bend - radius);
  let s = dot(p - base, along) / l;
  let off = abs(length(p - center) - radius);
  return inside(off - width * (1.0 - s) / 2.0)
    * inside(-s)
    * inside(s - 1.0)
    * inside(-dot(p - center, up));
}

// A small shake at t, made of waves whose periods divide the loop. phase sets shakes apart.
fn shake(t: f32, phase: f32) -> vec2f {
  let x = sin(TAU * (3.0 * t + phase)) + 0.5 * sin(TAU * (5.0 * t + 0.3 + phase));
  let y = sin(TAU * (2.0 * t + 0.6 + phase)) + 0.5 * sin(TAU * (7.0 * t + 0.1 + phase));
  return vec2f(x, y) / 1.5;
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let t = params.t;
  let age = fract(t);
  let progress = t / LOOP_BEATS;
  // The distance from the camera is 1 at the start of the loop and 1 / ZOOM at its end.
  let cameraDistance = 1.0 - (1.0 - 1.0 / ZOOM) * progress;
  let p = PUPIL_CENTER + (position.xy - PUPIL_CENTER) * cameraDistance;

  // The position along the axes of the turned ellipse of the lid.
  let d = p - IRIS_CENTER;
  let q = vec2f(
    cos(LID_TILT) * d.x + sin(LID_TILT) * d.y,
    cos(LID_TILT) * d.y - sin(LID_TILT) * d.x,
  );
  // The distance from the lower edge of the lid, positive below it, which divides the position in
  // the ellipse by its gradient. Below the center, the lid is as wide as at the center, and leaves
  // the rest to the lower edge of the eye.
  let upper = vec2f(q.x, min(q.y, 0.0));
  let inLid = length(upper / LID_RADII);
  let gradient = length(upper / (LID_RADII * LID_RADII)) / max(inLid, 1e-6);
  let belowLid = (1.0 - inLid) / max(gradient, 1e-6);
  // The lid, its line, and its shades are only above its ends. Where the line ends changes
  // smoothly across the middle, so that the line thins the same on either side.
  let end = -mix(INNER_END, OUTER_END, smoothstep(-0.5, 0.5, q.x / LID_RADII.x));
  let onLid = inside(q.y - end);
  let toEnd = clamp((end - q.y) / LID_TAPER, 0.0, 1.0);
  let taper = toEnd * (2.0 - toEnd);
  let side = smoothstep(-LID_RADII.x, LID_RADII.x, q.x);
  let thickness = mix(INNER_THICKNESS, OUTER_THICKNESS, side) * taper;

  // The white, shaded under the lid.
  let whiteShade = inside(belowLid - WHITE_SHADE * taper) * inside(-belowLid) * onLid;
  var c = mix(WHITE, WHITE_SHADOW, whiteShade);

  // The tones of the iris, the glow, the shade under the lid, the faint highlight, the flash, the
  // rim, and the pupil.
  let irisTop = IRIS_CENTER.y - IRIS_RADII.y;
  let across = (p.x - IRIS_CENTER.x) / IRIS_RADII.x;
  let height = (p.y - irisTop) / (2.0 * IRIS_RADII.y) + BULGE * (1.0 - across * across);
  var iris = IRIS_DARK;
  iris = mix(iris, IRIS_MIDDLE, inside(DARK_TO_MIDDLE - height));
  iris = mix(iris, IRIS_LIGHT, inside(MIDDLE_TO_LIGHT - height));

  let glowCenter = IRIS_CENTER - vec2f(0.0, GLOW_SHIFT);
  iris = mix(iris, IRIS_GLOW, inside(1.0 - ellipse(p, glowCenter, GLOW_RADII)));
  iris = mix(iris, IRIS_SHADOW, inside(belowLid - IRIS_SHADE * taper) * onLid);
  let growth = mix(EARLY_GROWTH, LATE_GROWTH, progress);
  let shakeSize = mix(SMALL_SHAKE, LARGE_SHAKE, params.glitter) * growth;
  let faint = FAINT_HIGHLIGHT_CENTER + shakeSize * shake(t, 0.25);
  iris = mix(iris, HIGHLIGHT, FAINT * inside(ellipse(p, faint, FAINT_HIGHLIGHT_RADII) - 1.0));
  iris = mix(iris, vec3f(1.0), FLASH * max(1.0 - age / FLASH_BEATS, 0.0));

  let inIris = ellipse(p, IRIS_CENTER, IRIS_RADII);
  iris = mix(iris, RIM, inside(1.0 - RIM_WIDTH - inIris));
  let inPupil = ellipse(p, PUPIL_CENTER, PUPIL_RADII);
  let pupil = inside(inPupil - 1.0);
  iris = mix(iris, PUPIL, pupil);
  c = mix(c, iris, inside(inIris - 1.0));

  // The skin is out of the eye, and the lid, the crease, and the lashes are black over it.
  let inner = vec2f(-LID_RADII.x * sqrt(1.0 - pow(INNER_END / LID_RADII.y, 2.0)), -INNER_END);
  let outer = vec2f(LID_RADII.x * sqrt(1.0 - pow(OUTER_END / LID_RADII.y, 2.0)), -OUTER_END);
  let between = clamp((q.x - inner.x) / (outer.x - inner.x), 0.0, 1.0);
  let stretched = pow(max(between, 1e-6), log(0.5) / log(LOWEST_AT));
  let lowerEdge = mix(inner.y, outer.y, between)
    + LOWER_SAG * 2.0 * sqrt(stretched * (1.0 - stretched));
  c = mix(SKIN, c, inside(-belowLid) * inside(q.y - lowerEdge));
  c = mix(c, LID, inside(belowLid) * (1.0 - inside(thickness + belowLid)) * onLid);
  let creaseAlong = (q.x - CREASE_START) / (CREASE_END - CREASE_START);
  let creaseHalf = CREASE_WIDTH * 2.0 * creaseAlong * (1.0 - creaseAlong);
  let crease = inside(abs(belowLid + thickness + CREASE_GAP) - creaseHalf)
    * inside(-creaseAlong)
    * inside(creaseAlong - 1.0);
  c = mix(c, LID, crease);
  var lashes = 0.0;
  for (var i = 0u; i < 3u; i++) {
    lashes = max(lashes, lash(p, LASH_BASES[i], LASH_TIPS[i], LASH_BENDS[i], LASH_WIDTHS[i]));
  }
  c = mix(c, LID, lashes);

  // The highlights and the sparkle are over everything, the pupil included.
  let large = LARGE_HIGHLIGHT_CENTER + shakeSize * shake(t, 0.0);
  let small = SMALL_HIGHLIGHT_CENTER + shakeSize * shake(t, 0.5);
  var highlight = inside(ellipse(p, large, LARGE_HIGHLIGHT_RADII) - 1.0);
  highlight = max(highlight, inside(length(p - small) - SMALL_HIGHLIGHT_RADIUS));
  // The sparkle is a curved star, its points sparkleReach px from the center along the axes.
  let sparkleReach = growth * params.glitter * SPARKLE_REACH
    * sin(TAU / 2.0 * min(age / SPARKLE_BEATS, 1.0));
  let toSparkle = abs(p - large) / max(sparkleReach, 1e-3);
  highlight = max(highlight, inside(sqrt(toSparkle.x) + sqrt(toSparkle.y) - 1.0));

  let pupilEdge = smoothstep(PUPIL_EDGE_START, 1.0, inPupil);
  let pupilFade = (1.0 - PUPIL_FADE) * mix(1.0, PUPIL_EDGE_FADE, pupilEdge * pupilEdge) * progress;
  let opacity = 1.0 - pupil * pupilFade;
  let color = mix(vec4f(c * opacity, opacity), vec4f(HIGHLIGHT, 1.0), highlight);

  let way = pow(abs(position.xy - SCREEN_CENTER) / SCREEN_CENTER, vec2f(VIGNETTE_ROUNDNESS));
  let fromCenter = pow(way.x + way.y, 1.0 / VIGNETTE_ROUNDNESS);
  let vignette = smoothstep(VIGNETTE_START, 1.0, fromCenter);
  return mix(color, vec4f(1.0), vignette * vignette);
}
`;

/**
 * A close-up of an eye drawn as in anime: a tall iris in tones from brown to red, lighter toward
 * the bottom, under a thick black line of the upper lid that curves around it, with a short crease
 * above it near the inner corner and lashes flicking out near the outer corner. White highlights
 * keep shaking a little, as if the eye were moist, and the view slowly zooms in toward the pupil
 * through the loop. On each beat, a sparkle grows from the large highlight and the iris lightens.
 * The pupil fades to half transparent through the loop, less toward its edge, and the screen fades
 * to white toward its edges. The macro is how much the highlights glitter: how much they shake and
 * how large the sparkle is, which is not there with the macro at 0.
 */
export const animeEye: VideoProgram = fullscreenShaderProgram({
  id: "anime-eye",
  name: "animeEye",
  loopBeats: LOOP_BEATS,
  fragmentWgsl: ANIME_EYE_WGSL,
});
