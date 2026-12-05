import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./helpers/fullscreen-shader.ts";

const POSTERIZE_WGSL = /* wgsl */ `
const LEVELS = 4.0;

@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(source));
  let color = textureSample(source, source_sampler, position.xy / size);
  if (color.a <= 0.0) {
    return color;
  }
  let rgb = round(color.rgb / color.a * (LEVELS - 1.0)) / (LEVELS - 1.0);
  return vec4f(rgb * color.a, color.a);
}
`;

export const posterize: PostEffect = fullscreenShaderPostEffect({
  id: "posterize",
  name: "posterize",
  fragmentWgsl: POSTERIZE_WGSL,
  sampler: {
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
    magFilter: "nearest",
    minFilter: "nearest",
  },
});
