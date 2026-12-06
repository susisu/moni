import type { VideoProgram } from "../video-program.ts";
import { beatingHeart } from "./beating-heart.ts";
import { bonfire } from "./bonfire.ts";
import { cloudBlobs } from "./cloud-blobs.ts";
import { contourLines } from "./contour-lines.ts";
import { coralReef } from "./coral-reef.ts";
import { crabParty } from "./crab-party.ts";
import { deepGlow } from "./deep-glow.ts";
import { dotMorph } from "./dot-morph.ts";
import { fallenLeaves } from "./fallen-leaves.ts";
import { fishSchool } from "./fish-school.ts";
import { harmonograph } from "./harmonograph.ts";
import { isoBlocks } from "./iso-blocks.ts";
import { lowPolyTerrain } from "./low-poly-terrain.ts";
import { petalWind } from "./petal-wind.ts";
import { polygonTunnel } from "./polygon-tunnel.ts";
import { popDots } from "./pop-dots.ts";
import { pulsingFrame } from "./pulsing-frame.ts";
import { ripples } from "./ripples.ts";
import { scopeWave } from "./scope-wave.ts";
import { shrimpParty } from "./shrimp-party.ts";
import { snowMelt } from "./snow-melt.ts";
import { sunburst } from "./sunburst.ts";
import { text1, text2, text3 } from "./text.ts";
import { tileWave } from "./tile-wave.ts";
import { triangleFlip } from "./triangle-flip.ts";
import { triangleRing } from "./triangle-ring.ts";
import { wavyStripes } from "./wavy-stripes.ts";
import { wireframeSolids } from "./wireframe-solids.ts";

/** The video programs that a channel switches between, in order. */
export const videoPrograms: readonly VideoProgram[] = [
  contourLines,
  harmonograph,
  polygonTunnel,
  wireframeSolids,
  dotMorph,
  sunburst,
  popDots,
  wavyStripes,
  lowPolyTerrain,
  isoBlocks,
  triangleFlip,
  petalWind,
  cloudBlobs,
  fallenLeaves,
  bonfire,
  snowMelt,
  coralReef,
  fishSchool,
  deepGlow,
  crabParty,
  shrimpParty,
  text1,
  text2,
  text3,

  // The programs below are to be removed.
  triangleRing,
  tileWave,
  beatingHeart,
  scopeWave,
  pulsingFrame,
  ripples,
];
