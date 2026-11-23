import { type Channel, loopTime } from "./core/channel.ts";
import { easeTime } from "./core/easing.ts";
import { createInstanceSync } from "./instance-sync.ts";
import type { VideoProgram, VideoProgramEnv } from "./video-program.ts";

export type ChannelRenderer = {
  /** Encodes commands that draw the channel at `beats` on the clock. */
  readonly encode: (encoder: GPUCommandEncoder, beats: number) => void;
};

/**
 * Creates a renderer that draws `channel` with an instance of its program created in `env`. It
 * draws nothing until the first instance is created.
 */
export function createChannelRenderer(env: VideoProgramEnv, channel: Channel): ChannelRenderer {
  const programs = createInstanceSync(async (program: VideoProgram) => await program.create(env));

  return {
    encode: (encoder, beats) => {
      const current = programs.sync(channel.program);
      if (current === undefined) {
        return;
      }
      const { factory: program, instance } = current;
      const time = loopTime(beats, channel.start, program.loopBeats);
      instance.encode(encoder, easeTime(time, channel.easing, program.loopBeats));
    },
  };
}
