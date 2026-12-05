import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./helpers/fullscreen-shader.ts";
import { RANDOM_WGSL } from "./helpers/random-wgsl.ts";

const BEAT_SHAKE_WGSL = /* wgsl */ `
${RANDOM_WGSL}

const TAU = 6.28318531;

// On each beat, the source shakes back and forth in a random direction, CYCLES_PER_BEAT times a
// beat, by up to AMPLITUDE px. The shake dies out in DECAY_BEATS, which must not exceed 1 so that
// it ends within the beat.
const AMPLITUDE = 40.0;
const CYCLES_PER_BEAT = 6.0;
const DECAY_BEATS = 0.5;

struct Params {
  t: f32,
  loopCount: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(source));
  let beat = u32(params.t);
  let u = fract(params.t);
  let seed = hash(hash(params.loopCount) + beat);
  let angle = TAU * random(seed);
  let decay = pow(max(1.0 - u / DECAY_BEATS, 0.0), 3.0);
  let offset = AMPLITUDE * decay * sin(TAU * CYCLES_PER_BEAT * u);
  let p = position.xy + offset * vec2f(cos(angle), sin(angle));
  return textureSample(source, source_sampler, p / size);
}
`;

export const beatShake: PostEffect = fullscreenShaderPostEffect({
  id: "beat-shake",
  name: "beatShake",
  fragmentWgsl: BEAT_SHAKE_WGSL,
  sampler: {
    addressModeU: "mirror-repeat",
    addressModeV: "mirror-repeat",
    magFilter: "linear",
    minFilter: "linear",
  },
});
