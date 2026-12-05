import { describe, expect, it } from "vitest";

import { cube, dodecahedron, icosahedron, octahedron, tetrahedron } from "./platonic-solids.ts";

describe.each([
  { name: "tetrahedron", solid: tetrahedron, vertices: 4, edges: 6 },
  { name: "cube", solid: cube, vertices: 8, edges: 12 },
  { name: "octahedron", solid: octahedron, vertices: 6, edges: 12 },
  { name: "dodecahedron", solid: dodecahedron, vertices: 20, edges: 30 },
  { name: "icosahedron", solid: icosahedron, vertices: 12, edges: 30 },
])("$name", ({ solid, vertices, edges }) => {
  it(`has ${vertices} vertices and ${edges} edges`, () => {
    expect(solid.vertices).toHaveLength(vertices);
    expect(solid.edges).toHaveLength(edges);
  });
});
