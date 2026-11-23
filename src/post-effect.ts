export type PostEffect = {
  /** Identifies the post effect in the saved state. Unique among the post effects in the library. */
  readonly id: string;
  /** The name shown in the UI. */
  readonly name: string;
  readonly create: (env: PostEffectEnv) => Promise<PostEffectInstance>;
};

export type PostEffectEnv = {
  readonly device: GPUDevice;
};

export type PostEffectInstance = {
  /**
   * Encodes commands that draw `source` with the effect applied to `target` at `t`, the time in
   * beats. `t` jumps back by a multiple of 8 at the end of a loop, so the effect should be periodic
   * with a period that divides 8 beats.
   *
   * `source` and `target` are textures of the same size as the screen, in `CHANNEL_FORMAT`, with
   * premultiplied alpha. They are always two fixed textures, in either order, so objects for each of
   * them can be created on the first call and reused.
   */
  readonly encode: (
    encoder: GPUCommandEncoder,
    t: number,
    source: GPUTexture,
    target: GPUTexture,
  ) => void;
  readonly destroy: () => void;
};
