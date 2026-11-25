export type VideoProgram = {
  /** Identifies the program in the saved state. Unique among the programs in the library. */
  readonly id: string;
  /** The name shown in the UI. */
  readonly name: string;
  /** Length of the loop in beats. A multiple of 8. */
  readonly loopBeats: number;
  readonly create: (env: VideoProgramEnv) => Promise<VideoProgramInstance>;
};

export type VideoProgramEnv = {
  readonly device: GPUDevice;
  /** The canvas of the screen. Programs that use HTML in Canvas put their elements in it. */
  readonly screen: HTMLCanvasElement;
  /** The texture to draw to, of the same size as the screen. Its alpha is premultiplied. */
  readonly target: GPUTexture;
};

export type VideoProgramInstance = {
  /**
   * Encodes commands that draw the frame at `t`, the time in beats from the start of the loop,
   * which is in [0, loopBeats). `macro` is a value in [0, 1] that the program uses in its own way.
   */
  readonly encode: (encoder: GPUCommandEncoder, t: number, macro: number) => void;
  readonly destroy: () => void;
};
