import type { PostEffect } from "../post-effect.ts";
import { fullscreenShaderPostEffect } from "./fullscreen-shader.ts";

const RANDOM_GLITCH_WGSL = /* wgsl */ `
// The glitch may occur at the start of each slot, which is a quarter of a beat, and lasts until the
// end of the slot. It occurs with ACCENT_CHANCE in the slot at the start of a beat, and with CHANCE
// in the others.
const SLOTS_PER_BEAT = 4u;
const ACCENT_CHANCE = 0.8;
const CHANCE = 0.3;
// A glitch shifts 1 to MAX_BANDS bands horizontally, each by MIN_SHIFT to MAX_SHIFT px in either
// direction. In a band, red and blue are shifted by up to MAX_SPLIT px more or less than green.
const MAX_BANDS = 4u;
const MIN_BAND_HEIGHT = 10.0;
const MAX_BAND_HEIGHT = 160.0;
const MIN_SHIFT = 20.0;
const MAX_SHIFT = 240.0;
const MAX_SPLIT = 16.0;

struct Params {
  t: f32,
  loopCount: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var source_sampler: sampler;

fn hash(n: u32) -> u32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (x >> 22u) ^ x;
}

fn random(n: u32) -> f32 {
  return f32(hash(n)) / 4294967295.0;
}

fn signedRandom(n: u32) -> f32 {
  return random(n) * 2.0 - 1.0;
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(source));
  let slot = u32(params.t * f32(SLOTS_PER_BEAT));
  let seed = hash(hash(params.loopCount) + slot);
  let chance = select(CHANCE, ACCENT_CHANCE, slot % SLOTS_PER_BEAT == 0u);

  var shift = 0.0;
  var splitRed = 0.0;
  var splitBlue = 0.0;
  if (random(seed) < chance) {
    let bands = 1u + min(u32(random(seed + 1u) * f32(MAX_BANDS)), MAX_BANDS - 1u);
    for (var i = 0u; i < bands; i++) {
      let bandSeed = seed + 2u + i * 5u;
      let height = mix(MIN_BAND_HEIGHT, MAX_BAND_HEIGHT, random(bandSeed));
      let top = random(bandSeed + 1u) * (size.y - height);
      if (position.y >= top && position.y < top + height) {
        shift = sign(signedRandom(bandSeed + 2u))
          * mix(MIN_SHIFT, MAX_SHIFT, random(bandSeed + 3u));
        splitRed = MAX_SPLIT * signedRandom(bandSeed + 4u);
        splitBlue = MAX_SPLIT * signedRandom(bandSeed + 5u);
      }
    }
  }

  let p = position.xy + vec2f(shift, 0.0);
  let red = textureSample(source, source_sampler, (p + vec2f(splitRed, 0.0)) / size);
  let green = textureSample(source, source_sampler, p / size);
  let blue = textureSample(source, source_sampler, (p + vec2f(splitBlue, 0.0)) / size);
  // The alpha covers all of the three samples so that the color stays premultiplied.
  return vec4f(red.r, green.g, blue.b, max(max(red.a, green.a), blue.a));
}
`;

/**
 * Shifts a few horizontal bands sideways, with red and blue split apart from green, in some
 * quarter-beat slots chosen at random. Slots at the start of a beat are more likely to glitch. The
 * glitches change from loop to loop. What is shifted out of one side comes in from the other.
 */
export const randomGlitch: PostEffect = fullscreenShaderPostEffect({
  id: "random-glitch",
  name: "randomGlitch",
  fragmentWgsl: RANDOM_GLITCH_WGSL,
  sampler: {
    addressModeU: "repeat",
    addressModeV: "clamp-to-edge",
    magFilter: "nearest",
    minFilter: "nearest",
  },
});
