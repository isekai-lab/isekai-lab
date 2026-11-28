import assert from "node:assert/strict";
import test from "node:test";
import { NullEngine, Scene } from "@babylonjs/core";
import { adapterFactory } from "../adapter.ts";
import { frameRootState, mapSeedPoseToCutout, pivotLocalPosition } from "../motion.ts";
import { APPEARANCE_PRESETS, CHARACTER_SOURCE, samplePose } from "../../../seed.ts";

const noOp = () => undefined;
const canvasContext = { clearRect: noOp, save: noOp, restore: noOp, translate: noOp, beginPath: noOp, moveTo: noOp, lineTo: noOp, closePath: noOp, fill: noOp, stroke: noOp, rect: noOp, fillRect: noOp, bezierCurveTo: noOp, quadraticCurveTo: noOp, lineWidth: 1, fillStyle: "", strokeStyle: "" };
const canvasStub = { width: 128, height: 128, getContext: () => canvasContext, toDataURL: () => "data:," };

test("absolute sample has no frame-history dependency", () => {
  const sought = mapSeedPoseToCutout(samplePose("walk", 0.25));
  void mapSeedPoseToCutout(samplePose("wave", 1.7));
  void mapSeedPoseToCutout(samplePose("idle", 0.8));
  assert.deepEqual(mapSeedPoseToCutout(samplePose("walk", 0.25)), sought);
});

test("maps sagittal and roll rotations into cutout turn and intentionally drops twist", () => {
  const pose = mapSeedPoseToCutout(Object.freeze({ clipId: "walk" as const, sampleTimeSeconds: 0, rotations: Object.freeze({ arm: Object.freeze({ x: 0.4, y: 0.7, z: -0.1 }) }) }));
  assert.equal(pose.arm.x, 0); assert.equal(pose.arm.y, 0); assert.ok(Math.abs(pose.arm.z - 0.3) < Number.EPSILON);
});

test("pivot hierarchy preserves fixture rest centres", () => {
  const byId = new Map(CHARACTER_SOURCE.segments.map((segment) => [segment.id, segment]));
  const worldPivotY = new Map<string, number>([["root", 0]]);
  const fixtureCenterY = new Map<string, number>([["root", 0]]);
  for (const segment of CHARACTER_SOURCE.segments) {
    if (segment.id === "root") continue;
    const parent = byId.get(segment.parentId ?? "root")!;
    const local = pivotLocalPosition(segment, parent.dimensions.y);
    const centerY = worldPivotY.get(parent.id)! + local.y - segment.dimensions.y / 2;
    const expected = fixtureCenterY.get(parent.id)! + segment.restCenter.y;
    assert.ok(Math.abs(centerY - expected) < 1e-12);
    worldPivotY.set(segment.id, centerY + segment.dimensions.y / 2);
    fixtureCenterY.set(segment.id, expected);
  }
});

test("adapter keeps the rig through appearance changes, applies host frame after seek, and disposes resources", async () => {
  const engine = new NullEngine();
  (engine as unknown as { createCanvas: (width: number, height: number) => typeof canvasStub }).createCanvas = () => canvasStub;
  const scene = new Scene(engine); const adapter = await adapterFactory.create({ scene, source: CHARACTER_SOURCE, appearances: APPEARANCE_PRESETS });
  const root = adapter.root; const nodes = scene.transformNodes.length; const meshes = scene.meshes.length; const materials = scene.materials.length; const textures = scene.textures.length;
  assert.equal(nodes, 13); assert.equal(meshes, 12); assert.equal(materials, 12); assert.equal(textures, 12);
  adapter.setFrame({ position: { x: 2, y: 3, z: -4 }, heading: Math.PI / 2, clipId: "walk", clipTimeSeconds: 0.25 });
  adapter.setAppearance("variant-b");
  adapter.setFrame({ position: { x: 2, y: 3, z: -4 }, heading: Math.PI / 2, clipId: "walk", clipTimeSeconds: 0.25 });
  assert.deepEqual(frameRootState({ position: { x: root.position.x, y: root.position.y, z: root.position.z }, heading: root.rotation.y, clipId: "walk", clipTimeSeconds: 0.25 }), { x: 2, y: 3, z: -4, heading: Math.PI / 2 });
  assert.equal(scene.transformNodes.length, nodes); assert.equal(scene.meshes.length, meshes);
  adapter.dispose(); adapter.dispose();
  assert.equal(scene.transformNodes.length, 0); assert.equal(scene.meshes.length, 0); assert.equal(scene.materials.length, 0); assert.equal(scene.textures.length, 0);
  scene.dispose(); engine.dispose();
});
