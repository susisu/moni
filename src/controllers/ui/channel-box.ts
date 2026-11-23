import { type BlendMode, type Channel, type Layers, loopTime } from "../../core/channel.ts";
import type { Clock } from "../../core/clock.ts";
import type { EasingCurve, SegmentBeats } from "../../core/easing.ts";
import type { VideoProgram } from "../../video-program.ts";
import { boxElement, type Box, createPostEffectText, row } from "./box.ts";
import { createBar, createBeatPie, createText } from "./views.ts";

const CURVE_LABELS: { readonly [C in EasingCurve]: string } = {
  inOut: "in-out",
  in: "in",
  out: "out",
};

/** Creates a box that shows the parameters of the channel at `index`, and its time in the loop. */
export function createChannelBox(
  index: number,
  channel: Readonly<Channel>,
  clock: Readonly<Clock>,
  layers: Readonly<Layers>,
): Box {
  const program = createText("ui-program", (value: VideoProgram) => value.name);
  const pie = createBeatPie();
  const loopBeats = createText("", (value: number) => String(value));
  const opacity = createBar();
  const blendMode = createText("", (mode: BlendMode) => mode);
  // Numbered from 1 at the bottom.
  const layer = createText("", (position: number) => String(position + 1));
  const curve = createText("", (value: EasingCurve) => CURVE_LABELS[value]);
  const segmentBeats = createText("", (value: SegmentBeats) => String(value));
  const strength = createBar();
  const postEffects = channel.postEffects.map(() => createPostEffectText());

  return {
    element: boxElement(
      "ui-channel-box",
      [String(index + 1), program.element, pie.element, loopBeats.element],
      [
        [
          row("opa", opacity.element),
          row("blend", blendMode.element),
          row("layer", layer.element),
          row("ease", curve.element, "/", segmentBeats.element),
          row("str", strength.element),
        ],
        postEffects.map((postEffect, slot) => row(`fx${slot + 1}`, postEffect.element)),
      ],
    ),
    update: () => {
      program.set(channel.program);
      pie.set(
        loopTime(clock.beats, channel.start, channel.program.loopBeats),
        channel.program.loopBeats,
      );
      loopBeats.set(channel.program.loopBeats);
      opacity.set(channel.opacity);
      blendMode.set(channel.blendMode);
      layer.set(layers.order.indexOf(index));
      curve.set(channel.easing.curve);
      segmentBeats.set(channel.easing.segmentBeats);
      strength.set(channel.easing.strength);
      for (let slot = 0; slot < postEffects.length; slot++) {
        postEffects[slot]?.set(channel.postEffects[slot]);
      }
    },
  };
}
