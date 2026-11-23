/** How long the frames are counted for each measurement. */
const WINDOW_MS = 1000;

export type FpsMeter = {
  /** The frame rate measured in the last window, or `undefined` until the first window ends. */
  readonly fps: number | undefined;
  /** Counts a frame at `time`. Call this on every frame. */
  readonly tick: (time: DOMHighResTimeStamp) => void;
};

/** Creates a meter that measures the frame rate once a second. */
export function createFpsMeter(): FpsMeter {
  let fps: number | undefined = undefined;
  let windowStart: DOMHighResTimeStamp | undefined = undefined;
  let frames = 0;
  return {
    get fps() {
      return fps;
    },
    tick: (time) => {
      if (windowStart === undefined) {
        windowStart = time;
        return;
      }
      frames += 1;
      const elapsedMs = time - windowStart;
      if (elapsedMs >= WINDOW_MS) {
        fps = (frames * 1000) / elapsedMs;
        windowStart = time;
        frames = 0;
      }
    },
  };
}
