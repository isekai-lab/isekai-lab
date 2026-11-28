import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmod, mkdtemp, mkdir, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import { CHILD_SCHEMA, CYCLES, LOOP, codexInvocation, run, spawnCodex, status, stop } from "./runner.mjs";
import { rebuildProgress } from "./progress.mjs";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const png = () => {
  const data = Buffer.alloc(24); Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(data);
  data.writeUInt32BE(13, 8); data.write("IHDR", 12, "ascii"); data.writeUInt32BE(1, 16); data.writeUInt32BE(1, 20);
  return data;
};
async function fixture() {
  const root = await mkdtemp(resolve(tmpdir(), "nn-loop-")), ops = resolve(root, "ops");
  await mkdir(resolve(root, LOOP), { recursive: true }); await mkdir(resolve(root, "assets"), { recursive: true });
  await mkdir(resolve(root, "hd-2d/character-lab/work/nn-render/research"), { recursive: true });
  await writeFile(resolve(root, "assets/frozen.ply"), "frozen");
  await writeFile(resolve(root, "assets/baseline.json"), "{}");
  await writeFile(resolve(root, "hd-2d/character-lab/work/nn-render/research/seed-records.json"), "[]");
  await writeFile(resolve(root, LOOP, "policy.json"), JSON.stringify({
    schemaVersion: 1, id: "test-policy", reviewEvery: 3,
    frozenAsset: { path: "assets/frozen.ply", sha256: hash("frozen") },
    baseline: "assets/baseline.json", floor: "assets/floor.png", initialCandidate: "old-r4",
    historySeeds: "hd-2d/character-lab/work/nn-render/research/seed-records.json", task: `${LOOP}/task.md`,
    firstAction: "matched R4 regularization",
  }));
  let uuid = 0;
  const deps = {
    allowTestRoots: true, pid: 101, uuid: () => `u-${++uuid}`, now: () => new Date(),
    fingerprint: (pid) => pid === 101 ? "owner-start" : pid === 202 ? "child-start" : null,
    alive: (pid) => pid === 101,
  };
  return { root, ops, deps };
}
function resultPaths(id) {
  const base = `${CYCLES}/${id}`;
  return { base, planPath: `${base}/plan.json`, evaluationPath: `${base}/evaluation.json`, reviewPath: `${base}/loop-review.json`, reportPath: `${base}/index.html` };
}
function contextFromPrompt(prompt) {
  return JSON.parse(prompt.match(/Immutable controller context: (\{.*\})/)[1]);
}
async function fakeChild(root, spec, options = {}) {
  const id = spec.prompt.match(/interval-\d+/)[0], p = resultPaths(id), context = contextFromPrompt(spec.prompt);
  await spec.onSpawn(202, "child-start");
  const direction = options.direction || context.requiredDirectionId || "direction-1";
  const nextDirection = options.nextDirection || `direction-${context.completedOrdinal + 1}`;
  await writeFile(resolve(root, p.planPath), JSON.stringify({ direction }));
  await writeFile(resolve(root, `${p.base}/candidate.json`), "{}");
  if (!options.noImage) await writeFile(resolve(root, `${p.base}/candidate.png`), options.badPng ? "not png" : png());
  const evaluation = {
    basisId: options.basisId || "basis-a", trainingSetId: options.trainingSetId || "train-a", hypothesis: "bounded hypothesis",
    directionId: direction, adoption: options.researchOutcome === "improved" ? "adopt" : "reject",
    measured: options.measured ?? true, metrics: options.metrics || [], observations: ["actual PNG reviewed"],
    baselineReference: "assets/baseline.json", candidateReference: `${p.base}/candidate.json`,
    images: options.noImage ? [] : [`${p.base}/candidate.png`], uncertainty: "parent self-review only",
    nextPlan: { directionId: nextDirection, action: "change experiment", changes: ["expand or alter supervision"] },
  };
  await writeFile(resolve(root, p.evaluationPath), JSON.stringify(evaluation));
  const forced = context.reviewDue && options.forceResearch;
  const review = {
    completedOrdinal: context.completedOrdinal, reviewDue: context.reviewDue,
    stagnation: options.stagnation || (forced ? "stagnant" : "improving"), observations: ["current and prior actual images reviewed"],
    comparedCycles: context.reviewDue ? [...context.previousCycles.map((cycle) => cycle.id), id] : [],
    researchPath: forced ? `${p.base}/research.json` : null, nextPlan: evaluation.nextPlan,
  };
  await writeFile(resolve(root, p.reviewPath), JSON.stringify(review));
  await writeFile(resolve(root, p.reportPath), "<!doctype html><meta charset=utf-8><p>offline result</p>");
  if (forced) await writeFile(resolve(root, `${p.base}/research.json`), JSON.stringify({
    searchQueries: ["multiview gaussian feature consistency"],
    sources: [{ url: "https://example.org/paper", openedAt: new Date().toISOString(), technique: "visibility consistency", decision: "adopt", reason: "addresses repeated novel-view fragmentation" }],
  }));
  const evidence = [p.planPath, p.evaluationPath, p.reviewPath, p.reportPath];
  if (forced) evidence.push(`${p.base}/research.json`);
  await writeFile(spec.resultFile, JSON.stringify({
    schemaVersion: 1, controllerOutcome: options.controllerOutcome || "completed",
    researchOutcome: options.researchOutcome || "diagnostic", summary: options.summary || "bounded result",
    nextAction: "execute next plan", hardBlocker: options.controllerOutcome === "waiting" ? "external capability unavailable" : null,
    planPath: p.planPath, evaluationPath: p.evaluationPath, reviewPath: p.reviewPath, reportPath: p.reportPath,
    freshEvidence: evidence.map((path) => ({ path, summary: path.split("/").at(-1) })),
  }));
  return { code: 0, signal: null, started: true };
}

test("strict schema and safe Codex invocation expose no unsafe/model flags", () => {
  assert.equal(CHILD_SCHEMA.additionalProperties, false);
  assert.equal(CHILD_SCHEMA.properties.freshEvidence.items.additionalProperties, false);
  assert.deepEqual(new Set(CHILD_SCHEMA.required), new Set(Object.keys(CHILD_SCHEMA.properties)));
  const invocation = codexInvocation({ repoRoot: "/repo", schemaFile: "/schema", resultFile: "/result", executable: "fake" });
  assert.deepEqual(invocation.args.slice(0, 5), ["--search", "exec", "-C", "/repo", "--approve-for-me"]);
  assert.equal(invocation.args.includes("--model"), false); assert.equal(invocation.args.includes("--dangerously-bypass-approvals-and-sandbox"), false);
});

test("equivalent nextPlan objects accept different JSON property order", async () => {
  const f = await fixture();
  const state = await run({ repoRoot: f.root, opsRoot: f.ops, maxIntervals: 1 }, {
    ...f.deps,
    spawnInterval: async (spec) => {
      const execution = await fakeChild(f.root, spec);
      const id = spec.prompt.match(/interval-\d+/)[0];
      const file = resolve(f.root, resultPaths(id).reviewPath);
      const review = JSON.parse(await readFile(file, "utf8"));
      const p = review.nextPlan;
      review.nextPlan = { changes: p.changes, action: p.action, directionId: p.directionId };
      await writeFile(file, JSON.stringify(review));
      return execution;
    },
  });
  assert.equal(state.status, "stopped");
  assert.equal(state.lastOperation, "max-intervals");
});

test("real spawn against fake CLI captures streams and publishes identity before prompt", async () => {
  const f = await fixture(), executable = resolve(f.root, "fake-codex.mjs"), marker = resolve(f.root, "marker");
  await writeFile(executable, `#!/usr/bin/env node\nlet s='';process.stdin.on('data',c=>s+=c);process.stdin.on('end',()=>{process.stdout.write('event\\n');process.stderr.write('warning\\n');process.exit(s==='PROMPT'?0:3)})\n`);
  await chmod(executable, 0o755);
  const stdout = new PassThrough(), stderr = new PassThrough(); let out = "", err = "", spawned = false;
  stdout.on("data", (chunk) => out += chunk); stderr.on("data", (chunk) => err += chunk);
  const execution = await spawnCodex({ repoRoot: f.root, schemaFile: marker, resultFile: marker, executable, prompt: "PROMPT", stdout, stderr, onSpawn: async () => { spawned = true; await writeFile(marker, "identity"); } }, f.deps);
  assert.equal(execution.code, 0); assert.equal(spawned, true); assert.match(out, /event/); assert.match(err, /warning/);
});

test("completed interval hashes fresh proof and renders it offline", async () => {
  const f = await fixture();
  const state = await run({ repoRoot: f.root, opsRoot: f.ops, maxIntervals: 1 }, { ...f.deps, spawnInterval: (spec) => fakeChild(f.root, spec, { researchOutcome: "improved" }) });
  assert.equal(state.status, "stopped");
  const receipt = JSON.parse(await readFile(resolve(f.ops, "intervals/interval-000001/receipt.json")));
  assert.match(receipt.result.freshEvidence[0].sha256, /^[a-f0-9]{64}$/);
  assert.match(receipt.result.artifactHashes.baseline.sha256, /^[a-f0-9]{64}$/);
  assert.match(receipt.result.artifactHashes.candidate.sha256, /^[a-f0-9]{64}$/);
  assert.match(receipt.result.artifactHashes.images[0].sha256, /^[a-f0-9]{64}$/);
  const html = await readFile(resolve(f.root, "hd-2d/character-lab/work/nn-render/index.html"), "utf8");
  assert.match(html, /実画像/); assert.doesNotMatch(html, /fetch\(|https?:\/\//);
});

test("three completed cycles use exact cadence window, forced research, and next direction", async () => {
  const f = await fixture(), seen = [];
  const state = await run({ repoRoot: f.root, opsRoot: f.ops, maxIntervals: 3 }, { ...f.deps, spawnInterval: async (spec) => {
    const context = contextFromPrompt(spec.prompt); seen.push(context);
    return fakeChild(f.root, spec, { direction: context.requiredDirectionId || "direction-1", nextDirection: `direction-${context.completedOrdinal + 1}`, forceResearch: context.reviewDue, stagnation: context.reviewDue ? "stagnant" : "improving" });
  } });
  assert.equal(state.status, "stopped"); assert.equal(seen[2].reviewDue, true);
  assert.deepEqual(seen[2].previousCycles.map((cycle) => cycle.id), ["interval-000001", "interval-000002"]);
  const receipt = JSON.parse(await readFile(resolve(f.ops, "intervals/interval-000003/receipt.json")));
  assert.equal(receipt.result.researchRequired, true); assert.equal(receipt.evaluation.directionId, "direction-3");
  assert.equal(receipt.evaluation.nextPlan.directionId, "direction-4");
});

test("invalid PNG, missing image, and false improvement become visible waiting receipts", async (t) => {
  for (const variant of [{ badPng: true }, { noImage: true }, { measured: false, researchOutcome: "improved" }]) await t.test(JSON.stringify(variant), async () => {
    const f = await fixture(), state = await run({ repoRoot: f.root, opsRoot: f.ops, maxIntervals: 1 }, { ...f.deps, spawnInterval: (spec) => fakeChild(f.root, spec, variant) });
    assert.equal(state.status, "waiting");
    const receipt = JSON.parse(await readFile(resolve(f.ops, "intervals/interval-000001/receipt.json")));
    assert.equal(receipt.status, "incomplete"); assert.ok(receipt.validationError);
    assert.match(await readFile(resolve(f.root, "hd-2d/character-lab/work/nn-render/index.html"), "utf8"), /interval-000001/);
  });
});

test("old candidate, symlink path, frozen hash drift, and sequence collision are rejected", async (t) => {
  await t.test("old candidate", async () => {
    const f = await fixture();
    const state = await run({ repoRoot: f.root, opsRoot: f.ops, maxIntervals: 1 }, { ...f.deps, spawnInterval: async (spec) => {
      const execution = await fakeChild(f.root, spec); const id = spec.prompt.match(/interval-\d+/)[0];
      await utimes(resolve(f.root, CYCLES, id, "candidate.json"), new Date(0), new Date(0)); return execution;
    } });
    assert.equal(state.status, "waiting"); assert.match(state.reason, /fresh current-interval candidate/);
  });
  await t.test("symlink", async () => {
    const f = await fixture();
    const state = await run({ repoRoot: f.root, opsRoot: f.ops, maxIntervals: 1 }, { ...f.deps, spawnInterval: async (spec) => {
      const execution = await fakeChild(f.root, spec), id = spec.prompt.match(/interval-\d+/)[0], p = resultPaths(id);
      await symlink(resolve(f.root, "assets/baseline.json"), resolve(f.root, p.base, "linked.json"));
      const evaluation = JSON.parse(await readFile(resolve(f.root, p.evaluationPath))); evaluation.baselineReference = `${p.base}/linked.json`;
      await writeFile(resolve(f.root, p.evaluationPath), JSON.stringify(evaluation)); return execution;
    } });
    assert.equal(state.status, "waiting"); assert.match(state.reason, /symlink/);
  });
  await t.test("hash drift", async () => {
    const f = await fixture(); await writeFile(resolve(f.root, "assets/frozen.ply"), "changed");
    const state = await run({ repoRoot: f.root, opsRoot: f.ops, maxIntervals: 1 }, { ...f.deps, spawnInterval: () => assert.fail("must not launch") });
    assert.equal(state.status, "waiting"); assert.match(state.reason, /hash drifted/);
    const receipt = JSON.parse(await readFile(resolve(f.ops, "intervals/interval-000001/receipt.json")));
    assert.equal(receipt.status, "waiting"); assert.match(receipt.prelaunchError, /hash drifted/);
  });
  await t.test("collision", async () => {
    const f = await fixture(); await mkdir(resolve(f.root, CYCLES, "interval-000001"), { recursive: true });
    const state = await run({ repoRoot: f.root, opsRoot: f.ops, maxIntervals: 1 }, { ...f.deps, spawnInterval: () => assert.fail("must not launch") });
    assert.equal(state.status, "waiting"); assert.match(state.reason, /collision/);
    assert.equal(JSON.parse(await readFile(resolve(f.ops, "intervals/interval-000001/receipt.json"))).status, "waiting");
  });
});

test("terminal receipt recovery never replays and live child blocks overlap", async (t) => {
  await t.test("terminal", async () => {
    const f = await fixture(); await mkdir(resolve(f.ops, "intervals/interval-000001"), { recursive: true });
    await writeFile(resolve(f.ops, "state.json"), JSON.stringify({ schemaVersion: 1, status: "active", intervalSequence: 1, currentIntervalId: "interval-000001" }));
    await writeFile(resolve(f.ops, "intervals/interval-000001/receipt.json"), JSON.stringify({ status: "waiting", result: { controllerOutcome: "waiting", summary: "saved", nextAction: "continue", hardBlocker: "blocked" } }));
    const state = await run({ repoRoot: f.root, opsRoot: f.ops, mode: "resume", maxIntervals: 1 }, { ...f.deps, spawnInterval: () => assert.fail("must not replay") });
    assert.equal(state.status, "waiting"); assert.equal(state.lastOperation, "recovered-terminal-receipt");
  });
  await t.test("live", async () => {
    const f = await fixture(); await mkdir(resolve(f.ops, "intervals/interval-000001"), { recursive: true });
    await writeFile(resolve(f.ops, "state.json"), JSON.stringify({ schemaVersion: 1, status: "active", intervalSequence: 1, currentIntervalId: "interval-000001" }));
    await writeFile(resolve(f.ops, "intervals/interval-000001/receipt.json"), JSON.stringify({ status: "launched", child: { pid: 202, startFingerprint: "child-start" } }));
    const deps = { ...f.deps, alive: (pid) => pid === 101 || pid === 202 };
    await assert.rejects(() => run({ repoRoot: f.root, opsRoot: f.ops, mode: "resume" }, { ...deps, spawnInterval: () => assert.fail("must not overlap") }), /still live/);
    assert.equal((await status({ opsRoot: f.ops }, deps)).state.status, "waiting");
  });
});

test("acknowledged incomplete carries exact next action into new prompt", async () => {
  const f = await fixture(); await mkdir(resolve(f.ops, "intervals/interval-000001"), { recursive: true });
  await writeFile(resolve(f.ops, "state.json"), JSON.stringify({ schemaVersion: 1, status: "active", intervalSequence: 1, currentIntervalId: "interval-000001" }));
  await writeFile(resolve(f.ops, "intervals/interval-000001/receipt.json"), JSON.stringify({ status: "incomplete", child: { pid: 202, startFingerprint: "child-start" } }));
  await assert.rejects(() => run({ repoRoot: f.root, opsRoot: f.ops, mode: "resume" }, f.deps), /acknowledgement/);
  let context;
  const state = await run({ repoRoot: f.root, opsRoot: f.ops, mode: "resume", acknowledgeIncomplete: "interval-000001", reason: "no usable output", next: "resume checkpoint X only", maxIntervals: 1 }, { ...f.deps, spawnInterval: async (spec) => { context = contextFromPrompt(spec.prompt); return fakeChild(f.root, spec); } });
  assert.equal(context.continuity.stateNextAction, "resume checkpoint X only"); assert.equal(state.status, "stopped");
});

test("session-aware stop works before launch, after child, and consumes old requests", async (t) => {
  await t.test("before", async () => {
    const f = await fixture(); await mkdir(f.ops, { recursive: true });
    await writeFile(resolve(f.ops, "stop-request.json"), JSON.stringify({ requestId: "r", targetSessionId: null, requestedAt: "2099-01-01T00:00:00Z", reason: "stop before" }));
    const state = await run({ repoRoot: f.root, opsRoot: f.ops, maxIntervals: 1 }, { ...f.deps, spawnInterval: () => assert.fail("must stop before launch") });
    assert.equal(state.lastOperation, "graceful-stop-before-launch");
  });
  await t.test("after", async () => {
    const f = await fixture();
    const state = await run({ repoRoot: f.root, opsRoot: f.ops }, { ...f.deps, spawnInterval: async (spec) => {
      const execution = await fakeChild(f.root, spec);
      await stop({ repoRoot: f.root, opsRoot: f.ops, reason: "after active" }, f.deps);
      return execution;
    } });
    assert.equal(state.lastOperation, "graceful-stop-after-child");
  });
  await t.test("old request", async () => {
    const f = await fixture(); await mkdir(f.ops, { recursive: true });
    await writeFile(resolve(f.ops, "stop-request.json"), JSON.stringify({ requestId: "stale", targetSessionId: null, requestedAt: "2000-01-01T00:00:00Z", reason: "old" }));
    let launched = false;
    await run({ repoRoot: f.root, opsRoot: f.ops, maxIntervals: 1 }, { ...f.deps, spawnInterval: async (spec) => { launched = true; return fakeChild(f.root, spec); } });
    assert.equal(launched, true);
  });
});

test("waiting search blocker is valid, indexed, and not counted as completed cadence", async () => {
  const f = await fixture();
  const state = await run({ repoRoot: f.root, opsRoot: f.ops }, { ...f.deps, spawnInterval: (spec) => fakeChild(f.root, spec, { controllerOutcome: "waiting", measured: false, noImage: true, stagnation: "uncertain" }) });
  assert.equal(state.status, "waiting");
  const receipt = JSON.parse(await readFile(resolve(f.ops, "intervals/interval-000001/receipt.json")));
  assert.equal(receipt.status, "waiting");
  assert.match(await readFile(resolve(f.root, "hd-2d/character-lab/work/nn-render/index.html"), "utf8"), /external capability unavailable/);
});

test("failed child is durable/indexed and mismatched review plan is rejected", async (t) => {
  await t.test("failed", async () => {
    const f = await fixture(), state = await run({ repoRoot: f.root, opsRoot: f.ops }, { ...f.deps, spawnInterval: (spec) => fakeChild(f.root, spec, { controllerOutcome: "failed", measured: false, noImage: true }) });
    assert.equal(state.status, "failed");
    assert.match(await readFile(resolve(f.root, "hd-2d/character-lab/work/nn-render/index.html"), "utf8"), /interval-000001/);
  });
  await t.test("mismatch", async () => {
    const f = await fixture(), state = await run({ repoRoot: f.root, opsRoot: f.ops, maxIntervals: 1 }, { ...f.deps, spawnInterval: async (spec) => {
      const execution = await fakeChild(f.root, spec), id = spec.prompt.match(/interval-\d+/)[0], p = resultPaths(id);
      const review = JSON.parse(await readFile(resolve(f.root, p.reviewPath))); review.nextPlan.action = "different action";
      await writeFile(resolve(f.root, p.reviewPath), JSON.stringify(review)); return execution;
    } });
    assert.equal(state.status, "waiting"); assert.match(state.reason, /exactly match/);
  });
});

test("offline renderer preserves seeds, escapes content, groups metrics, and keeps null unknown", async () => {
  const f = await fixture(), research = resolve(f.root, "hd-2d/character-lab/work/nn-render/research");
  await writeFile(resolve(research, "seed-records.json"), JSON.stringify([{ id: "seed-<x>", summary: "<script>alert(1)</script>", basisId: "basis", trainingSetId: "train", adoption: "defer", images: [] }]));
  await mkdir(resolve(f.ops, "intervals/interval-000001"), { recursive: true });
  await writeFile(resolve(f.ops, "intervals/interval-000001/receipt.json"), JSON.stringify({ status: "completed", completedOrdinal: 1, result: { researchOutcome: "diagnostic", summary: "ok", review: { reviewDue: false, stagnation: "uncertain" }, researchRequired: false }, evaluation: { basisId: "basis", trainingSetId: "train", adoption: "defer", images: [], metrics: [{ name: "L1", unit: "ratio", direction: "min", value: null }] } }));
  await rebuildProgress({ repoRoot: f.root, opsRoot: f.ops, deps: f.deps });
  const html = await readFile(resolve(f.root, "hd-2d/character-lab/work/nn-render/index.html"), "utf8");
  assert.match(html, /seed-&lt;x&gt;/); assert.doesNotMatch(html, /<script>alert/); assert.match(html, /欠測/);
  assert.match(html, /数値bestなし/); assert.match(html, /viewport/); assert.match(html, /Intl.DateTimeFormat/);
  assert.doesNotMatch(html, new RegExp(f.root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("due search unavailability remains an honest waiting result", async () => {
  const f = await fixture();
  const state = await run({ repoRoot: f.root, opsRoot: f.ops }, { ...f.deps, spawnInterval: async (spec) => {
    const context = contextFromPrompt(spec.prompt);
    return fakeChild(f.root, spec, {
      controllerOutcome: context.reviewDue ? "waiting" : "completed",
      direction: context.requiredDirectionId || "direction-1",
      nextDirection: `direction-${context.completedOrdinal + 1}`,
      stagnation: context.reviewDue ? "uncertain" : "improving",
    });
  } });
  assert.equal(state.status, "waiting");
  const receipt = JSON.parse(await readFile(resolve(f.ops, "intervals/interval-000003/receipt.json")));
  assert.equal(receipt.status, "waiting"); assert.equal(receipt.result.researchRequired, true);
});

test("due cadence refuses completed continuation without research or a changed direction", async (t) => {
  for (const variant of ["missing research", "unchanged direction"]) await t.test(variant, async () => {
    const f = await fixture();
    await run({ repoRoot: f.root, opsRoot: f.ops, maxIntervals: 2 }, { ...f.deps, spawnInterval: (spec) => {
      const context = contextFromPrompt(spec.prompt);
      return fakeChild(f.root, spec, { direction: context.requiredDirectionId || "direction-1", nextDirection: `direction-${context.completedOrdinal + 1}` });
    } });
    const state = await run({ repoRoot: f.root, opsRoot: f.ops, mode: "resume", maxIntervals: 1 }, { ...f.deps, spawnInterval: (spec) => {
      const context = contextFromPrompt(spec.prompt), direction = context.requiredDirectionId;
      return fakeChild(f.root, spec, { direction, nextDirection: variant === "unchanged direction" ? direction : "new-direction", stagnation: "stagnant", forceResearch: variant === "unchanged direction" });
    } });
    assert.equal(state.status, "waiting");
    const receipt = JSON.parse(await readFile(resolve(f.ops, "intervals/interval-000003/receipt.json")));
    assert.equal(receipt.status, "incomplete");
    assert.match(receipt.validationError, variant === "missing research" ? /required research/ : /changed next directionId/);
  });
});

test("main ownership handles live conflict, PID reuse recovery, and run/resume guards", async (t) => {
  await t.test("live conflict", async () => {
    const f = await fixture(); await mkdir(resolve(f.ops, "owner.lock"), { recursive: true });
    await writeFile(resolve(f.ops, "owner.lock/owner.json"), JSON.stringify({ sessionId: "other", pid: 101, startFingerprint: "owner-start" }));
    await assert.rejects(() => run({ repoRoot: f.root, opsRoot: f.ops, maxIntervals: 1 }, f.deps), /another controller/);
  });
  await t.test("PID reuse stale recovery", async () => {
    const f = await fixture(); await mkdir(resolve(f.ops, "owner.lock"), { recursive: true });
    await writeFile(resolve(f.ops, "owner.lock/owner.json"), JSON.stringify({ sessionId: "old", pid: 101, startFingerprint: "older-process" }));
    const state = await run({ repoRoot: f.root, opsRoot: f.ops, maxIntervals: 1 }, { ...f.deps, spawnInterval: (spec) => fakeChild(f.root, spec) });
    assert.equal(state.status, "stopped");
  });
  await t.test("mode guards", async () => {
    const f = await fixture();
    await assert.rejects(() => run({ repoRoot: f.root, opsRoot: f.ops, mode: "resume" }, f.deps), /nothing to resume/);
    await mkdir(f.ops, { recursive: true }); await writeFile(resolve(f.ops, "state.json"), JSON.stringify({ status: "stopped", intervalSequence: 0, currentIntervalId: null }));
    await assert.rejects(() => run({ repoRoot: f.root, opsRoot: f.ops, mode: "run" }, f.deps), /use resume/);
  });
});

test("index failure blocks the next experiment without invalidating a receipt", async () => {
  const f = await fixture();
  let launched = false;
  const state = await run({ repoRoot: f.root, opsRoot: f.ops, maxIntervals: 2 }, { ...f.deps, spawnInterval: async (spec) => {
    launched = true; const execution = await fakeChild(f.root, spec), index = resolve(f.root, "hd-2d/character-lab/work/nn-render/index.html");
    await rm(index, { force: true }); await mkdir(index); return execution;
  } });
  assert.equal(launched, true); assert.equal(state.status, "waiting"); assert.match(state.indexWarning, /index rebuild failed/i);
  assert.equal(JSON.parse(await readFile(resolve(f.ops, "intervals/interval-000001/receipt.json"))).status, "completed");
});

test("progress lock conservatively rejects live and ownerless locks, and recovers stale token", async (t) => {
  await t.test("live", async () => {
    const f = await fixture(), lock = resolve(f.ops, "progress-index.lock"); await mkdir(lock, { recursive: true });
    await writeFile(resolve(lock, "owner.json"), JSON.stringify({ pid: 101, startFingerprint: "owner-start", token: "live" }));
    await assert.rejects(() => rebuildProgress({ repoRoot: f.root, opsRoot: f.ops, deps: f.deps }), /live owner/);
  });
  await t.test("ownerless", async () => {
    const f = await fixture(), lock = resolve(f.ops, "progress-index.lock"); await mkdir(lock, { recursive: true });
    await assert.rejects(() => rebuildProgress({ repoRoot: f.root, opsRoot: f.ops, deps: f.deps }), /still publishing/);
  });
  await t.test("stale", async () => {
    const f = await fixture(), lock = resolve(f.ops, "progress-index.lock"); await mkdir(lock, { recursive: true });
    await writeFile(resolve(lock, "owner.json"), JSON.stringify({ pid: 202, startFingerprint: "old", token: "stale" }));
    const result = await rebuildProgress({ repoRoot: f.root, opsRoot: f.ops, deps: f.deps });
    assert.equal(result.count, 0);
  });
});
