import assert from "node:assert/strict";
import test from "node:test";
import { NullEngine, Scene, StandardMaterial, TransformNode } from "@babylonjs/core";
import type { AppearanceId, ClipId } from "../../contracts.ts";
import { CHARACTER_SOURCE } from "../../seed.ts";
import { PRESENTATION_PRESET } from "../../presets.ts";
import { adapterFactory } from "./adapter.ts";

const clips: readonly ClipId[] = ["idle", "walk", "wave"];
const appearances: readonly AppearanceId[] = ["variant-a", "variant-b"];

function createContext(scene: Scene) {
  return { scene, source: CHARACTER_SOURCE, appearances: [] };
}

test("realtime-3d supports every common clip and heading with host transforms applied last", async () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const adapter = await adapterFactory.create(createContext(scene));
  try {
    assert.equal(adapterFactory.id, "realtime-3d");
    assert.equal(adapter.shadowCasters.length, CHARACTER_SOURCE.segments.length - 1);
    for (const clipId of clips) {
      for (const heading of PRESENTATION_PRESET.headingsRadians) {
        adapter.setFrame({ position: { x: 1.5, y: 0.25, z: -2 }, heading, clipId, clipTimeSeconds: 0.5 });
        assert.deepEqual(adapter.root.position.asArray(), [1.5, 0.25, -2]);
        assert.equal(adapter.root.rotation.y, heading);
        assert.ok(adapter.shadowCasters.every((mesh) => !mesh.isDisposed()));
      }
    }
  } finally {
    adapter.dispose(); scene.dispose(); engine.dispose();
  }
});

test("realtime-3d preserves the frozen seed geometry and creates no route textures", async () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const meshCount = scene.meshes.length;
  const textureCount = scene.textures.length;
  const adapter = await adapterFactory.create(createContext(scene));
  try {
    const expected = CHARACTER_SOURCE.segments.filter((segment) => segment.id !== "root");
    assert.equal(adapter.shadowCasters.length, expected.length);
    for (const segment of expected) {
      const mesh = adapter.shadowCasters.find((candidate) => candidate.name === `character-seed-mesh-${segment.id}`);
      assert.ok(mesh, `missing canonical mesh for ${segment.id}`);
      const dimensions = mesh.getBoundingInfo().boundingBox.extendSize.scale(2).asArray();
      assert.deepEqual(dimensions, [segment.dimensions.x, segment.dimensions.y, segment.dimensions.z]);
    }
    assert.equal(scene.textures.length, textureCount, "route fixture has no decoded texture allocation; host shadow maps are excluded");
  } finally {
    adapter.dispose();
    assert.equal(scene.meshes.length, meshCount);
    scene.dispose(); engine.dispose();
  }
});

test("realtime-3d seeking is history independent", async () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const adapter = await adapterFactory.create(createContext(scene));
  const directAdapter = await adapterFactory.create(createContext(scene));
  try {
    adapter.setFrame({ position: { x: 0, y: 0, z: 0 }, heading: Math.PI / 3, clipId: "wave", clipTimeSeconds: 1.7 });
    adapter.setFrame({ position: { x: 0, y: 0, z: 0 }, heading: 0, clipId: "walk", clipTimeSeconds: 0.12 });
    directAdapter.setFrame({ position: { x: 0, y: 0, z: 0 }, heading: 0, clipId: "walk", clipTimeSeconds: 0.12 });
    assert.deepEqual(rotationsByName(adapter.root), rotationsByName(directAdapter.root));
  } finally {
    adapter.dispose(); directAdapter.dispose(); scene.dispose(); engine.dispose();
  }
});

test("palette changes reuse fixture meshes and route disposal is idempotent", async () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const hostNode = new TransformNode("host-owned-node", scene);
  const hostMaterial = new StandardMaterial("host-owned-material", scene);
  const meshCount = scene.meshes.length;
  const materialCount = scene.materials.length;
  const transformNodeCount = scene.transformNodes.length;
  const geometryCount = scene.geometries.length;
  const textureCount = scene.textures.length;
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const adapter = await adapterFactory.create(createContext(scene));
    const meshes = [...adapter.shadowCasters];
    const materialReferences = meshes.map((mesh) => mesh.material);
    for (const appearance of appearances) adapter.setAppearance(appearance);
    assert.deepEqual(adapter.shadowCasters, meshes, "palette application must not rebuild geometry");
    assert.deepEqual(adapter.shadowCasters.map((mesh) => mesh.material), materialReferences, "palette application must reuse materials");
    adapter.dispose();
    adapter.dispose();
    assert.equal(scene.meshes.length, meshCount);
    assert.equal(scene.materials.length, materialCount);
    assert.equal(scene.transformNodes.length, transformNodeCount);
    assert.equal(scene.geometries.length, geometryCount);
    assert.equal(scene.textures.length, textureCount);
    assert.ok(!hostNode.isDisposed());
    assert.ok(scene.materials.includes(hostMaterial));
  }
  hostNode.dispose(); hostMaterial.dispose(); scene.dispose(); engine.dispose();
});

function rotationsByName(root: TransformNode): Readonly<Record<string, readonly number[]>> {
  return Object.fromEntries(root.getChildTransformNodes(false).map((node) => [node.name, node.rotation.asArray()]));
}
