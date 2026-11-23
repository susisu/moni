import { type Channel, loopTime, POST_EFFECT_SLOT_COUNT } from "./core/channel.ts";
import { easeTime } from "./core/easing.ts";
import { createInstanceSync } from "./instance-sync.ts";
import type { PostEffect, PostEffectEnv } from "./post-effect.ts";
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
  const { device, target } = env;
  const programs = createInstanceSync(async (program: VideoProgram) => await program.create(env));

  const postEffectEnv: PostEffectEnv = { device };
  const slots = Array.from({ length: POST_EFFECT_SLOT_COUNT }, (_, index) => ({
    index,
    postEffects: createInstanceSync(
      async (postEffect: PostEffect) => await postEffect.create(postEffectEnv),
    ),
  }));

  // The post effects draw from `target` to `scratch` and back alternately.
  const scratch = device.createTexture({
    size: [target.width, target.height],
    format: target.format,
    usage:
      GPUTextureUsage.RENDER_ATTACHMENT
      | GPUTextureUsage.TEXTURE_BINDING
      | GPUTextureUsage.COPY_SRC,
  });
  const copySource: GPUTexelCopyTextureInfo = { texture: scratch };
  const copyDestination: GPUTexelCopyTextureInfo = { texture: target };
  const copySize: GPUExtent3DStrict = [target.width, target.height];

  return {
    encode: (encoder, beats) => {
      const current = programs.sync(channel.program);
      if (current === undefined) {
        return;
      }
      const { factory: program, instance } = current;
      const time = loopTime(beats, channel.start, program.loopBeats);
      const t = easeTime(time, channel.easing, program.loopBeats);
      instance.encode(encoder, t);

      let source = target;
      let destination = scratch;
      for (const { index, postEffects } of slots) {
        const postEffect = postEffects.sync(channel.postEffects[index]);
        if (postEffect !== undefined) {
          postEffect.instance.encode(encoder, t, source, destination);
          const drawn = destination;
          destination = source;
          source = drawn;
        }
      }
      if (source !== target) {
        encoder.copyTextureToTexture(copySource, copyDestination, copySize);
      }
    },
  };
}
