import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./helpers/fullscreen-shader.ts";

const MIRROR_WGSL = /* wgsl */ `
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(source));
  let p = vec2f(min(position.x, size.x - position.x), position.y);
  return textureSample(source, source_sampler, p / size);
}
`;

export const mirror: PostEffect = fullscreenShaderPostEffect({
  id: "mirror",
  name: "mirror",
  fragmentWgsl: MIRROR_WGSL,
  sampler: {
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
    magFilter: "nearest",
    minFilter: "nearest",
  },
});
