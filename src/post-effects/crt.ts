import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./helpers/fullscreen-shader.ts";

const CRT_WGSL = /* wgsl */ `
const TAU = 6.28318531;

// How much the screen bulges horizontally and vertically. The edge of the source is drawn nearer
// the center by about this ratio of the half size, at most (at the corners).
const CURVATURE = vec2f(0.04, 0.07);
// Width in px of the source over which the edge of the screen fades out.
const EDGE_WIDTH = 2.0;
// Red and blue are sampled farther from and nearer to the center than green by this ratio.
const ABERRATION = 0.004;
const SCANLINE_PITCH = 4.0;
const SCANLINE_DEPTH = 0.35;
// Darkening at the corners of the source.
const VIGNETTE = 0.4;
// The brightness of the other two colors in each column of the aperture grille.
const GRILLE_DIM = 0.75;
// A bright bar rolls down the screen once in BAR_PERIOD beats. Must divide 8 so that the bar does
// not jump when t jumps back.
const BAR_PERIOD = 2.0;
// Half the height of the bar, in the ratio of the screen height.
const BAR_HALF_HEIGHT = 0.15;
const BAR_BRIGHTNESS = 0.3;

struct Params {
  t: f32,
  loopCount: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(source));

  // From -1 to 1 across the screen.
  let p = position.xy / size * 2.0 - 1.0;
  let q = p * (1.0 + CURVATURE * p.yx * p.yx);
  let uv = q * 0.5 + 0.5;

  let red = textureSample(source, source_sampler, (q * (1.0 + ABERRATION)) * 0.5 + 0.5);
  let green = textureSample(source, source_sampler, uv);
  let blue = textureSample(source, source_sampler, (q * (1.0 - ABERRATION)) * 0.5 + 0.5);
  // The alpha covers all of the three samples so that the color stays premultiplied.
  let color = vec4f(red.r, green.g, blue.b, max(max(red.a, green.a), blue.a));

  let inset = min(uv, 1.0 - uv) * size;
  let edge = clamp(min(inset.x, inset.y) / EDGE_WIDTH, 0.0, 1.0);

  let scanline = 1.0 - SCANLINE_DEPTH * (0.5 - 0.5 * cos(TAU * uv.y * size.y / SCANLINE_PITCH));
  let vignette = 1.0 - VIGNETTE * dot(q, q) * 0.5;
  var grille = vec3f(GRILLE_DIM);
  grille[u32(position.x) % 3u] = 1.0;
  let barCenter = mix(-BAR_HALF_HEIGHT, 1.0 + BAR_HALF_HEIGHT, fract(params.t / BAR_PERIOD));
  let barDistance = (uv.y - barCenter) / BAR_HALF_HEIGHT;
  let bar = 1.0 + BAR_BRIGHTNESS * pow(max(1.0 - barDistance * barDistance, 0.0), 2.0);

  // Brightening must not make the color exceed the alpha, which it is premultiplied by.
  let rgb = min(color.rgb * scanline * vignette * grille * bar, vec3f(color.a));
  return vec4f(rgb, color.a) * edge;
}
`;

/**
 * Makes the source look like it is shown on a CRT: the screen bulges with the outside transparent,
 * and has scanlines, an aperture grille, darkened corners, and red and blue slightly split apart
 * from green toward the edges. A bright bar rolls down the screen every 2 beats.
 */
export const crt: PostEffect = fullscreenShaderPostEffect({
  id: "crt",
  name: "crt",
  fragmentWgsl: CRT_WGSL,
  sampler: {
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
    magFilter: "linear",
    minFilter: "linear",
  },
});
