import assert from "node:assert/strict";
import test from "node:test";
import { NullEngine, Scene } from "@babylonjs/core";
import { adapterFactory } from "./adapter.ts";
import { BAKE_METADATA } from "./baked-frames.ts";

test("prepared bake metadata independently reports nonempty alpha coverage", () => {
  const frames = Object.values(BAKE_METADATA.frames);
  assert.equal(frames.length, 488);
  for (const frame of frames) assert.ok(frame.trimBoundsPx[2] > frame.trimBoundsPx[0] && frame.trimBoundsPx[3] > frame.trimBoundsPx[1]);
});

test("actual adapter preserves host transform, seeks backward deterministically, and releases its scene resources", async () => {
  const engine = new NullEngine(); const scene = new Scene(engine); const baseline = { meshes: scene.meshes.length, textures: scene.textures.length, materials: scene.materials.length, transformNodes: scene.transformNodes.length };
  for (let pass = 0; pass < 2; pass += 1) {
    const adapter = await adapterFactory.create({ scene, source: { id: "humanoid-seed-v1" }, appearances: [] });
    adapter.setFrame({ position: { x: 3, y: .2, z: -4 }, heading: Math.PI / 2, clipId: "walk", clipTimeSeconds: .75 });
    const plane = adapter.root.getChildMeshes()[0]; const first = plane.material.diffuseTexture;
    assert.equal(first.invertY, true); assert.deepEqual(plane.material.emissiveColor.asArray(), [1, 1, 1]);
    adapter.setFrame({ position: { x: 3, y: .2, z: -4 }, heading: Math.PI / 2, clipId: "walk", clipTimeSeconds: .25 });
    const backward = plane.material.diffuseTexture;
    adapter.setFrame({ position: { x: 3, y: .2, z: -4 }, heading: Math.PI / 2, clipId: "walk", clipTimeSeconds: .75 });
    assert.equal(plane.material.diffuseTexture, first); assert.notEqual(backward, first);
    assert.deepEqual(adapter.root.position.asArray(), [3, .2, -4]); assert.equal(adapter.root.rotation.y, Math.PI / 2);
    adapter.dispose(); adapter.dispose();
    assert.deepEqual({ meshes: scene.meshes.length, textures: scene.textures.length, materials: scene.materials.length, transformNodes: scene.transformNodes.length }, baseline);
  }
  scene.dispose(); engine.dispose();
});
