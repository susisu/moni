export type Vector3 = readonly [number, number, number];

export type Solid = {
  /** Positions of the vertices, at distance 1 from the center. */
  readonly vertices: readonly Vector3[];
  /** Pairs of indices of the vertices at both ends of each edge. */
  readonly edges: ReadonlyArray<readonly [number, number]>;
};

const PHI = (1 + Math.sqrt(5)) / 2;
const SIGNS = [1, -1];

function normalize([x, y, z]: Vector3): Vector3 {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

function distance(a: Vector3, b: Vector3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function cyclicPermutations([x, y, z]: Vector3): Vector3[] {
  return [
    [x, y, z],
    [z, x, y],
    [y, z, x],
  ];
}

/** Makes a regular polyhedron from its vertices. Its edges are the shortest lines between them. */
function regularPolyhedron(points: readonly Vector3[]): Solid {
  const vertices = points.map((point) => normalize(point));
  const pairs = vertices.flatMap((a, i) =>
    vertices
      .slice(i + 1)
      .map((b, k): readonly [number, number, number] => [i, i + 1 + k, distance(a, b)]),
  );
  const shortest = Math.min(...pairs.map(([, , d]) => d));
  const edges = pairs
    .filter(([, , d]) => d < shortest * (1 + 1e-6))
    .map(([i, j]): readonly [number, number] => [i, j]);
  return { vertices, edges };
}

const cubeVertices: Vector3[] = SIGNS.flatMap((x) =>
  SIGNS.flatMap((y) => SIGNS.map((z): Vector3 => [x, y, z])),
);

export const tetrahedron: Solid = regularPolyhedron([
  [1, 1, 1],
  [1, -1, -1],
  [-1, 1, -1],
  [-1, -1, 1],
]);

export const cube: Solid = regularPolyhedron(cubeVertices);

export const octahedron: Solid = regularPolyhedron(
  SIGNS.flatMap((s) => cyclicPermutations([s, 0, 0])),
);

export const dodecahedron: Solid = regularPolyhedron([
  ...cubeVertices,
  ...SIGNS.flatMap((a) => SIGNS.flatMap((b) => cyclicPermutations([0, a / PHI, b * PHI]))),
]);

export const icosahedron: Solid = regularPolyhedron(
  SIGNS.flatMap((a) => SIGNS.flatMap((b) => cyclicPermutations([0, a, b * PHI]))),
);
