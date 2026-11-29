import type { PostEffectSlot } from "./core/channel.ts";
import { createInstanceSync } from "./instance-sync.ts";
import type { PostEffect, PostEffectEnv } from "./post-effect.ts";

export type PostEffectChain = {
  /**
   * Encodes commands that apply the post effects in the enabled slots to the target in order, at
   * `t`, the time in beats.
   */
  readonly encode: (
    encoder: GPUCommandEncoder,
    t: number,
    postEffectSlots: ReadonlyArray<Readonly<PostEffectSlot>>,
  ) => void;
};

/**
 * Creates a chain of `slotCount` slots of post effects, which applies them to `target` in place.
 * `target` must be usable as both the source and the target of post effects, and as the
 * destination of a copy.
 */
export function createPostEffectChain(
  device: GPUDevice,
  target: GPUTexture,
  slotCount: number,
): PostEffectChain {
  const env: PostEffectEnv = { device };
  const slots = Array.from({ length: slotCount }, (_, index) => ({
    index,
    instances: createInstanceSync(async (postEffect: PostEffect) => await postEffect.create(env)),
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
    encode: (encoder, t, postEffectSlots) => {
      let source = target;
      let destination = scratch;
      for (const { index, instances } of slots) {
        const slot = postEffectSlots[index];
        // Synced even while the slot is disabled, so that enabling it takes effect immediately.
        const postEffect = instances.sync(slot?.postEffect);
        if (postEffect !== undefined && slot?.enabled === true) {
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
