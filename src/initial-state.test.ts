import { describe, expect, it } from "vitest";

import { INITIAL_STATE } from "./initial-state.ts";
import { restoreState } from "./persistence.ts";
import { postEffects } from "./post-effects/index.ts";
import { videoPrograms } from "./video-programs/index.ts";

describe("INITIAL_STATE", () => {
  it("can be restored with the programs and the post effects", () => {
    expect(() => restoreState(INITIAL_STATE, videoPrograms, postEffects)).not.toThrow();
  });
});
