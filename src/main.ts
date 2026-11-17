import { createCompositor } from "./compositor.ts";
import { advanceBeats, createClock } from "./core/clock.ts";
import { requestDevice } from "./gpu.ts";
import { createPlaceholderInput } from "./placeholder-input.ts";
import { startTicker } from "./ticker.ts";

const canvas = document.getElementById("screen");
if (!(canvas instanceof HTMLCanvasElement)) {
  throw new TypeError("#screen must be a canvas element");
}

const device = await requestDevice();
// Stops drawing when the device is lost. Recovery requires reloading the page.
let deviceLost = false;
// oxlint-disable-next-line typescript/no-floating-promises, unicorn/prefer-top-level-await -- `lost` never rejects, and resolves only when the device is lost.
device.lost.then((info) => {
  // oxlint-disable-next-line no-console
  console.error(`WebGPU device was lost: ${info.message}`);
  deviceLost = true;
});

const compositor = createCompositor(device, canvas);
const input = createPlaceholderInput(device, compositor.channelTexture);

const clock = createClock();

// Reused on every frame to avoid allocations.
const commandBuffers: GPUCommandBuffer[] = [];

let lastTime: DOMHighResTimeStamp | undefined = undefined;
startTicker((time) => {
  const elapsedMs = lastTime === undefined ? 0 : time - lastTime;
  lastTime = time;
  clock.beats = advanceBeats(clock.beats, clock.bpm, elapsedMs);

  if (deviceLost) {
    return;
  }
  const encoder = device.createCommandEncoder();
  input.encode(encoder, clock.beats);
  compositor.encode(encoder);
  commandBuffers[0] = encoder.finish();
  device.queue.submit(commandBuffers);
});
