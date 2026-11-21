import type { VideoProgram } from "../video-program.ts";
import type { Clock } from "./clock.ts";

export const CHANNEL_COUNT = 4;

export type BlendMode = "normal" | "add" | "multiply" | "screen" | "difference";

export type Channel = {
  /** The beat at which the loop of the program starts. */
  start: number;
  program: VideoProgram;
  /** Opacity in [0, 1] at which the channel is composited. */
  opacity: number;
  blendMode: BlendMode;
};

export function createChannel(program: VideoProgram, opacity: number): Channel {
  return { start: 0, program, opacity, blendMode: "normal" };
}

/** Returns the time in beats from the start of the current loop, which is in [0, loopBeats). */
export function loopTime(beats: number, start: number, loopBeats: number): number {
  return (((beats - start) % loopBeats) + loopBeats) % loopBeats;
}

/** Returns the start of a channel restarted at `beats`, the largest multiple of 8 not above it. */
export function startOnRestart(beats: number): number {
  return Math.floor(beats / 8) * 8;
}

/** Operations on the channels, through which controllers change them. */
export type ChannelControls = {
  readonly restart: (index: number) => void;
};

export function createChannelControls(channels: readonly Channel[], clock: Clock): ChannelControls {
  const getChannel = (index: number): Channel => {
    const channel = channels[index];
    if (channel === undefined) {
      throw new RangeError(`No channel at index ${index}`);
    }
    return channel;
  };
  return {
    restart: (index) => {
      getChannel(index).start = startOnRestart(clock.beats);
    },
  };
}
