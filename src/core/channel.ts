import type { VideoProgram } from "../video-program.ts";

export const CHANNEL_COUNT = 4;

export type Channel = {
  /** The beat at which the loop of the program starts. */
  start: number;
  program: VideoProgram;
  /** Opacity in [0, 1] at which the channel is composited. */
  opacity: number;
};

export function createChannel(program: VideoProgram, opacity: number): Channel {
  return { start: 0, program, opacity };
}

/** Returns the time in beats from the start of the current loop, which is in [0, loopBeats). */
export function loopTime(beats: number, start: number, loopBeats: number): number {
  return (((beats - start) % loopBeats) + loopBeats) % loopBeats;
}
