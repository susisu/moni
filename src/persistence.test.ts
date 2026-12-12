import * as v from "valibot";
import { describe, expect, it } from "vitest";

import { createChannel } from "./core/channel.ts";
import type { CoreState } from "./core/state.ts";
import { restoreState, toSavedState } from "./persistence.ts";
import type { PostEffect } from "./post-effect.ts";
import type { VideoProgram } from "./video-program.ts";

const createProgram = (id: string): VideoProgram => ({
  id,
  name: id,
  loopBeats: 8,
  create: async () => await Promise.reject(new Error("Not implemented")),
});
const firstProgram = createProgram("first");
const secondProgram = createProgram("second");
const programs = [firstProgram, secondProgram];

const createPostEffect = (id: string): PostEffect => ({
  id,
  name: id,
  create: async () => await Promise.reject(new Error("Not implemented")),
});
const firstPostEffect = createPostEffect("first");
const secondPostEffect = createPostEffect("second");
const postEffects = [firstPostEffect, secondPostEffect];

const createState = (): CoreState => ({
  clock: { bpm: 128.5, rate: 1.05, beats: 37.25 },
  channels: [
    {
      start: 32,
      program: secondProgram,
      opacity: 0.4,
      blendMode: "add",
      easing: { curve: "out", strength: 0.7, segmentBeats: 2 },
      macro: 0.6,
      postEffectSlots: [
        { postEffect: undefined, enabled: true },
        { postEffect: secondPostEffect, enabled: false },
        { postEffect: firstPostEffect, enabled: true },
      ],
    },
    createChannel(firstProgram, 1),
    createChannel(firstProgram, 0),
    createChannel(firstProgram, 0),
    createChannel(firstProgram, 0),
  ],
  layers: { order: [2, 0, 4, 3, 1] },
  output: {
    postEffectSlots: [
      { postEffect: firstPostEffect, enabled: true },
      { postEffect: undefined, enabled: false },
      { postEffect: undefined, enabled: false },
      { postEffect: secondPostEffect, enabled: false },
      { postEffect: undefined, enabled: true },
    ],
  },
  ui: { opacity: 0.5, blendMode: "difference" },
});

describe("toSavedState", () => {
  it("writes the programs and the post effects as their ids", () => {
    const saved = toSavedState(createState());
    expect(saved.channels[0]?.program).toBe("second");
    expect(saved.channels[0]?.postEffectSlots).toStrictEqual([
      { postEffect: null, enabled: true },
      { postEffect: "second", enabled: false },
      { postEffect: "first", enabled: true },
    ]);
    expect(saved.output.postEffectSlots).toStrictEqual([
      { postEffect: "first", enabled: true },
      { postEffect: null, enabled: false },
      { postEffect: null, enabled: false },
      { postEffect: "second", enabled: false },
      { postEffect: null, enabled: true },
    ]);
  });
});

describe("restoreState", () => {
  it("restores the saved state, with the values that are not saved initialized", () => {
    const state = createState();
    const restored = restoreState(toSavedState(state), programs, postEffects);
    expect(restored).toStrictEqual({
      ...state,
      clock: { ...state.clock, rate: 1, beats: 0 },
      channels: state.channels.map((channel) => ({ ...channel, start: 0 })),
    });
    expect(restored.channels[0]?.program).toBe(secondProgram);
    expect(restored.channels[0]?.postEffectSlots[1]?.postEffect).toBe(secondPostEffect);
    expect(restored.channels[0]?.postEffectSlots[2]?.postEffect).toBe(firstPostEffect);
  });

  const saved = toSavedState(createState());
  const withFirstChannel = (channel: Readonly<Record<string, unknown>>): unknown => ({
    ...saved,
    channels: saved.channels.map((original, index) =>
      index === 0 ? { ...original, ...channel } : original,
    ),
  });

  const emptySlot = { postEffect: null, enabled: false };

  it.each<[string, unknown]>([
    ["data that is not an object", "state"],
    ["a different version", { ...saved, version: 2 }],
    ["a BPM out of the range", { ...saved, bpm: 0 }],
    ["a wrong number of channels", { ...saved, channels: saved.channels.slice(1) }],
    ["an unknown program", withFirstChannel({ program: "unknown" })],
    ["an opacity out of the range", withFirstChannel({ opacity: 1.5 })],
    ["a macro out of the range", withFirstChannel({ macro: -0.1 })],
    ["an unknown blend mode", { ...saved, ui: { ...saved.ui, blendMode: "overlay" } }],
    [
      "an unknown length of the easing segments",
      withFirstChannel({ easing: { curve: "inOut", strength: 0, segmentBeats: 3 } }),
    ],
    [
      "an unknown post effect",
      withFirstChannel({
        postEffectSlots: [emptySlot, { postEffect: "unknown", enabled: false }, emptySlot],
      }),
    ],
    [
      "a post effect slot that is neither enabled nor disabled",
      withFirstChannel({ postEffectSlots: [emptySlot, { postEffect: null }, emptySlot] }),
    ],
    [
      "a wrong number of post effect slots",
      { ...saved, output: { postEffectSlots: [emptySlot, emptySlot] } },
    ],
    ["layers that are not an order of the channels", { ...saved, layers: [0, 1, 1, 2] }],
  ])("throws for %s", (_, data) => {
    expect(() => restoreState(data, programs, postEffects)).toThrow(v.ValiError);
  });
});
