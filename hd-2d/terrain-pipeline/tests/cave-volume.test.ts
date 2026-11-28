import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import type { CaveVolumeLayer, CompiledMesh } from "../src/contracts.ts";
import { compileCaveVolume, sampleCaveAir, validateCaveVolume } from "../src/cave-volume.ts";

const fixture = (overrides: Partial<CaveVolumeLayer> = {}): CaveVolumeLayer => ({
  id: "cavity", type: "cave-volume", domain: { min: [-4, -4, -4], max: [4, 4, 4] }, voxelSize: .8, chunkSize: 3,
  chambers: [{ id: "room", center: [0, 0, 0], halfSize: [2.7, 2.4, 2.5], roundness: .8 }],
  rifts: [{ id: "passage", path: [[-3, 0, 0], [0, 0, 0], [3, -.4, 1]], radii: [1.1, 1.2, .9] }], blend: .25,
  materials: { floor: 3, wall: 1, ceiling: 1 }, ...overrides,
});

const triangles = (meshes: CompiledMesh[]) => meshes.flatMap(mesh => Array.from({ length: mesh.indices.length / 3 }, (_, index) => mesh.indices.slice(index * 3, index * 3 + 3).map(id => mesh.positions.slice(id * 3, id * 3 + 3) as [number, number, number])));
const pointKey = (point: number[]) => point.map(value => value.toFixed(7)).join(":");

test("closed cavity is one manifold across role and chunk mesh boundaries", () => {
  const meshes = compileCaveVolume(fixture({ rifts: [] }), 11), edges = new Map<string, number>();
  assert.ok(meshes.length > 3); assert.deepEqual(new Set(meshes.map(mesh => mesh.surfaceRole)), new Set(["floor", "wall", "ceiling"]));
  for (const triangle of triangles(meshes)) for (let edge = 0; edge < 3; edge++) {
    const a = pointKey(triangle[edge]), b = pointKey(triangle[(edge + 1) % 3]), key = a < b ? `${a}|${b}` : `${b}|${a}`;
    edges.set(key, (edges.get(key) ?? 0) + 1);
  }
  assert.ok(edges.size > 0); for (const [edge, count] of edges) assert.equal(count, 2, `geometric interface edge ${edge} pairs exactly twice`);
  assert.ok(meshes.filter(mesh => mesh.cameraOccluder).every(mesh => mesh.surfaceRole !== "floor"));
  assert.ok(meshes.filter(mesh => mesh.surfaceRole === "floor").every(mesh => !mesh.cameraOccluder));
});

test("LH faces and smooth normals point from rock into authored air", () => {
  const layer = fixture(), meshes = compileCaveVolume(layer, 17); let checked = 0;
  for (const mesh of meshes) for (let index = 0; index < mesh.indices.length; index += 3) {
    const ids = mesh.indices.slice(index, index + 3), p = ids.map(id => mesh.positions.slice(id * 3, id * 3 + 3)), a = p[1].map((value, axis) => value - p[0][axis]), b = p[2].map((value, axis) => value - p[0][axis]);
    const lh = [-(a[1]*b[2]-a[2]*b[1]), -(a[2]*b[0]-a[0]*b[2]), -(a[0]*b[1]-a[1]*b[0])], normal = ids.map(id => mesh.normals.slice(id * 3, id * 3 + 3)).reduce((sum, value) => sum.map((item, axis) => item + value[axis]), [0,0,0]);
    assert.ok(lh.reduce((sum, value, axis) => sum + value * normal[axis], 0) > 1e-10, `triangle ${mesh.id}:${index/3} has outward LH winding`); checked++;
  }
  assert.ok(checked > 100);
  assert.ok(sampleCaveAir(layer, 0, 0, 0, 17) < 0); assert.ok(sampleCaveAir(layer, 3.8, 3.8, -3.8, 17) > 0);
});

test("intersecting chambers and rifts form one connected interface without membranes", () => {
  const layer = fixture({ chambers: [
    { id: "room", center: [-.8, 0, 0], halfSize: [2.4, 2.3, 2.3], roundness: .7 },
    { id: "gallery", center: [1.4, -.3, .7], halfSize: [2.1, 1.8, 1.7], roundness: .6, yaw: .35 },
  ] }), meshes = compileCaveVolume(layer, 23), tris = triangles(meshes), byPoint = new Map<string, number[]>();
  tris.forEach((triangle, id) => triangle.forEach(point => { const key = pointKey(point), list = byPoint.get(key) ?? []; list.push(id); byPoint.set(key, list); }));
  const adjacency = tris.map(() => new Set<number>()); for (const ids of byPoint.values()) for (const a of ids) for (const b of ids) if (a !== b) adjacency[a].add(b);
  const seen = new Set([0]), queue = [0]; for (let cursor = 0; cursor < queue.length; cursor++) for (const next of adjacency[queue[cursor]]) if (!seen.has(next)) { seen.add(next); queue.push(next); }
  assert.equal(seen.size, tris.length, "union surface remains one connected component");
  assert.ok(tris.every(triangle => triangle.some(point => Math.abs(sampleCaveAir(layer, point[0], point[1], point[2], 23)) < .12)), "every face belongs to the single zero interface");
});

test("compilation is seed deterministic and coherent warp responds to seed", () => {
  const layer = fixture({ warp: { amplitude: .2, scale: 3 } }), first = compileCaveVolume(layer, 31), repeated = compileCaveVolume(layer, 31), changed = compileCaveVolume(layer, 32);
  const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  assert.deepEqual(repeated, first); assert.notEqual(digest(changed), digest(first));
});

test("validation rejects unsafe domains, resolution, features, and sample counts before allocation", () => {
  assert.throws(() => validateCaveVolume(fixture({ domain: { min: [0,0,0], max: [0,2,2] } })), /domain/);
  assert.throws(() => validateCaveVolume(fixture({ voxelSize: 0 })), /voxelSize/);
  assert.throws(() => validateCaveVolume(fixture({ chunkSize: .1 })), /chunkSize/);
  assert.throws(() => validateCaveVolume(fixture({ domain: { min: [0,0,0], max: [100,100,100] }, voxelSize: .1 })), /sample count/);
  assert.throws(() => validateCaveVolume(fixture({ chambers: [], rifts: [] })), /at least one/);
  assert.throws(() => validateCaveVolume(fixture({ rifts: [{ id: "bad", path: [[0,0,0]], radii: [1,1,1] }] })), /rift bad/);
  assert.throws(() => validateCaveVolume(fixture({ chambers: Array.from({ length: 33 }, (_, index) => ({ id: `c${index}`, center: [0,0,0], halfSize: [1,1,1], roundness: 0 })) })), /features/);
  assert.throws(() => validateCaveVolume(fixture({ rifts: [{ id: "long", path: Array.from({ length: 129 }, (_, index) => [index,0,0]), radii: [1,1,1] }] })), /rift long/);
});

test("rock masses subtract concave prisms from air with downward footprint expansion", () => {
  const mass = { id: "ledge", footprint: [[-2,-2],[2,-2],[2,-.4],[-.4,-.4],[-.4,2],[-2,2]] as Array<[number,number]>, bottom: -2, top: 2, bevel: .2, baseExpand: 1 };
  const layer = fixture({ chambers: [{ id: "room", center: [0,0,0], halfSize: [3.5,3,3.5], roundness: .4 }], rifts: [], blend: 0, rockMasses: [mass] });
  assert.ok(sampleCaveAir(layer, -1, 0, 1, 3) > 0, "concave arm is restored to rock");
  assert.ok(sampleCaveAir(layer, 1, 0, 1, 3) < 0, "concave notch remains air");
  assert.ok(sampleCaveAir(layer, 2.6, 1.8, -1, 3) < 0, "near-top footprint stays narrow");
  assert.ok(sampleCaveAir(layer, 2.6, -1.8, -1, 3) > 0, "baseExpand grows the footprint toward bottom");
  assert.ok(sampleCaveAir(layer, 0, 2.01, -1, 3) < 0 && sampleCaveAir(layer, 0, -2.01, -1, 3) < 0, "bevel remains inside authored vertical bounds");
});

test("omitted and empty rockMasses preserve exact baseline sampling and meshes", () => {
  const baseline = fixture(), empty = fixture({ rockMasses: [] });
  for (const point of [[0,0,0],[2,.5,-1],[-3,1,2]] as Array<[number,number,number]>) assert.equal(sampleCaveAir(empty, ...point, 29), sampleCaveAir(baseline, ...point, 29));
  assert.deepEqual(compileCaveVolume(empty, 29), compileCaveVolume(baseline, 29));
});

test("side-anchored rock mass stays in the unified manifold surface", () => {
  const layer = fixture({ rifts: [], rockMasses: [{ id: "bank", footprint: [[1,-1.8],[3.5,-1.8],[3.5,1.8],[1,1.8]], bottom: -1.8, top: 1.2, bevel: .25, baseExpand: .5 }] }), meshes = compileCaveVolume(layer, 37), edges = new Map<string, number>();
  for (const triangle of triangles(meshes)) for (let edge = 0; edge < 3; edge++) { const a = pointKey(triangle[edge]), b = pointKey(triangle[(edge+1)%3]), key = a < b ? `${a}|${b}` : `${b}|${a}`; edges.set(key,(edges.get(key)??0)+1); }
  assert.ok(edges.size > 0); for (const count of edges.values()) assert.equal(count, 2, "rock subtraction remains in the same conforming manifold");
});

test("rock mass validation accepts concavity and rejects invalid bounds, crossings, and budgets", () => {
  const concave = { id: "concave", footprint: [[0,0],[2,0],[2,1],[1,1],[1,2],[0,2]] as Array<[number,number]>, bottom: -1, top: 1 };
  assert.doesNotThrow(() => validateCaveVolume(fixture({ rockMasses: [concave] })));
  assert.throws(() => validateCaveVolume(fixture({ rockMasses: [{ ...concave, id: "room" }] })), /feature ids/);
  assert.throws(() => validateCaveVolume(fixture({ rockMasses: [{ ...concave, footprint: [[0,0],[2,2],[0,2],[2,0]] }] })), /simple polygon/);
  assert.throws(() => validateCaveVolume(fixture({ rockMasses: [{ ...concave, top: -1 }] })), /top > bottom/);
  assert.throws(() => validateCaveVolume(fixture({ rockMasses: [{ ...concave, bevel: 1.1 }] })), /bevel/);
  assert.throws(() => validateCaveVolume(fixture({ rockMasses: [{ ...concave, baseExpand: 6.1 }] })), /baseExpand/);
  assert.throws(() => validateCaveVolume(fixture({ rockMasses: Array.from({ length: 17 }, (_, index) => ({ ...concave, id: `mass-${index}` })) })), /at most 16/);
  assert.throws(() => validateCaveVolume(fixture({ rockMasses: [{ ...concave, footprint: Array.from({ length: 33 }, (_, index) => [Math.cos(index),Math.sin(index)] as [number,number]) }] })), /3..32/);
});
