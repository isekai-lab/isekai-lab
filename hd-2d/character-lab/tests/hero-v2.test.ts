import assert from "node:assert/strict";
import test from "node:test";
import { NullEngine, Scene } from "@babylonjs/core";
import { CHARACTER_SOURCE } from "../src/seed.ts";
import { createHeroV2Adapter, getHeroV2Diagnostics, HERO_V2_ID, sampleHeroV2Pose } from "../src/hero-v2.ts";
import { HERO_V2_PRESENTATION } from "../src/hero-v2-presentation.ts";

test("shared-art pillar labels follow its front-facing camera rather than the legacy camera", () => {
  const alpha = HERO_V2_PRESENTATION.camera.alphaRadians;
  const towardsCamera = (p: { x: number; z: number }) => p.x * Math.cos(alpha) + p.z * Math.sin(alpha);
  assert.ok(towardsCamera(HERO_V2_PRESENTATION.occlusion.front) > 0);
  assert.ok(towardsCamera(HERO_V2_PRESENTATION.occlusion.behind) < 0);
});

const frame = (clipId: "idle" | "walk" | "wave", clipTimeSeconds: number) => ({ position: { x: 0, y: 0, z: 0 }, heading: 0, clipId, clipTimeSeconds });

test("hero-v2 is a distinct shaped source with readable +Z face geometry", async () => {
  const engine = new NullEngine(); const scene = new Scene(engine);
  const adapter = await createHeroV2Adapter({ scene, source: CHARACTER_SOURCE, appearances: [] });
  assert.equal(adapter.root.name, "hero-v2-root");
  assert.notEqual(HERO_V2_ID, CHARACTER_SOURCE.id);
  const names = new Set(adapter.shadowCasters.map((mesh) => mesh.name));
  for (const required of ["hero-v2-face", "hero-v2-jaw-cheeks", "hero-v2-eye-white-l", "hero-v2-iris-r", "hero-v2-nose", "hero-v2-mouth", "hero-v2-hair-lock-0", "hero-v2-cape", "hero-v2-sword-blade"]) assert.ok(names.has(required), required);
  for (const name of ["hero-v2-eye-white-l", "hero-v2-eye-white-r", "hero-v2-iris-l", "hero-v2-iris-r", "hero-v2-nose", "hero-v2-mouth"]) {
    const mesh = adapter.shadowCasters.find((candidate) => candidate.name === name)!;
    assert.ok(mesh.position.z > 0.11, `${name} must mark the +Z face`);
  }
  adapter.setFrame(frame("idle", 0));
  adapter.shadowCasters.forEach((mesh) => mesh.computeWorldMatrix(true));
  const boxes = adapter.shadowCasters.map((mesh) => mesh.getBoundingInfo().boundingBox);
  const minimum = Math.min(...boxes.map((box) => box.minimumWorld.y));
  const maximum = Math.max(...boxes.map((box) => box.maximumWorld.y));
  assert.ok(minimum >= -0.012, `rest geometry should not sink through floor: ${minimum}`);
  assert.ok(maximum > 0.94 && maximum < 1.04, `canonical hero remains approximately height one: ${maximum}`);
  adapter.dispose(); scene.dispose(); engine.dispose();
});

test("walk supports one physical boot at floor height with attached leg joints", async () => {
  const engine = new NullEngine(); const scene = new Scene(engine);
  const adapter = await createHeroV2Adapter({ scene, source: CHARACTER_SOURCE, appearances: [] });
  for (const [time, expected] of [[0.05, "right"], [0.15, "right"], [0.25, "right"], [0.35, "right"], [0.45, "right"], [0.55, "left"], [0.65, "left"], [0.75, "left"], [0.85, "left"], [0.95, "left"]] as const) {
    adapter.setFrame(frame("walk", time));
    const state = getHeroV2Diagnostics(adapter.root);
    assert.equal(state.plantedFoot, expected);
    assert.ok(Math.abs(state.feet[expected].soleY) <= 0.005, `${expected} planted sole at ${time}: ${state.feet[expected].soleY}`);
    assert.ok(state.feet[expected === "left" ? "right" : "left"].soleY > state.feet[expected].soleY + 0.01);
    assert.ok(Object.values(state.attachedJoints).every(Boolean));
  }
  adapter.dispose(); scene.dispose(); engine.dispose();
});

test("absolute seeking resets pose and wave returns to idle without moving the sword arm", async () => {
  const idle = sampleHeroV2Pose("idle", 0), endpoint = sampleHeroV2Pose("wave", 2);
  assert.deepEqual(endpoint.shoulderL, idle.shoulderL);
  assert.deepEqual(endpoint.elbowL, idle.elbowL);
  assert.deepEqual(endpoint.shoulderR, idle.shoulderR);
  assert.deepEqual(endpoint.elbowR, idle.elbowR);
  const engine = new NullEngine(); const scene = new Scene(engine);
  const adapter = await createHeroV2Adapter({ scene, source: CHARACTER_SOURCE, appearances: [] });
  adapter.setFrame(frame("wave", 1)); adapter.setFrame(frame("walk", 0.25));
  const first = scene.getTransformNodeByName("hero-v2-knee-l")!.rotation.asArray();
  adapter.setFrame(frame("idle", 1.1)); adapter.setFrame(frame("walk", 0.25));
  assert.deepEqual(scene.getTransformNodeByName("hero-v2-knee-l")!.rotation.asArray(), first);
  adapter.dispose(); scene.dispose(); engine.dispose();
});

test("hero-v2 is rooted under its adapter, keeps host authority, and disposes all resources", async () => {
  const engine = new NullEngine(); const scene = new Scene(engine);
  const before = { meshes: scene.meshes.length, materials: scene.materials.length, nodes: scene.transformNodes.length };
  const adapter = await createHeroV2Adapter({ scene, source: CHARACTER_SOURCE, appearances: [] });
  assert.ok(adapter.shadowCasters.every((mesh) => {
    let parent = mesh.parent;
    while (parent && parent !== adapter.root) parent = parent.parent;
    return parent === adapter.root;
  }));
  adapter.setFrame({ ...frame("idle", 0), position: { x: 3, y: 2, z: -1 }, heading: 1.25 });
  assert.deepEqual(adapter.root.position.asArray(), [3, 2, -1]); assert.equal(adapter.root.rotation.y, 1.25);
  adapter.setAppearance("variant-b");
  assert.equal(adapter.root.metadata.heroV2.sourceId, HERO_V2_ID);
  adapter.dispose();
  assert.deepEqual({ meshes: scene.meshes.length, materials: scene.materials.length, nodes: scene.transformNodes.length }, before);
  assert.throws(() => getHeroV2Diagnostics(adapter.root));
  scene.dispose(); engine.dispose();
});
