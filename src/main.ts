import { createCompositor } from "./compositor.ts";
import { startKeyboardController } from "./controllers/keyboard.ts";
import {
  CHANNEL_COUNT,
  createChannel,
  createChannelControls,
  createLayers,
  loopTime,
} from "./core/channel.ts";
import { advanceBeats, createClock, createClockControls } from "./core/clock.ts";
import { easeTime } from "./core/easing.ts";
import { requestDevice } from "./gpu.ts";
import { startTicker } from "./ticker.ts";
import { videoPrograms } from "./video-programs/index.ts";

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

const clock = createClock();
const channels = Array.from({ length: CHANNEL_COUNT }, (_, i) =>
  i === 0 ? createChannel(videoPrograms.tileWave, 1) : createChannel(videoPrograms.triangleRing, 0),
);
const layers = createLayers(CHANNEL_COUNT);
const keyboard = startKeyboardController(
  createClockControls(clock),
  createChannelControls(channels, layers, clock),
);
const instances = await Promise.all(
  channels.map(async (channel, i) => {
    const target = compositor.channelTextures[i];
    if (target === undefined) {
      throw new Error(`No texture for channel ${i}`);
    }
    return { channel, instance: await channel.program.create({ device, target }) };
  }),
);

// Reused on every frame to avoid allocations.
const commandBuffers: GPUCommandBuffer[] = [];

let lastTime: DOMHighResTimeStamp | undefined = undefined;
startTicker((time) => {
  keyboard.update(time);

  const elapsedMs = lastTime === undefined ? 0 : time - lastTime;
  lastTime = time;
  clock.beats = advanceBeats(clock.beats, clock.bpm, clock.rate, elapsedMs);

  if (deviceLost) {
    return;
  }
  const encoder = device.createCommandEncoder();
  for (const { channel, instance } of instances) {
    const { loopBeats } = channel.program;
    const beats = loopTime(clock.beats, channel.start, loopBeats);
    instance.encode(encoder, easeTime(beats, channel.easing, loopBeats));
  }
  compositor.encode(encoder, channels, layers.order);
  commandBuffers[0] = encoder.finish();
  device.queue.submit(commandBuffers);
});
