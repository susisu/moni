import type { VideoProgram } from "../video-program.ts";

export type Channel = {
  /** The beat at which the loop of the program starts. */
  start: number;
  program: VideoProgram;
};

export function createChannel(program: VideoProgram): Channel {
  return { start: 0, program };
}

/** Returns the time in beats from the start of the current loop, which is in [0, loopBeats). */
export function loopTime(beats: number, start: number, loopBeats: number): number {
  return (((beats - start) % loopBeats) + loopBeats) % loopBeats;
}
