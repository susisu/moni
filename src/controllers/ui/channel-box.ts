import { type BlendMode, type Channel, type Layers, loopTime } from "../../core/channel.ts";
import type { Clock } from "../../core/clock.ts";
import type { EasingCurve, SegmentBeats } from "../../core/easing.ts";
import type { VideoProgram } from "../../video-program.ts";
import type { ChannelParameter, KeyboardSelection } from "../keyboard.ts";
import { boxElement, type Box, createPostEffectText, row } from "./box.ts";
import {
  createBar,
  createBeatPie,
  createClassToggle,
  createHighlight,
  createText,
} from "./views.ts";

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
  selection: KeyboardSelection,
): Box {
  const program = createText("ui-program", (value: VideoProgram) => value.name);
  const pie = createBeatPie();
  const loopBeats = createText("", (value: number) => String(value));
  const opacity = createBar();
  const blendMode = createText("", (mode: BlendMode) => mode);
  const curve = createText("", (value: EasingCurve) => CURVE_LABELS[value]);
  const segmentBeats = createText("", (value: SegmentBeats) => String(value));
  const strength = createBar();
  const macro = createBar();
  const postEffect1 = createPostEffectText();
  const postEffect2 = createPostEffectText();
  const postEffect3 = createPostEffectText();
  // Numbered from 1 at the bottom.
  const layer = createText("", (position: number) => String(position + 1));

  // The program is in the header, so only its name is highlighted.
  const rows: { readonly [P in ChannelParameter]: HTMLElement } = {
    program: program.element,
    opacity: row("opa", opacity.element),
    blendMode: row("blend", blendMode.element),
    easing: row("ease", curve.element, "/", segmentBeats.element),
    easingStrength: row("str", strength.element),
    macro: row("macro", macro.element),
    postEffect1: row("fx1", postEffect1.element),
    postEffect2: row("fx2", postEffect2.element),
    postEffect3: row("fx3", postEffect3.element),
    layer: row("lyr", layer.element),
  };
  const element = boxElement(
    "ui-channel-box",
    [String(index + 1), program.element, pie.element, loopBeats.element],
    [
      [rows.opacity, rows.blendMode, rows.easing, rows.easingStrength, rows.macro],
      [rows.postEffect1, rows.postEffect2, rows.postEffect3, rows.layer],
    ],
  );
  const boxSelected = createClassToggle(element, "ui-box-selected");
  const highlight = createHighlight(rows);

  return {
    element,
    update: () => {
      program.set(channel.program);
      pie.set(
        loopTime(clock.beats, channel.start, channel.program.loopBeats),
        channel.program.loopBeats,
      );
      loopBeats.set(channel.program.loopBeats);
      opacity.set(channel.opacity);
      blendMode.set(channel.blendMode);
      curve.set(channel.easing.curve);
      segmentBeats.set(channel.easing.segmentBeats);
      strength.set(channel.easing.strength);
      macro.set(channel.macro);
      postEffect1.set(channel.postEffectSlots[0]?.postEffect);
      postEffect2.set(channel.postEffectSlots[1]?.postEffect);
      postEffect3.set(channel.postEffectSlots[2]?.postEffect);
      layer.set(layers.order.indexOf(index));

      const selected = selection.target === "channel" && selection.channel === index;
      boxSelected.set(selected);
      highlight.set(selected ? selection.parameter : undefined);
    },
  };
}
