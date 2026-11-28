import assert from "node:assert/strict";
import test from "node:test";
import { pathUvFromWorldPosition } from "../src/maps/world.ts";

const effective = ([u, v]: readonly [number, number], uScale: number, vScale: number) => [u * uScale, v * vScale];

test("path UVs keep one effective tile per 1.25 world units", () => {
  const tile = 1.25;
  for (const sample of [
    { x: 0, z: 0, uScale: 4, vScale: 4 },
    { x: 2.75, z: -.875, uScale: 4, vScale: 4 },
    { x: 2.75, z: -.875, uScale: 1, vScale: 1 },
    { x: 2.75, z: -.875, uScale: 9, vScale: 9 },
    { x: 2.75, z: -.875, uScale: 3, vScale: 3 },
    { x: 2.75, z: -.875, uScale: 10, vScale: 10 },
    { x: 2.75, z: -.875, uScale: 2.5, vScale: .5 },
    { x: 2.75, z: .775, uScale: 4, vScale: 4 },
  ]) {
    const [u, v] = effective(pathUvFromWorldPosition(sample.x, sample.z, sample.uScale, sample.vScale), sample.uScale, sample.vScale);
    assert.ok(Math.abs(u - sample.x / tile) < 1e-12, "effective U density survives the material transform");
    assert.ok(Math.abs(v - sample.z / tile) < 1e-12, "effective V density survives the material transform");
  }
  const resampled = [0, .28, .56, .84, 1.12, 1.4, 1.68, 1.96, 2.24, 2.52, 2.75];
  const endpoints = resampled.map(x => effective(pathUvFromWorldPosition(x, -.875, 4, 4), 4, 4));
  assert.equal(endpoints.at(-1)![0] - endpoints[0][0], 2.75 / tile);
});
