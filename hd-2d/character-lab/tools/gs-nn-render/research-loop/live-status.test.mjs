import assert from "node:assert/strict";
import { mkdtemp, mkdir, open, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import { collectLiveStatus, MAX_TAIL_BYTES, renderLiveStatusPanel, tailText, withHeartbeat } from "./live-status.mjs";

async function fixture({ plan = { budget: { maxUpdates: 500 } }, log = "", event = "学習を開始 <safe> /Users/private/work" } = {}) {
  const root = await mkdtemp(resolve(tmpdir(), "nn-live-")), ops = resolve(root, "ops"), id = "interval-000003";
  const cycle = resolve(root, "hd-2d/character-lab/work/nn-render/research/cycles", id);
  await mkdir(resolve(ops, "owner.lock"), { recursive: true });
  await mkdir(resolve(ops, "intervals", id), { recursive: true });
  await mkdir(resolve(cycle, "logs"), { recursive: true });
  await writeFile(resolve(ops, "state.json"), JSON.stringify({ status: "active", currentIntervalId: id, reason: null, nextAction: "continue" }));
  await writeFile(resolve(ops, "owner.lock/owner.json"), JSON.stringify({ pid: 10, startFingerprint: "runner" }));
  await writeFile(resolve(ops, "intervals", id, "receipt.json"), JSON.stringify({ status: "launched", child: { pid: 20, startFingerprint: "child" } }));
  if (event !== null) await writeFile(resolve(ops, "intervals", id, "events.jsonl"), `${JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: event } })}\n`);
  if (plan) await writeFile(resolve(cycle, "plan.json"), JSON.stringify(plan));
  if (log !== null) await writeFile(resolve(cycle, "logs/candidate-train.log"), log);
  return { root, ops, id, cycle };
}
const status = (f, extra = {}) => collectLiveStatus({ repoRoot: f.root, opsRoot: f.ops, staleAfterMs: 60_000 }, {
  now: () => new Date("2026-11-28T06:00:00Z"),
  processIdentity: (pid) => pid === 10 || pid === 20 ? "alive" : "unknown",
  ...extra,
});

test("collector reports advancing real step separately from recorded active state", async () => {
  const f = await fixture({ log: `${JSON.stringify({ step: 40, loss: 0.4, elapsed_seconds: 80 })}\n${JSON.stringify({ step: 41, loss: 0.3, elapsed_seconds: 82 })}\n` });
  const mtime = new Date("2026-11-28T05:59:50Z");
  await utimes(resolve(f.cycle, "logs/candidate-train.log"), mtime, mtime);
  await utimes(resolve(f.ops, "intervals", f.id, "events.jsonl"), new Date("2026-11-28T05:59:00Z"), new Date("2026-11-28T05:59:00Z"));
  const snapshot = await status(f);
  assert.equal(snapshot.recordedState, "active"); assert.equal(snapshot.stage, "processing-with-training-log");
  assert.equal(snapshot.progress.step, 41); assert.equal(snapshot.progress.total, 500);
  assert.equal(snapshot.progress.lossDiagnostic, 0.3); assert.equal(snapshot.progress.elapsedSeconds, 82);
  assert.equal(snapshot.lastActivityAt, "2026-11-28T05:59:50.000Z");
  assert.equal(snapshot.snapshotAt, "2026-11-28T06:00:00.000Z");
});

test("malformed partial log keeps newest complete record and uses config total", async () => {
  const f = await fixture({ plan: null, log: `noise\n{"updates":7,"train_loss":0.7,"elapsed":11}\n{"updates":` });
  await mkdir(resolve(f.cycle, "candidate"), { recursive: true });
  await writeFile(resolve(f.cycle, "candidate/config.json"), JSON.stringify({ max_steps: 99 }));
  const snapshot = await status(f);
  assert.equal(snapshot.progress.step, 7); assert.equal(snapshot.progress.total, 99);
  assert.equal(snapshot.progress.lossDiagnostic, 0.7);
});

test("tail reader is bounded to 64 KiB", async () => {
  const f = await fixture({ log: `${"x".repeat(MAX_TAIL_BYTES * 3)}\n{"step":88,"loss":1}\n` });
  let requested = 0;
  const wrappedOpen = async (...args) => {
    const handle = await open(...args);
    return { stat: () => handle.stat(), close: () => handle.close(), read(buffer, offset, length, position) { requested = Math.max(requested, length); return handle.read(buffer, offset, length, position); } };
  };
  const tail = await tailText(resolve(f.cycle, "logs/candidate-train.log"), MAX_TAIL_BYTES, { open: wrappedOpen });
  assert.equal(tail.bytesRead, MAX_TAIL_BYTES); assert.equal(tail.truncated, true); assert.ok(requested <= MAX_TAIL_BYTES);
  assert.match(tail.text, /"step":88/);
});

test("dead and unknown processes stay distinct; stale age only warns", async () => {
  const f = await fixture({ log: `{"step":1}\n` }), old = new Date("2026-11-28T05:00:00Z");
  await utimes(resolve(f.cycle, "logs/candidate-train.log"), old, old);
  await utimes(resolve(f.ops, "intervals", f.id, "events.jsonl"), old, old);
  const snapshot = await status(f, { processIdentity: (pid) => pid === 10 ? "dead" : "unknown" });
  assert.equal(snapshot.runnerProcess, "dead"); assert.equal(snapshot.childProcess, "unknown");
  assert.equal(snapshot.recordedState, "active"); assert.equal(snapshot.staleActivity, true);
  assert.ok(snapshot.warnings.some((warning) => /経過時間だけでは停止と判定しません/.test(warning)));
});

test("step at plan total only says training log complete and corrupt interval IDs never resolve", async () => {
  const f = await fixture({ log: `{"step":500}\n` });
  assert.equal((await status(f)).stage, "training-log-complete");
  await writeFile(resolve(f.ops, "state.json"), JSON.stringify({ status: "active", currentIntervalId: "../../escape" }));
  const corrupt = await status(f);
  assert.equal(corrupt.intervalId, null); assert.equal(corrupt.progress, null);
  assert.ok(corrupt.warnings.some((warning) => /区間IDが不正/.test(warning)));
});

test("brand-new active child without logs gets startup grace, not a false stale warning", async () => {
  const f = await fixture({ log: null, event: null });
  await writeFile(resolve(f.ops, "state.json"), JSON.stringify({ status: "active", currentIntervalId: f.id, updatedAt: "2026-11-28T05:59:30Z" }));
  await writeFile(resolve(f.ops, "intervals", f.id, "receipt.json"), JSON.stringify({ status: "launched", startedAt: "2026-11-28T05:59:30Z", child: { pid: 20, startFingerprint: "child" } }));
  const snapshot = await status(f);
  assert.equal(snapshot.lastActivityAt, null); assert.equal(snapshot.staleActivity, false);
  assert.equal(snapshot.stage, "preparing"); assert.equal(snapshot.warnings.some((warning) => /経過時間/.test(warning)), false);
});

test("Japanese panel shows latest progress, safe links, and diagnostic-only loss", async () => {
  const f = await fixture({ log: `{"step":123,"loss":0.012,"elapsed_seconds":456}\n` });
  const snapshot = await status(f);
  const html = renderLiveStatusPanel(snapshot, { linkForPath: (path) => `REL/${path}` });
  assert.match(html, /123 \/ 500/); assert.match(html, /美術品質や採用判断ではありません/);
  assert.match(html, /現区間plan/); assert.match(html, /REL\//); assert.doesNotMatch(html, /\/Users\/private/);
  assert.match(html, /&lt;safe&gt;/); assert.doesNotMatch(html, /fetch\(|https?:\/\//);
  assert.match(html, /今すぐ更新/); assert.match(html, /30秒ごとに自動更新/);
  assert.match(html, /学習ログ更新/); assert.match(html, /nn-live-refresh-off/);
  assert.match(html, /<strong>一覧生成\(snapshot\):/);
  assert.match(html, /setTimeout\(\(\)=>location\.reload\(\),30000\)/);
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
});

test("heartbeat serializes ticks, waits cleanup, and treats tick errors as transient", async () => {
  let callback, cleared = false, calls = 0, active = 0, maxActive = 0, release;
  const errors = [];
  const result = await withHeartbeat(async () => {
    callback(); callback();
    await Promise.resolve();
    assert.equal(calls, 1); assert.equal(maxActive, 1);
    release();
    return "science-result";
  }, async () => {
    calls += 1; active += 1; maxActive = Math.max(maxActive, active);
    await new Promise((done) => { release = done; });
    active -= 1;
    throw new Error("transient index failure");
  }, {
    intervalMs: 30_000,
    setIntervalFn(fn) { callback = fn; return 1; }, clearIntervalFn() { cleared = true; },
    onTickError(error) { errors.push(error.message); },
  });
  assert.equal(result, "science-result"); assert.equal(cleared, true); assert.deepEqual(errors, ["transient index failure"]);
  callback(); await Promise.resolve(); assert.equal(calls, 1);
});

test("heartbeat ignores a throwing error reporter", async () => {
  let callback;
  const result = await withHeartbeat(async () => { callback(); await Promise.resolve(); return "kept"; }, async () => {
    throw new Error("tick failed");
  }, {
    setIntervalFn(fn) { callback = fn; return 1; }, clearIntervalFn() {},
    onTickError() { throw new Error("reporting also failed"); },
  });
  assert.equal(result, "kept");
});
