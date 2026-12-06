import { createChannelRenderer } from "./channel-renderer.ts";
import { createCompositor } from "./compositor.ts";
import { startKeyboardController } from "./controllers/keyboard.ts";
import { createUiContent } from "./controllers/ui/content.ts";
import {
  CHANNEL_COUNT,
  createChannel,
  createChannelControls,
  createLayers,
} from "./core/channel.ts";
import { advanceBeats, createClock, createClockControls } from "./core/clock.ts";
import { createOutput, createOutputControls } from "./core/output.ts";
import type { CoreState } from "./core/state.ts";
import { createUiChannel, createUiChannelControls } from "./core/ui.ts";
import { createFpsMeter } from "./fps-meter.ts";
import { requestDevice } from "./gpu.ts";
import { copyStateToClipboard, loadState, startAutoSave } from "./persistence.ts";
import { postEffects } from "./post-effects/index.ts";
import { startTicker } from "./ticker.ts";
import { createUiRenderer } from "./ui-renderer.ts";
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

const initialProgram = videoPrograms[0];
if (initialProgram === undefined) {
  throw new Error("No video programs");
}
const state: CoreState = loadState(videoPrograms, postEffects) ?? {
  clock: createClock(),
  channels: Array.from({ length: CHANNEL_COUNT }, (_, i) =>
    createChannel(initialProgram, i === 0 ? 1 : 0),
  ),
  layers: createLayers(CHANNEL_COUNT),
  output: createOutput(),
  ui: createUiChannel(),
};
const { clock, channels, layers, output, ui } = state;
startAutoSave(state);
globalThis.addEventListener("keydown", (event) => {
  if (event.code === "IntlRo" && event.ctrlKey && event.altKey && !event.repeat) {
    copyStateToClipboard(state);
  }
});
const keyboard = startKeyboardController(
  createClockControls(clock),
  createChannelControls(channels, layers, clock, videoPrograms, postEffects),
  createOutputControls(output, postEffects),
  createUiChannelControls(ui),
);
const renderers = channels.map((channel, i) => {
  const target = compositor.channelTextures[i];
  if (target === undefined) {
    throw new Error(`No texture for channel ${i}`);
  }
  return createChannelRenderer({ device, screen: canvas, target }, channel);
});
const uiRenderer = createUiRenderer(device, canvas, compositor.uiTexture);
const fpsMeter = createFpsMeter();
const uiContent = createUiContent(uiRenderer.container, {
  clock,
  channels,
  layers,
  output,
  ui,
  selection: keyboard.selection,
  fpsMeter,
});
// oxlint-disable-next-line typescript/no-floating-promises, unicorn/prefer-top-level-await -- `ready` never rejects, and the page must not wait for it.
uiRenderer.ready.then(() => {
  compositor.setPreviewRects(uiContent.channelBoxes.map((box) => uiRenderer.measure(box)));
});

// Reused on every frame to avoid allocations.
const commandBuffers: GPUCommandBuffer[] = [];

let lastTime: DOMHighResTimeStamp | undefined = undefined;
startTicker((time) => {
  fpsMeter.tick(time);
  keyboard.update(time);

  const elapsedMs = lastTime === undefined ? 0 : time - lastTime;
  lastTime = time;
  clock.beats = advanceBeats(clock.beats, clock.bpm, clock.rate, elapsedMs);
  uiContent.update();

  if (deviceLost) {
    return;
  }
  const encoder = device.createCommandEncoder();
  for (const renderer of renderers) {
    renderer.encode(encoder, clock.beats);
  }
  uiRenderer.encode();
  compositor.encode(encoder, channels, layers.order, output, ui, clock.beats);
  commandBuffers[0] = encoder.finish();
  device.queue.submit(commandBuffers);
});
