import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { NullEngine, Scene } from "@babylonjs/core";
import { applySeedPose, CHARACTER_SOURCE, createSeed3D, samplePose } from "../src/seed.ts";
import { createSharedFixtureAdapter } from "../src/shared-adapter.ts";
import { PRESENTATION_PRESET } from "../src/presets.ts";

test("absolute pose application is deterministic across backward seeks", () => {
  const engine = new NullEngine(); const scene = new Scene(engine); const seed = createSeed3D(scene);
  const atLateTime = samplePose("walk", 0.76);
  applySeedPose(seed, atLateTime);
  applySeedPose(seed, samplePose("walk", 0.12));
  const afterSeek = seed.parts.thighL.rotation.x;
  applySeedPose(seed, samplePose("walk", 0.12));
  assert.equal(afterSeek, seed.parts.thighL.rotation.x);
  assert.equal(seed.parts.head.rotation.x, 0, "unanimated parts reset to rest instead of retaining old values");
  seed.dispose(); scene.dispose(); engine.dispose();
});

test("seed hierarchy, scale, and provenance stay canonical", () => {
  assert.equal(CHARACTER_SOURCE.id, "humanoid-seed-v1");
  assert.equal(CHARACTER_SOURCE.canonicalHeight, 1);
  assert.equal(CHARACTER_SOURCE.coordinateSystem, "feet-center origin; height=1; Y-up; right-handed +Z forward");
  const torso = CHARACTER_SOURCE.segments.find((segment) => segment.id === "torso");
  const forearm = CHARACTER_SOURCE.segments.find((segment) => segment.id === "forearmR");
  assert.equal(torso?.parentId, "root"); assert.equal(forearm?.parentId, "upperArmR");
  assert.ok(Object.isFrozen(CHARACTER_SOURCE)); assert.ok(Object.isFrozen(CHARACTER_SOURCE.segments));
});

test("rest fixture is exactly feet-zero and height-one, with slot materials shared", () => {
  const engine = new NullEngine(); const scene = new Scene(engine); const seed = createSeed3D(scene);
  seed.meshes.forEach((mesh) => mesh.computeWorldMatrix(true));
  const bounds = seed.meshes.map((mesh) => mesh.getBoundingInfo().boundingBox);
  assert.ok(Math.abs(Math.min(...bounds.map((box) => box.minimumWorld.y))) < 1e-6);
  assert.ok(Math.abs(Math.max(...bounds.map((box) => box.maximumWorld.y)) - 1) < 1e-6);
  seed.applyAppearance("variant-b");
  const cloth = seed.meshes.filter((mesh) => !/(head|forearm|hair|weapon)/.test(mesh.name));
  assert.ok(cloth.length > 1 && cloth.every((mesh) => mesh.material === cloth[0].material));
  assert.deepEqual((cloth[0].material as unknown as { diffuseColor: { asArray(): number[] } }).diffuseColor.asArray(), [0.21, 0.16, 0.35]);
  seed.dispose(); scene.dispose(); engine.dispose();
});

test("adapter reapplies host heading after absolute pose reset", async () => {
  const engine = new NullEngine(); const scene = new Scene(engine);
  const adapter = await createSharedFixtureAdapter({ scene, source: CHARACTER_SOURCE, appearances: [] });
  adapter.setFrame({ position: { x: 0, y: 0, z: 0 }, heading: Math.PI / 2, clipId: "walk", clipTimeSeconds: 0.3 });
  assert.equal(adapter.root.rotation.y, Math.PI / 2);
  adapter.dispose(); scene.dispose(); engine.dispose();
});

test("occlusion preset places front pillar nearer than actor along the fixed camera view", () => {
  const camera = { x: 2.5569, z: -2.5569 };
  const distance = (point: { x: number; z: number }) => Math.hypot(camera.x - point.x, camera.z - point.z);
  assert.ok(distance(PRESENTATION_PRESET.occlusion.front) < distance({ x: 0, z: 0 }));
  assert.ok(distance(PRESENTATION_PRESET.occlusion.behind) > distance({ x: 0, z: 0 }));
});

test("build reports a requested missing adapter clearly", async () => {
  const temporaryLab = await mkdtemp(resolve(new URL("..", import.meta.url).pathname, ".test-build-"));
  try {
    await mkdir(resolve(temporaryLab, "scripts"));
    await writeFile(resolve(temporaryLab, "scripts/build.mjs"), await readFile(new URL("../scripts/build.mjs", import.meta.url), "utf8"));
    const result = await run("node", ["scripts/build.mjs", "--track", "parts-2d"], temporaryLab);
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /has no adapter at src\/tracks\/parts-2d\/adapter\.ts/);
  } finally { await rm(temporaryLab, { recursive: true, force: true }); }
});

test("shared build is offline standalone with CSP and Apache notice", async () => {
  const result = await run("node", ["scripts/build.mjs", "--track", "shared"]);
  assert.equal(result.code, 0, result.stderr);
  const output = new URL("../dist/character-shared.html", import.meta.url);
  const html = await readFile(output, "utf8");
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /Babylon\.js 9\.37\.2 — Apache-2\.0/);
  assert.doesNotMatch(html, /<(?:script|img|link)[^>]+\bsrc=["']https?:\/\//i, "standalone page must not fetch an external script or asset");
});

test("seed disposal returns its meshes and materials to the host scene", () => {
  const engine = new NullEngine(); const scene = new Scene(engine);
  const meshCount = scene.meshes.length; const materialCount = scene.materials.length;
  const seed = createSeed3D(scene);
  assert.ok(scene.meshes.length > meshCount && scene.materials.length > materialCount);
  seed.dispose();
  assert.equal(scene.meshes.length, meshCount); assert.equal(scene.materials.length, materialCount);
  scene.dispose(); engine.dispose();
});

async function run(command: string, args: string[], cwd: string | URL = new URL("..", import.meta.url)): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve) => {
    const child = execFile(command, args, { cwd, encoding: "utf8" }, (error, _stdout, stderr) => resolve({ code: error?.code as number | null ?? 0, stderr }));
    child.on("error", (error) => resolve({ code: 1, stderr: String(error) }));
  });
}
