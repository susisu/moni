import { describe, expect, it } from "vitest";

import { videoPrograms } from "./index.ts";

describe("videoPrograms", () => {
  it("has unique ids", () => {
    const ids = videoPrograms.map((program) => program.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
