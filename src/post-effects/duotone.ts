import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./helpers/fullscreen-shader.ts";

const DUOTONE_WGSL = /* wgsl */ `
// Rec. 709
const LUMINANCE_WEIGHTS = vec3f(0.2126, 0.7152, 0.0722);
const DARK = vec3f(0.08, 0.02, 0.25);
const LIGHT = vec3f(1.0, 0.85, 0.3);

@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(source));
  let color = textureSample(source, source_sampler, position.xy / size);
  if (color.a <= 0.0) {
    return color;
  }
  let luminance = dot(color.rgb / color.a, LUMINANCE_WEIGHTS);
  let rgb = mix(DARK, LIGHT, luminance);
  return vec4f(rgb * color.a, color.a);
}
`;

export const duotone: PostEffect = fullscreenShaderPostEffect({
  id: "duotone",
  name: "duotone",
  fragmentWgsl: DUOTONE_WGSL,
  sampler: {
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
    magFilter: "nearest",
    minFilter: "nearest",
  },
});
