import type { SavedState } from "./persistence.ts";

export const INITIAL_STATE: SavedState = {
  version: 1,
  bpm: 120,
  channels: [
    {
      program: "coral-reef",
      opacity: 1,
      blendMode: "screen",
      easing: { curve: "inOut", strength: 0, segmentBeats: 8 },
      macro: 1,
      postEffectSlots: [
        { postEffect: null, enabled: false },
        { postEffect: null, enabled: false },
        { postEffect: null, enabled: false },
      ],
    },
    {
      program: "fish-school",
      opacity: 1,
      blendMode: "screen",
      easing: { curve: "inOut", strength: 0, segmentBeats: 8 },
      macro: 1,
      postEffectSlots: [
        { postEffect: null, enabled: false },
        { postEffect: null, enabled: false },
        { postEffect: null, enabled: false },
      ],
    },
    {
      program: "anime-eye",
      opacity: 1,
      blendMode: "add",
      easing: { curve: "inOut", strength: 0, segmentBeats: 8 },
      macro: 0,
      postEffectSlots: [
        { postEffect: null, enabled: false },
        { postEffect: null, enabled: false },
        { postEffect: null, enabled: false },
      ],
    },
    {
      program: "contour-lines",
      opacity: 0,
      blendMode: "screen",
      easing: { curve: "inOut", strength: 0, segmentBeats: 8 },
      macro: 0,
      postEffectSlots: [
        { postEffect: null, enabled: false },
        { postEffect: null, enabled: false },
        { postEffect: null, enabled: false },
      ],
    },
    {
      program: "text-1",
      opacity: 0,
      blendMode: "screen",
      easing: { curve: "inOut", strength: 0, segmentBeats: 8 },
      macro: 0,
      postEffectSlots: [
        { postEffect: null, enabled: false },
        { postEffect: null, enabled: false },
        { postEffect: null, enabled: false },
      ],
    },
  ],
  layers: [0, 1, 2, 3, 4],
  output: {
    postEffectSlots: [
      { postEffect: "random-glitch", enabled: true },
      { postEffect: null, enabled: false },
      { postEffect: null, enabled: false },
      { postEffect: null, enabled: false },
      { postEffect: null, enabled: false },
    ],
  },
  ui: { opacity: 1, blendMode: "difference" },
};
