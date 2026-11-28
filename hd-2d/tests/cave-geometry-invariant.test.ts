import assert from "node:assert/strict";
import test from "node:test";
import { MeshBuilder, NullEngine, Scene, StandardMaterial, TransformNode, VertexBuffer } from "@babylonjs/core";
import { guardCaveMaterialBinding } from "../src/common/cave-geometry-invariant.ts";

function graph() {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const root = new TransformNode("root", scene);
  const branch = new TransformNode("branch", scene);
  branch.parent = root;
  const mesh = MeshBuilder.CreateBox("surface", { size: 1 }, scene);
  mesh.parent = branch;
  mesh.material = new StandardMaterial("original", scene);
  return { engine, scene, root, branch, mesh };
}

test("material rebinding preserves the cave geometry invariant and returns a small proof", () => {
  const fixture = graph();
  const replacement = new StandardMaterial("replacement", fixture.scene);
  replacement.diffuseColor.set(.4, .5, .6);
  const { proof } = guardCaveMaterialBinding(fixture.root, () => { fixture.mesh.material = replacement; });
  assert.equal(proof.passed, true);
  assert.equal(proof.beforeHash, proof.afterHash);
  assert.equal(proof.meshCount, 1);
  assert.equal(proof.nodeCount, 3);
  assert.equal(proof.geometryCount, 1);
  fixture.engine.dispose();
});

test("added or moved cave nodes fail the invariant", () => {
  const added = graph();
  assert.throws(() => guardCaveMaterialBinding(added.root, () => {
    const extra = MeshBuilder.CreateBox("extra", {}, added.scene);
    extra.parent = added.root;
  }), /changed protected geometry/);
  added.engine.dispose();

  const moved = graph();
  assert.throws(() => guardCaveMaterialBinding(moved.root, () => { moved.branch.position.x += .25; }), /changed protected geometry/);
  moved.engine.dispose();
});

test("moving or externally reparenting the world root fails the invariant", () => {
  const moved = graph();
  assert.throws(() => guardCaveMaterialBinding(moved.root, () => { moved.root.scaling.y = .5; }), /changed protected geometry/);
  moved.engine.dispose();

  const reparented = graph();
  const external = new TransformNode("external", reparented.scene);
  assert.throws(() => guardCaveMaterialBinding(reparented.root, () => { reparented.root.parent = external; }), /changed protected geometry/);
  reparented.engine.dispose();
});

test("position and UV buffer mutations fail the invariant", () => {
  for (const kind of [VertexBuffer.PositionKind, VertexBuffer.UVKind]) {
    const fixture = graph();
    assert.throws(() => guardCaveMaterialBinding(fixture.root, () => {
      const data = fixture.mesh.getVerticesData(kind)!;
      data[0] += .125;
      fixture.mesh.updateVerticesData(kind, data);
    }), /changed protected geometry/);
    fixture.engine.dispose();
  }
});

test("material alpha hiding fails while color and texture identity changes remain allowed", () => {
  const hidden = graph();
  assert.throws(() => guardCaveMaterialBinding(hidden.root, () => { hidden.mesh.material!.alpha = 0; }), /changed protected geometry/);
  hidden.engine.dispose();

  const visible = graph();
  assert.doesNotThrow(() => guardCaveMaterialBinding(visible.root, () => {
    const replacement = new StandardMaterial("color-only", visible.scene);
    replacement.diffuseColor.set(.1, .2, .3);
    visible.mesh.material = replacement;
  }));
  visible.engine.dispose();
});
