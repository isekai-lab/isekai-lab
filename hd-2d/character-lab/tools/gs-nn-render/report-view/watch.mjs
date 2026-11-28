import { randomUUID, createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { appendFile, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { watch } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sortReportFile } from "./order.mjs";

export const EXPECTED_PROGRESS_SHA256 = "1ebfe26f096ad396eec5f6598e8525cafcb7ac616f5dc2f1087ef890f8892782";
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const maybeJson = async (file) => {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (error) {
    if (error?.code === "ENOENT" || error instanceof SyntaxError) return null;
    throw error;
  }
};
const fingerprint = (pid) => {
  const result = spawnSync("ps", ["-p", String(pid), "-o", "lstart="], { encoding: "utf8" });
  if (result.error || typeof result.status !== "number") return null;
  if (result.status === 1) return "dead";
  return result.status === 0 && result.stdout.trim() ? result.stdout.trim() : null;
};
export function processIdentity(record, identify = fingerprint) {
  if (!record || !Number.isInteger(record.pid) || typeof record.startFingerprint !== "string") return "unknown";
  const actual = identify(record.pid);
  if (actual === null) return "unknown";
  return actual === "dead" || actual !== record.startFingerprint ? "dead" : "alive";
}

export async function safeToPatch({ opsRoot, identify = fingerprint }) {
  const state = await maybeJson(resolve(opsRoot, "state.json"));
  if (!state || !["stopped", "waiting", "failed"].includes(state.status)) return { safe: false, reason: "state-not-safe" };
  const owner = await maybeJson(resolve(opsRoot, "owner.lock/owner.json"));
  if (owner && processIdentity(owner, identify) !== "dead") return { safe: false, reason: "owner-not-confirmed-dead" };
  const interval = typeof state.currentIntervalId === "string" ? state.currentIntervalId : null;
  const receipt = interval && await maybeJson(resolve(opsRoot, "intervals", interval, "receipt.json"));
  if (receipt?.status === "launched" && !receipt.child) return { safe: false, reason: "child-not-confirmed-dead" };
  if (receipt?.child && processIdentity(receipt.child, identify) !== "dead") return { safe: false, reason: "child-not-confirmed-dead" };
  return { safe: true, reason: "controller-and-child-inactive" };
}

export function patchedProgress(source) {
  const oldBlock = `    const sections = [];
    for (const groupRows of groups.values()) {
      groupRows.sort((a, b) => a.ordinal - b.ordinal || a.id.localeCompare(b.id));
      const latest = groupRows.at(-1), body = [];`;
  const newBlock = `    const sections = [];
    const orderedGroups = [...groups.values()];
    for (const groupRows of orderedGroups) groupRows.sort((a, b) => Number(a.seed) - Number(b.seed) || b.id.localeCompare(a.id));
    orderedGroups.sort((a, b) => Number(a[0].seed) - Number(b[0].seed) || b[0].id.localeCompare(a[0].id));
    for (const groupRows of orderedGroups) {
      const latest = groupRows[0], body = [];`;
  if (!source.includes(oldBlock)) throw new Error("expected progress ordering block not found");
  return source.replace(oldBlock, newBlock);
}

export async function applyPermanentPatch({ sourceFile, opsRoot, viewRoot, identify = fingerprint }) {
  const safety = await safeToPatch({ opsRoot, identify });
  if (!safety.safe) return { applied: false, ...safety };
  const source = await readFile(sourceFile, "utf8");
  const sourceHash = sha256(source);
  if (sourceHash !== EXPECTED_PROGRESS_SHA256) return { applied: false, reason: "source-hash-drift", sourceHash };
  const updated = patchedProgress(source);
  await mkdir(viewRoot, { recursive: true });
  const backup = resolve(viewRoot, `progress.mjs.${sourceHash}.backup`);
  await writeFile(backup, source, { flag: "wx" }).catch((error) => { if (error?.code !== "EEXIST") throw error; });
  if (sha256(await readFile(sourceFile, "utf8")) !== sourceHash) return { applied: false, reason: "source-changed-before-commit" };
  const temp = resolve(dirname(sourceFile), `.progress.${process.pid}.${randomUUID()}.tmp`);
  await writeFile(temp, updated, { flag: "wx" });
  try { await rename(temp, sourceFile); } finally { await rm(temp, { force: true }); }
  const record = { appliedAt: new Date().toISOString(), oldSha256: sourceHash, newSha256: sha256(updated), backup };
  await writeFile(resolve(viewRoot, "permanent-patch-recovery.json"), `${JSON.stringify(record, null, 2)}\n`, { flag: "wx" });
  return { applied: true, ...record };
}

export function createDebouncedSorter(sort, delayMs = 80) {
  let timer = null, stopped = false;
  const trigger = () => {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; void sort(); }, delayMs);
  };
  return { trigger, stop() { stopped = true; clearTimeout(timer); } };
}

async function run() {
  const repoRoot = resolve(process.argv[2] || ".");
  const opsRoot = resolve(repoRoot, ".local/nn-render-research");
  const viewRoot = resolve(repoRoot, ".local/nn-render-research/view-order");
  const outputDir = resolve(repoRoot, "hd-2d/character-lab/work/nn-render");
  const indexFile = resolve(outputDir, "index.html");
  const sourceFile = resolve(repoRoot, "hd-2d/character-lab/tools/gs-nn-render/research-loop/progress.mjs");
  const lock = resolve(viewRoot, "owner.lock");
  await mkdir(viewRoot, { recursive: true });
  await mkdir(lock);
  const token = randomUUID(), startFingerprint = fingerprint(process.pid);
  if (!startFingerprint || startFingerprint === "dead") throw new Error("cannot fingerprint report-order watcher");
  await writeFile(resolve(lock, "owner.json"), `${JSON.stringify({ pid: process.pid, startFingerprint, token })}\n`);
  const log = (event) => appendFile(resolve(viewRoot, "events.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`);
  let busy = false, pending = false, closed = false;
  const sort = async () => {
    if (busy) { pending = true; return; }
    busy = true;
    try { await log({ event: "sort", ...(await sortReportFile(indexFile)) }); }
    catch (error) { await log({ event: "sort-error", error: error.message }); }
    finally { busy = false; if (pending) { pending = false; queueMicrotask(sort); } }
  };
  const debounced = createDebouncedSorter(sort);
  let watcher = null, pollTimer = null, lastMtime = (await stat(indexFile)).mtimeMs;
  const startPolling = async (reason) => {
    if (pollTimer || closed) return;
    watcher?.close(); watcher = null;
    await log({ event: "watch-fallback", reason });
    pollTimer = setInterval(async () => {
      const current = await stat(indexFile).catch(() => null);
      if (current && current.mtimeMs !== lastMtime) { lastMtime = current.mtimeMs; debounced.trigger(); }
    }, 500);
  };
  try {
    watcher = watch(outputDir, (event, name) => { if (name === "index.html" && event === "rename") debounced.trigger(); });
    watcher.on("error", (error) => void startPolling(error.code || error.message));
  } catch (error) { await startPolling(error.code || error.message); }
  const finishIfSafe = async () => {
    const result = await applyPermanentPatch({ sourceFile, opsRoot, viewRoot });
    if (!result.applied) return;
    await log({ event: "permanent-patch", ...result });
    await sort();
    await close("permanent-patch-applied");
  };
  const safetyTimer = setInterval(() => void finishIfSafe().catch((error) => log({ event: "patch-error", error: error.message })), 30_000);
  async function close(reason) {
    if (closed) return;
    closed = true; clearInterval(safetyTimer); clearInterval(pollTimer); debounced.stop(); watcher?.close();
    await log({ event: "stop", reason });
    const owner = await maybeJson(resolve(lock, "owner.json"));
    if (owner?.token === token) await rm(lock, { recursive: true, force: true });
  }
  process.once("SIGTERM", () => void close("SIGTERM").then(() => process.exit(0)));
  process.once("SIGINT", () => void close("SIGINT").then(() => process.exit(0)));
  await log({ event: "start", pid: process.pid, startFingerprint });
  await sort();
  await finishIfSafe();
}

const runningDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (runningDirectly) await run();
