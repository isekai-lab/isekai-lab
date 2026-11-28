import assert from "node:assert/strict";
import test from "node:test";
import { frameIndex, headingIndex } from "./frame-selection.ts";
test("heading quantization is nearest and wraps across zero", () => {
  assert.equal(headingIndex(0), 0); assert.equal(headingIndex(Math.PI / 2), 1); assert.equal(headingIndex(-Math.PI / 2), 3); assert.equal(headingIndex(Math.PI * 2 - .01), 0); assert.equal(headingIndex(Math.PI / 4 - .001), 0); assert.equal(headingIndex(Math.PI / 4 + .001), 1);
});
test("absolute time frame sampling wraps loops and clamps one-shots", () => {
  const walk = { durationSeconds: 1, loop: true, frameCount: 12 }; const wave = { durationSeconds: 2, loop: false, frameCount: 25 };
  assert.equal(frameIndex(walk, .25), 3); assert.equal(frameIndex(walk, 1.25), 3); assert.equal(frameIndex(walk, -.75), 3); assert.equal(frameIndex(walk, .99), 0); assert.equal(frameIndex(wave, -3), 0); assert.equal(frameIndex(wave, 9), 24);
});
