import assert from "node:assert/strict";
import test from "node:test";
import {
  boulder01Indices,
  boulder01Normals,
  boulder01Positions,
  boulder01TriangleCount,
  boulder01Uvs,
  boulder01VertexCount,
} from "../src/maps/generated/boulder-01-data.ts";
import { rockFace01Indices, rockFace01Normals, rockFace01Positions } from "../src/maps/generated/rock-face-01-data.ts";
import { caveBoulderModulePlacements, cavePointInPolygon, caveRockModulePlacements, caveWalkPrisms } from "../src/maps/cave-geology.ts";
import { caveSideQuadIndices, caveTopFanIndices } from "../src/maps/world.ts";

type V3 = readonly [number, number, number];
const subtract = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const leftHandedFace = (a: V3, b: V3, c: V3): V3 => {
  const rh = cross(subtract(b, a), subtract(c, a));
  return [-rh[0], -rh[1], -rh[2]];
};

test("cave top and side indices face their explicit normals in Babylon left-handed space", () => {
  const topVertices: V3[] = [[0, 0, 0], [-1, 0, -1], [-1, 0, 1], [1, 0, 1], [1, 0, -1]];
  const top = caveTopFanIndices(4);
  for (let index = 0; index < top.length; index += 3) {
    assert.ok(dot(leftHandedFace(topVertices[top[index]], topVertices[top[index + 1]], topVertices[top[index + 2]]), [0, 1, 0]) > 0);
  }

  const sideVertices: V3[] = [[-1, -2, -1], [-1, -2, 1], [-1, 0, 1], [-1, 0, -1]];
  const side = caveSideQuadIndices(0);
  for (let index = 0; index < side.length; index += 3) {
    assert.ok(dot(leftHandedFace(sideVertices[side[index]], sideVertices[side[index + 1]], sideVertices[side[index + 2]]), [-1, 0, 0]) > 0);
  }
});

test("converted Rock Face 01 front winding agrees with its mirrored normals", () => {
  let aligned = 0;
  let opposed = 0;
  for (let index = 0; index < rockFace01Indices.length; index += 3) {
    const ids = rockFace01Indices.slice(index, index + 3);
    const vertices = ids.map((id): V3 => [
      rockFace01Positions[id * 3],
      rockFace01Positions[id * 3 + 1],
      rockFace01Positions[id * 3 + 2],
    ]);
    const normal = ids.reduce<V3>((sum, id) => [
      sum[0] + rockFace01Normals[id * 3],
      sum[1] + rockFace01Normals[id * 3 + 1],
      sum[2] + rockFace01Normals[id * 3 + 2],
    ], [0, 0, 0]);
    if (dot(leftHandedFace(vertices[0], vertices[1], vertices[2]), normal) > 0) aligned += 1;
    else opposed += 1;
  }
  assert.ok(aligned / (aligned + opposed) > .99, `${aligned} aligned, ${opposed} opposed`);
});

test("Boulder 01 retains UInt32-range streams and a closed manifold surface", () => {
  assert.equal(boulder01VertexCount, 67_042);
  assert.equal(boulder01TriangleCount, 66_122);
  assert.equal(boulder01Positions.length, boulder01VertexCount * 3);
  assert.equal(boulder01Normals.length, boulder01Positions.length);
  assert.equal(boulder01Uvs.length, boulder01VertexCount * 2);
  assert.equal(boulder01Indices.length, boulder01TriangleCount * 3);
  assert.ok(boulder01Indices.reduce((maximum, index) => Math.max(maximum, index), 0) > 65_535, "asset must not be truncated to Uint16 index range");
  assert.ok(boulder01Indices.every((index) => Number.isInteger(index) && index >= 0 && index < boulder01VertexCount));

  const merged = new Map<string, number>();
  const uniqueByVertex = Array.from({ length: boulder01VertexCount }, (_, vertex) => {
    const start = vertex * 3;
    const key = boulder01Positions.slice(start, start + 3).map((value) => Math.round(value * 100_000)).join(":");
    let unique = merged.get(key);
    if (unique === undefined) {
      unique = merged.size;
      merged.set(key, unique);
    }
    return unique;
  });
  const edgeIncidence = new Map<string, number>();
  for (let index = 0; index < boulder01Indices.length; index += 3) {
    const triangle = boulder01Indices.slice(index, index + 3).map((vertex) => uniqueByVertex[vertex]);
    for (const [a, b] of [[triangle[0], triangle[1]], [triangle[1], triangle[2]], [triangle[2], triangle[0]]] as const) {
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      edgeIncidence.set(key, (edgeIncidence.get(key) ?? 0) + 1);
    }
  }
  assert.equal(merged.size, 33_063);
  assert.equal(edgeIncidence.size, 99_183);
  assert.ok([...edgeIncidence.values()].every((incidence) => incidence === 2), "every merged edge must have exactly two incident faces");
});

test("cave rock counts and route contact supports stay fixed", () => {
  assert.equal(caveBoulderModulePlacements.length, 10);
  assert.equal(caveRockModulePlacements.length, 13);
  for (const placement of caveBoulderModulePlacements) {
    assert.ok(placement.scale[0] > 0);
    assert.equal(placement.scale[0], placement.scale[1]);
    assert.equal(placement.scale[1], placement.scale[2]);
  }

  const localMaxY = boulder01Positions.reduce((maximum, value, index) => index % 3 === 1 ? Math.max(maximum, value) : maximum, -Infinity);
  for (const [name, walkTop] of [["middle-route-hero", 0], ["raised-landing-hero", 1], ["south-shelf-hero", 0]] as const) {
    const placement = caveBoulderModulePlacements.find((candidate) => candidate.name === name);
    assert.ok(placement);
    assert.ok(placement.position[1] + localMaxY * placement.scale[1] < walkTop, `${name} must remain below its walk top`);
  }

  const contacts = [
    ["spawn", -.7, -.8, "base"],
    ["bridgeSouthEnd", -3.4, -5.2, "base"],
    ["bridgeNorthEnd", -3.4, -1.6, "base"],
    ["stairLowerCenter", .815409, .104721, "base"],
    ["stairUpperCenter", 2.784591, 2.095279, "upper"],
    ["stairLowerLeftCorner", .282224, .632181, "base"],
    ["stairLowerRightCorner", 1.348594, -.422739, "base"],
    ["stairUpperLeftCorner", 2.251406, 2.622739, "upper"],
    ["stairUpperRightCorner", 3.317776, 1.567819, "upper"],
  ] as const;
  for (const [name, x, z, role] of contacts) {
    const supports = caveWalkPrisms.filter((prism) => prism.walk === role && cavePointInPolygon(x, z, prism.outline));
    assert.equal(supports.length, 1, `${name} must have exactly one ${role} prism support`);
  }
});
