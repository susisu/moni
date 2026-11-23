import { type Channel, loopTime } from "./core/channel.ts";
import { easeTime } from "./core/easing.ts";
import type { VideoProgram, VideoProgramInstance } from "./video-program.ts";

export type ChannelRenderer = {
  /** Encodes commands that draw the channel at `beats` on the clock. */
  readonly encode: (encoder: GPUCommandEncoder, beats: number) => void;
};

/**
 * Creates a renderer that draws `channel` to `target` with an instance of its program. It draws
 * nothing until the first instance is created.
 */
export function createChannelRenderer(
  device: GPUDevice,
  channel: Channel,
  target: GPUTexture,
): ChannelRenderer {
  let current:
    | { readonly program: VideoProgram; readonly instance: VideoProgramInstance }
    | undefined = undefined;
  // The program to switch to, whose instance is being created.
  let requested: VideoProgram | undefined = undefined;

  const request = (program: VideoProgram): void => {
    requested = program;
    program.create({ device, target }).then(
      (instance) => {
        if (requested !== program) {
          instance.destroy();
          return;
        }
        current?.instance.destroy();
        current = { program, instance };
        requested = undefined;
      },
      (error: unknown) => {
        // Leaves `requested` as it is so that the creation is not retried on every frame.
        // oxlint-disable-next-line no-console
        console.error("Failed to create a video program", error);
      },
    );
  };

  return {
    encode: (encoder, beats) => {
      if (channel.program === current?.program) {
        requested = undefined;
      } else if (channel.program !== requested) {
        request(channel.program);
      }
      if (current === undefined) {
        return;
      }
      const { program, instance } = current;
      const time = loopTime(beats, channel.start, program.loopBeats);
      instance.encode(encoder, easeTime(time, channel.easing, program.loopBeats));
    },
  };
}
