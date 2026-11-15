import { advanceBeats, createClock } from "./core/clock.ts";
import { startTicker } from "./ticker.ts";

const canvas = document.getElementById("screen");
if (!(canvas instanceof HTMLCanvasElement)) {
  throw new TypeError("#screen must be a canvas element");
}

const clock = createClock();

let lastTime: DOMHighResTimeStamp | undefined = undefined;
startTicker((time) => {
  const elapsedMs = lastTime === undefined ? 0 : time - lastTime;
  lastTime = time;
  clock.beats = advanceBeats(clock.beats, clock.bpm, elapsedMs);
});
