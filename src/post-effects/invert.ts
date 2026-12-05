import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./helpers/fullscreen-shader.ts";

const INVERT_WGSL = /* wgsl */ `
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(source));
  let color = textureSample(source, source_sampler, position.xy / size);
  return vec4f(color.a - color.rgb, color.a);
}
`;

/** Inverts the colors. Transparent parts of the source stay transparent. */
export const invert: PostEffect = fullscreenShaderPostEffect({
  id: "invert",
  name: "invert",
  fragmentWgsl: INVERT_WGSL,
  sampler: {
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
    magFilter: "nearest",
    minFilter: "nearest",
  },
});
