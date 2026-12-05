import { CHANNEL_POST_EFFECT_SLOT_COUNT, type Channel, loopTime } from "./core/channel.ts";
import { easeTime } from "./core/easing.ts";
import { createInstanceSync } from "./instance-sync.ts";
import { createPostEffectChain } from "./post-effect-chain.ts";
import type { VideoProgram, VideoProgramEnv } from "./video-program.ts";

export type ChannelRenderer = {
  /** Encodes commands that draw the channel at `beats` on the clock. */
  readonly encode: (encoder: GPUCommandEncoder, beats: number) => void;
};

/**
 * Creates a renderer that draws `channel` to `env.target` with an instance of its program created
 * in `env`, and applies its post effects. It draws nothing until the first instance of the program
 * is created.
 */
export function createChannelRenderer(env: VideoProgramEnv, channel: Channel): ChannelRenderer {
  const programs = createInstanceSync(async (program: VideoProgram) => await program.create(env));
  const postEffects = createPostEffectChain(env.device, env.target, CHANNEL_POST_EFFECT_SLOT_COUNT);

  return {
    encode: (encoder, beats) => {
      const current = programs.sync(channel.program);
      if (current === undefined) {
        return;
      }
      const { factory: program, instance } = current;
      const time = loopTime(beats, channel.start, program.loopBeats);
      const t = easeTime(time, channel.easing, program.loopBeats);
      instance.encode(encoder, t, channel.macro);
      postEffects.encode(encoder, t, channel.postEffectSlots);
    },
  };
}
