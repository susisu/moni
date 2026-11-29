/**
 * WGSL functions that generate pseudorandom numbers from a seed: `hash` in the whole range of
 * `u32`, `random` in [0, 1], and `signedRandom` in [-1, 1].
 */
export const RANDOM_WGSL = /* wgsl */ `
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
`;
