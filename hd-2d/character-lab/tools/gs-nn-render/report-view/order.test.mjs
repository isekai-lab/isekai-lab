import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { watch } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { orderReports, sortReportFile } from "./order.mjs";
import {
  EXPECTED_PROGRESS_SHA256, applyPermanentPatch, createDebouncedSorter,
  patchedProgress, safeToPatch,
} from "./watch.mjs";

const section = (name, ids) => `<section><h2>比較可能グループ</h2><p>${name}</p><p>最新: <strong>${ids.at(-1)}</strong> / metric: 7</p><table><tbody>${ids.map((id) => `<tr><th>${id}</th><td>${id}-value</td></tr>`).join("")}</tbody></table></section>`;
const fixture = () => `<html><head><script>const metric=7</script></head><body><section class="live-progress"><h2>現在の処理</h2><script>live()</script></section>${section("seed1", ["cycle-001"])}${section("new", ["interval-000001", "interval-000003", "interval-000002"])}${section("seed2", ["cycle-002"])}</body></html>`;
const ids = (html) => [...html.matchAll(/<tr><th>((?:interval|cycle)-\d+)<\/th>/g)].map((match) => match[1]);
const temporary = async () => mkdtemp(resolve(tmpdir(), "nn-report-order-"));

test("orders global groups and rows newest first without changing content", () => {
  const input = fixture(), output = orderReports(input);
  assert.deepEqual(ids(output), ["interval-000003", "interval-000002", "interval-000001", "cycle-002", "cycle-001"]);
  assert.match(output, /<section class="live-progress"><h2>現在の処理<\/h2><script>live\(\)<\/script><\/section>/);
  for (const token of ["metric=7", "metric: 7", "最新: <strong>interval-000002</strong>", ...ids(input).map((id) => `${id}-value`)]) {
    assert.equal(output.split(token).length, input.split(token).length, token);
  }
  assert.equal(orderReports(output), output);
});

test("real generated index preserves every report row and non-report shell", async () => {
  const repoRoot = resolve(import.meta.dirname, "../../../../..");
  const input = await readFile(resolve(repoRoot, "hd-2d/character-lab/work/nn-render/index.html"), "utf8");
  const output = orderReports(input);
  assert.deepEqual([...ids(output)].sort(), [...ids(input)].sort());
  assert.equal((output.match(/<tr><th>/g) || []).length, (input.match(/<tr><th>/g) || []).length);
  assert.equal((output.match(/<section class="live-progress"/g) || []).length, 1);
  assert.equal(orderReports(output), output);
});

test("CAS retry never overwrites a newer renderer output", async () => {
  const root = await temporary(), file = resolve(root, "index.html");
  try {
    await writeFile(file, fixture());
    let raced = false;
    const result = await sortReportFile(file, { beforeCompare: async ({ attempt }) => {
      if (attempt === 1) { raced = true; await writeFile(file, fixture().replace("metric=7", "metric=8")); }
    }});
    assert.equal(raced, true);
    assert.equal(result.attempts, 2);
    assert.match(await readFile(file, "utf8"), /metric=8/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("filesystem rename caused by ordering settles without a self-write loop", async (t) => {
  const root = await temporary(), file = resolve(root, "index.html");
  try {
    await writeFile(file, orderReports(fixture()));
    let calls = 0, changes = 0;
    const sort = async () => { calls += 1; if ((await sortReportFile(file)).changed) changes += 1; };
    const debounced = createDebouncedSorter(sort, 10);
    let watcher, watchError = null;
    try {
      watcher = watch(root, (event, name) => { if (event === "rename" && name === "index.html") debounced.trigger(); });
      watcher.on("error", (error) => { watchError = error; });
    }
    catch (error) {
      if (error?.code === "EMFILE") { debounced.stop(); t.skip("host file-watcher limit is exhausted"); return; }
      throw error;
    }
    await new Promise((done) => setTimeout(done, 20));
    if (watchError?.code === "EMFILE") { watcher.close(); debounced.stop(); t.skip("host file-watcher limit is exhausted"); return; }
    if (watchError) throw watchError;
    const rendererOutput = resolve(root, "renderer-output.tmp");
    await writeFile(rendererOutput, fixture());
    await rename(rendererOutput, file);
    await new Promise((done) => setTimeout(done, 150));
    watcher.close(); debounced.stop();
    assert.equal(changes, 1);
    assert.ok(calls >= 2 && calls <= 3, `unexpected sort calls: ${calls}`);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("permanent patch is denied while active or identity is unknown", async () => {
  const root = await temporary();
  try {
    await mkdir(resolve(root, "owner.lock"), { recursive: true });
    await writeFile(resolve(root, "state.json"), JSON.stringify({ status: "active" }));
    assert.equal((await safeToPatch({ opsRoot: root, identify: () => "dead" })).reason, "state-not-safe");
    await writeFile(resolve(root, "state.json"), JSON.stringify({ status: "stopped" }));
    await writeFile(resolve(root, "owner.lock/owner.json"), JSON.stringify({ pid: 4, startFingerprint: "x" }));
    assert.equal((await safeToPatch({ opsRoot: root, identify: () => null })).reason, "owner-not-confirmed-dead");
    await rm(resolve(root, "owner.lock"), { recursive: true });
    await mkdir(resolve(root, "intervals/interval-000007"), { recursive: true });
    await writeFile(resolve(root, "state.json"), JSON.stringify({ status: "stopped", currentIntervalId: "interval-000007" }));
    await writeFile(resolve(root, "intervals/interval-000007/receipt.json"), JSON.stringify({ status: "launched" }));
    assert.equal((await safeToPatch({ opsRoot: root, identify: () => "dead" })).reason, "child-not-confirmed-dead");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("permanent patch rejects hash drift and applies with backup only at safe stop", async () => {
  const repoRoot = resolve(import.meta.dirname, "../../../../..");
  const source = await readFile(resolve(repoRoot, "hd-2d/character-lab/tools/gs-nn-render/research-loop/progress.mjs"), "utf8");
  assert.equal((await import("node:crypto")).createHash("sha256").update(source).digest("hex"), EXPECTED_PROGRESS_SHA256);
  assert.match(patchedProgress(source), /const latest = groupRows\[0\]/);
  const root = await temporary(), ops = resolve(root, "ops"), view = resolve(root, "view"), sourceFile = resolve(root, "progress.mjs");
  try {
    await mkdir(ops); await writeFile(resolve(ops, "state.json"), JSON.stringify({ status: "stopped" }));
    await writeFile(sourceFile, `${source}\n// drift\n`);
    assert.equal((await applyPermanentPatch({ sourceFile, opsRoot: ops, viewRoot: view })).reason, "source-hash-drift");
    await writeFile(sourceFile, source);
    const result = await applyPermanentPatch({ sourceFile, opsRoot: ops, viewRoot: view });
    assert.equal(result.applied, true);
    assert.equal(await readFile(result.backup, "utf8"), source);
    assert.match(await readFile(sourceFile, "utf8"), /const orderedGroups/);
    assert.equal(JSON.parse(await readFile(resolve(view, "permanent-patch-recovery.json"), "utf8")).oldSha256, EXPECTED_PROGRESS_SHA256);
  } finally { await rm(root, { recursive: true, force: true }); }
});
