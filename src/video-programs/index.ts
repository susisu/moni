import type { VideoProgram } from "../video-program.ts";
import { animeEye } from "./anime-eye.ts";
import { arcRings } from "./arc-rings.ts";
import { bathEggplants } from "./bath-eggplants.ts";
import { blackHole } from "./black-hole.ts";
import { bonfire } from "./bonfire.ts";
import { checkerTwist } from "./checker-twist.ts";
import { clione } from "./clione.ts";
import { cloudBlobs } from "./cloud-blobs.ts";
import { contourLines } from "./contour-lines.ts";
import { coralReef } from "./coral-reef.ts";
import { crabParty } from "./crab-party.ts";
import { deepGlow } from "./deep-glow.ts";
import { dotMorph } from "./dot-morph.ts";
import { fallenLeaves } from "./fallen-leaves.ts";
import { fishSchool } from "./fish-school.ts";
import { giantCursor } from "./giant-cursor.ts";
import { gummyBlocks } from "./gummy-blocks.ts";
import { hallucigenia } from "./hallucigenia.ts";
import { harmonograph } from "./harmonograph.ts";
import { isoBlocks } from "./iso-blocks.ts";
import { keyboardWave } from "./keyboard-wave.ts";
import { lowPolyTerrain } from "./low-poly-terrain.ts";
import { nixieTubes } from "./nixie-tubes.ts";
import { paperLayers } from "./paper-layers.ts";
import { petalWind } from "./petal-wind.ts";
import { plexus } from "./plexus.ts";
import { polygonTunnel } from "./polygon-tunnel.ts";
import { popDots } from "./pop-dots.ts";
import { rollingCubes } from "./rolling-cubes.ts";
import { shrimpParty } from "./shrimp-party.ts";
import { slicePanels } from "./slice-panels.ts";
import { slicedSphere } from "./sliced-sphere.ts";
import { snowMelt } from "./snow-melt.ts";
import { sunburst } from "./sunburst.ts";
import { text1, text2, text3 } from "./text.ts";
import { triangleFlip } from "./triangle-flip.ts";
import { voronoiCells } from "./voronoi-cells.ts";
import { wavyStripes } from "./wavy-stripes.ts";
import { windowTrails } from "./window-trails.ts";
import { wireframeSolids } from "./wireframe-solids.ts";

/** The video programs that a channel switches between, in order. */
export const videoPrograms: readonly VideoProgram[] = [
  contourLines,
  harmonograph,
  polygonTunnel,
  wireframeSolids,
  dotMorph,
  plexus,
  sunburst,
  popDots,
  wavyStripes,
  lowPolyTerrain,
  isoBlocks,
  triangleFlip,
  arcRings,
  voronoiCells,
  slicePanels,
  slicedSphere,
  checkerTwist,
  rollingCubes,
  paperLayers,
  petalWind,
  cloudBlobs,
  fallenLeaves,
  bonfire,
  snowMelt,
  coralReef,
  fishSchool,
  deepGlow,
  clione,
  crabParty,
  shrimpParty,
  hallucigenia,
  windowTrails,
  giantCursor,
  keyboardWave,
  nixieTubes,
  blackHole,
  gummyBlocks,
  bathEggplants,
  animeEye,
  text1,
  text2,
  text3,
];
