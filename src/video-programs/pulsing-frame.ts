import type { VideoProgram } from "../video-program.ts";
import { fullscreenShaderProgram } from "./helpers/fullscreen-shader.ts";

const PULSING_FRAME_WGSL = /* wgsl */ `
const CENTER = vec2f(960.0, 540.0);
// The outer edge of the frame is INSET px inside the edges of the screen. The frame gets thicker
// inward.
const INSET = 40.0;
const WIDTH = 4.0;
const COLOR = vec3f(1.0, 1.0, 1.0);
// How much thicker the frame gets at the peak of the pulse goes from WEAK_PULSE_WIDTH with
// strength = 0 to STRONG_PULSE_WIDTH with strength = 1. It is ACCENT times as much on the first
// beat of every 4 beats.
const WEAK_PULSE_WIDTH = 12.0;
const STRONG_PULSE_WIDTH = 48.0;
const ACCENT = 2.0;
// The frame gets thicker for ATTACK_BEATS and thinner for DECAY_BEATS. Their sum must not exceed 1
// so that the pulse ends within the beat.
const ATTACK_BEATS = 0.04;
const DECAY_BEATS = 0.6;

struct Params {
  t: f32,
  strength: f32,
}

@group(0) @binding(0) var<uniform> params: Params;

fn pulse(u: f32) -> f32 {
  if (u < ATTACK_BEATS) {
    let v = u / ATTACK_BEATS;
    return v * (2.0 - v);
  }
  let v = clamp(1.0 - (u - ATTACK_BEATS) / DECAY_BEATS, 0.0, 1.0);
  return v * v * (3.0 - 2.0 * v);
}

// Signed distance from the rectangle inside the edges of the screen by INSET.
fn sdOuterEdge(p: vec2f) -> f32 {
  let q = abs(p - CENTER) - (CENTER - INSET);
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0);
}

fn coverage(d: f32) -> f32 {
  return clamp(0.5 - d, 0.0, 1.0);
}

@fragment fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let u = fract(params.t);
  // t can round up to 8 when converted to f32.
  let beat = u32(params.t) % 8u;
  let accent = select(1.0, ACCENT, beat % 4u == 0u);
  let pulseWidth = mix(WEAK_PULSE_WIDTH, STRONG_PULSE_WIDTH, params.strength) * accent;
  let width = WIDTH + pulseWidth * pulse(u);

  let d = sdOuterEdge(position.xy);
  return vec4f(COLOR, 1.0) * coverage(max(d, -d - width));
}
`;

/**
 * A rectangular frame along the edges of the screen, which gets thicker inward on each beat and
 * thin again. It gets thicker by twice as much on the first beat of every 4 beats. The macro is how
 * much thicker it gets.
 */
export const pulsingFrame: VideoProgram = fullscreenShaderProgram({
  id: "pulsing-frame",
  name: "pulsingFrame",
  loopBeats: 8,
  fragmentWgsl: PULSING_FRAME_WGSL,
});
