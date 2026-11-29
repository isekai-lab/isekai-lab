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

test("rock section authors a smooth undercut and upper cove with outward normals", () => {
  const mass = { id: "cove", footprint: [[-1,-1],[1,-1],[1,1],[-1,1]] as Array<[number,number]>, bottom: -2, top: 2, section: [{ at: 0, offset: 0 }, { at: .5, offset: -.75 }, { at: 1, offset: .8 }] };
  const layer = fixture({ chambers: [{ id: "room", center: [0,0,0], halfSize: [3.5,3.5,3.5], roundness: .4 }], rifts: [], rockMasses: [mass], voxelSize: .4 });
  assert.ok(sampleCaveAir(layer, 1.15, 0, 0, 5) < 0, "negative middle offset creates an undercut");
  assert.ok(sampleCaveAir(layer, 1.15, 1.6, 0, 5) > 0, "positive upper offset creates a cove overhang");
  const points = compileCaveVolume(layer, 5).flatMap(mesh => Array.from({ length: mesh.positions.length / 3 }, (_, index) => ({ p: mesh.positions.slice(index*3,index*3+3), n: mesh.normals.slice(index*3,index*3+3) }))).filter(value => value.p[0] > 0 && Math.abs(value.p[2]) < .45 && value.n[0] > .55);
  const middle = points.filter(value => Math.abs(value.p[1]) < .35), upper = points.filter(value => value.p[1] > 1.3 && value.p[1] < 1.8);
  assert.ok(middle.length && upper.length); assert.ok(Math.max(...upper.map(value => value.p[0])) > Math.max(...middle.map(value => value.p[0])) + .5, "compiled cove leans outward above undercut");
  for (const value of [...middle,...upper]) assert.ok(Math.abs(Math.hypot(...value.n)-1) < 1e-8 && value.n[0] > 0, "mass normals point from rock into surrounding air");
});

test("terrain walkways support the route then clear headroom without changing outside field", () => {
  const mass = { id: "interference", footprint: [[-2,-2],[2,-2],[2,2],[-2,2]] as Array<[number,number]>, bottom: -3, top: 3 };
  const route = { id: "route", points: [[-2,0,0],[2,1,0]] as Array<[number,number,number]>, width: 2, laneWidth: .5, headroom: 2, surface: "terrain" as const };
  const layer = fixture({ chambers: [{ id: "room", center: [0,0,0], halfSize: [3.5,3.5,3.5], roundness: .4 }], rifts: [], rockMasses: [mass], walkways: [route] });
  assert.ok(sampleCaveAir(layer, 0, -1, 0, 7) > 0, "terrain walkway fills support below interpolated route height");
  assert.ok(sampleCaveAir(layer, 0, -1, .8, 7) > 0, "field protection uses full width beyond debug-only laneWidth");
  assert.ok(sampleCaveAir(layer, 0, 1, 0, 7) < 0, "clearance reopens rock interference above the route");
  assert.ok(sampleCaveAir(layer, 1.8, 1, 1.8, 7) > 0, "rock outside corridor stays untouched");
  const baseline = fixture({ chambers: [{ id: "room", center: [0,0,0], halfSize: [3.5,3.5,3.5], roundness: .4 }], rifts: [] });
  assert.equal(sampleCaveAir(layer, -3, 0, 2.5, 7), sampleCaveAir(baseline, -3, 0, 2.5, 7), "outside field is exact when constraints do not reach it");
  const withoutLaneMetadata = fixture({ chambers: layer.chambers, rifts: [], rockMasses: [mass], walkways: [{ ...route, laneWidth: undefined }] });
  assert.equal(sampleCaveAir(layer, 0, -1, .8, 7), sampleCaveAir(withoutLaneMetadata, 0, -1, .8, 7), "laneWidth metadata never changes scalar sampling");
});

test("clearance-only walkways never fill air or rock below their authored interval", () => {
  const clearance = { id: "altar-clear", points: [[-1,0,0],[1,0,0]] as Array<[number,number,number]>, width: 1, headroom: 2, surface: "clearance" as const }, baseline = fixture({ rifts: [] }), clearAir = fixture({ rifts: [], walkways: [clearance] });
  assert.equal(sampleCaveAir(clearAir, 0, -1, 0, 13), sampleCaveAir(baseline, 0, -1, 0, 13), "clearance-only path does not create support in air below route");
  const mass = { id: "stone", footprint: [[-1,-1],[1,-1],[1,1],[-1,1]] as Array<[number,number]>, bottom: -2, top: 3 }, blocked = fixture({ rifts: [], rockMasses: [mass] }), opened = fixture({ rifts: [], rockMasses: [mass], walkways: [clearance] });
  assert.ok(sampleCaveAir(blocked, 0, 1, 0, 13) > 0 && sampleCaveAir(opened, 0, 1, 0, 13) < 0, "clearance cuts authored stone only in headroom");
  assert.equal(sampleCaveAir(opened, 0, -1, 0, 13), sampleCaveAir(blocked, 0, -1, 0, 13), "clearance leaves stone below interval unchanged");
});

test("walkway and rock section omission or empty arrays preserve exact old output", () => {
  const baseline = fixture(), empty = fixture({ walkways: [] }); assert.deepEqual(compileCaveVolume(empty, 41), compileCaveVolume(baseline, 41));
  const mass = { id: "plain", footprint: [[-1,-1],[1,-1],[1,1],[-1,1]] as Array<[number,number]>, bottom: -1, top: 1 }, omitted = fixture({ rockMasses: [mass] }), explicit = fixture({ rockMasses: [{ ...mass, section: undefined }] });
  assert.deepEqual(compileCaveVolume(explicit, 41), compileCaveVolume(omitted, 41));
});

test("combined walkway constraints and rock sections retain a conforming manifold", () => {
  const layer = fixture({ chambers: [{ id: "room", center: [0,.13,0], halfSize: [2.7,2.4,2.5], roundness: .8 }], rifts: [], rockMasses: [{ id: "bank", footprint: [[1,-1.5],[3,-1.5],[3,1.5],[1,1.5]], bottom: -2, top: 1.5, section: [{ at: 0, offset: .4 }, { at: .5, offset: -.3 }, { at: 1, offset: .6 }] }], walkways: [{ id: "path", points: [[-1,0,0],[1,.3,0]], width: 1, headroom: 1.8, surface: "terrain" }] }), edges = new Map<string,number>();
  for (const triangle of triangles(compileCaveVolume(layer, 43))) for (let edge=0;edge<3;edge++){ const a=pointKey(triangle[edge]),b=pointKey(triangle[(edge+1)%3]),key=a<b?`${a}|${b}`:`${b}|${a}`;edges.set(key,(edges.get(key)??0)+1); }
  assert.ok(edges.size>0); for(const count of edges.values()) assert.equal(count,2,"combined scalar constraints keep paired geometric edges");
});

test("rock sections and walkways reject malformed knots, paths, dimensions, IDs, and budgets", () => {
  const mass = { id: "mass", footprint: [[-1,-1],[1,-1],[1,1],[-1,1]] as Array<[number,number]>, bottom: -1, top: 1 };
  assert.throws(() => validateCaveVolume(fixture({ rockMasses: [{ ...mass, section: [{ at: 0, offset: 0 }] }] })), /2..12/);
  assert.throws(() => validateCaveVolume(fixture({ rockMasses: [{ ...mass, section: [{ at: .1, offset: 0 }, { at: 1, offset: 0 }] }] })), /endpoints/);
  assert.throws(() => validateCaveVolume(fixture({ rockMasses: [{ ...mass, section: [{ at: 0, offset: 0 }, { at: .5, offset: 13 }, { at: 1, offset: 0 }] }] })), /offsets/);
  const route = { id: "route", points: [[0,0,0],[1,0,0]] as Array<[number,number,number]>, width: 1, headroom: 2, surface: "terrain" as const };
  assert.throws(() => validateCaveVolume(fixture({ walkways: [{ ...route, id: "room" }] })), /feature ids/);
  assert.throws(() => validateCaveVolume(fixture({ walkways: [{ ...route, points: [[0,0,0],[0,1,0]] }] })), /nonzero XZ/);
  assert.throws(() => validateCaveVolume(fixture({ walkways: [{ ...route, width: 0 }] })), /width/);
  assert.doesNotThrow(() => validateCaveVolume(fixture({ walkways: [{ ...route, width: 4, laneWidth: 1 }] })));
  assert.throws(() => validateCaveVolume(fixture({ walkways: [{ ...route, laneWidth: 0 }] })), /laneWidth/);
  assert.throws(() => validateCaveVolume(fixture({ walkways: [{ ...route, width: 1, laneWidth: 1.1 }] })), /laneWidth/);
  assert.throws(() => validateCaveVolume(fixture({ walkways: [{ ...route, headroom: 11 }] })), /headroom/);
  assert.throws(() => validateCaveVolume(fixture({ walkways: [{ ...route, surface: "water" as "terrain" }] })), /surface/);
  assert.throws(() => validateCaveVolume(fixture({ walkways: Array.from({ length: 17 },(_,index)=>({ ...route,id:`route-${index}` })) })), /at most 16/);
});
