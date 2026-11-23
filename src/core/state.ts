import type { Channel, Layers } from "./channel.ts";
import type { Clock } from "./clock.ts";
import type { Output } from "./output.ts";
import type { UiChannel } from "./ui.ts";

/** The whole state of the core. */
export type CoreState = {
  readonly clock: Clock;
  readonly channels: readonly Channel[];
  readonly layers: Layers;
  readonly output: Output;
  readonly ui: UiChannel;
};
