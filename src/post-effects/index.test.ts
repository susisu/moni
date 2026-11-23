import { describe, expect, it } from "vitest";

import { postEffects } from "./index.ts";

describe("postEffects", () => {
  it("has unique ids", () => {
    const ids = postEffects.map((postEffect) => postEffect.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
