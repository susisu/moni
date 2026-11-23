import { describe, expect, it } from "vitest";

import { createUiChannel, createUiChannelControls } from "./ui.ts";

describe("createUiChannelControls", () => {
  it("sets the opacity", () => {
    const ui = createUiChannel();
    const controls = createUiChannelControls(ui);
    controls.setOpacity(0.25);
    expect(ui.opacity).toBe(0.25);
    expect(controls.getOpacity()).toBe(0.25);
  });

  it("clamps the opacity to [0, 1]", () => {
    const ui = createUiChannel();
    const controls = createUiChannelControls(ui);
    controls.setOpacity(1.5);
    expect(ui.opacity).toBe(1);
    controls.setOpacity(-0.5);
    expect(ui.opacity).toBe(0);
  });

  it("switches the blend mode", () => {
    const ui = createUiChannel();
    const controls = createUiChannelControls(ui);
    controls.stepBlendMode(1);
    expect(ui.blendMode).toBe("add");
    controls.stepBlendMode(-2);
    expect(ui.blendMode).toBe("difference");
  });
});
