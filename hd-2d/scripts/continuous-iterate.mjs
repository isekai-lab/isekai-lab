import { createHash, randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { lstat, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { regenerateProgress } from "./build-progress.mjs";
import { policyIntervalContext, readContinuousPolicy, trailingPolicyUnimproved, verifyPolicyFrozenFiles, verifyPolicyTarget } from "./continuous-policy.mjs";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const DEFAULT_ROOT = resolve(REPO_ROOT, ".local/hd2d-continuous");
const FAILURE_DELAYS_MS = [5_000, 30_000];
const ART_OUTCOMES = new Set(["improved", "rejected", "repair", "unknown"]);
const CONTROLLER_OUTCOMES = new Set(["completed", "waiting", "failed"]);
const fail = (message) => { throw new Error(`hd2d:continuous: ${message}`); };
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const nonEmpty = (value, name) => {
  if (typeof value !== "string" || !value.trim()) fail(`${name} must be a non-empty string`);
  return value.trim();
};
const paths = (root = DEFAULT_ROOT) => {
  const base = resolve(root);
  return {
    base,
    state: resolve(base, "state.json"),
    lock: resolve(base, "owner.lock"),
    owner: resolve(base, "owner.lock/owner.json"),
    stop: resolve(base, "stop-request.json"),
    intervals: resolve(base, "intervals"),
    schema: resolve(base, "child-result.schema.json"),
  };
};
const readJson = async (file) => JSON.parse(await readFile(file, "utf8"));
const maybeJson = async (file) => readJson(file).catch((error) => {
  if (error?.code === "ENOENT") return null;
  throw error;
});
async function atomicJson(file, value) {
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`);
  await rename(temp, file);
}
const iso = (deps) => deps.now().toISOString();
const processFingerprint = (pid) => {
  const result = spawnSync("ps", ["-p", String(pid), "-o", "lstart="], { encoding: "utf8" });
  return result.status === 0 && result.stdout.trim() ? result.stdout.trim() : null;
};
const pidAlive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (error) { return error?.code === "EPERM"; }
};
const defaults = {
  now: () => new Date(),
  uuid: randomUUID,
  pid: process.pid,
  fingerprint: processFingerprint,
  pidAlive,
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
};

function ownerIsLive(owner, deps) {
  if (!isObject(owner) || !Number.isInteger(owner.pid) || (typeof owner.processFingerprint !== "string" && owner.processFingerprint !== null)) return false;
  if (!deps.pidAlive(owner.pid)) return false;
  if (owner.processFingerprint === null) return true;
  const actual = deps.fingerprint(owner.pid);
  // If the platform cannot identify a live process, conservatively retain its lock.
  return actual === null || actual === owner.processFingerprint;
}

async function acquireOwner(p, deps) {
  await mkdir(p.base, { recursive: true });
  for (;;) {
    try {
      await mkdir(p.lock);
      break;
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      const old = await maybeJson(p.owner).catch(() => null);
      if (!old || ownerIsLive(old, deps)) fail(`another owner holds ${relative(REPO_ROOT, p.lock)}${old?.sessionId ? ` (session ${old.sessionId})` : ""}`);
      // Serialize reclaimers, then re-read: an earlier snapshot must never
      // authorize renaming a different controller's freshly published lock.
      const recoveryClaim = resolve(p.base, "owner-recovery.lock");
      try { await mkdir(recoveryClaim); } catch (claimError) {
        if (claimError?.code === "EEXIST") fail("owner recovery is already claimed; inspect owner-recovery.lock before retrying");
        throw claimError;
      }
      try {
        const current = await maybeJson(p.owner).catch(() => null);
        if (!current || current.sessionId !== old.sessionId || current.pid !== old.pid || current.processFingerprint !== old.processFingerprint || ownerIsLive(current, deps)) {
          fail("owner changed during recovery; re-read status before retrying");
        }
        const stale = `${p.lock}.stale-${deps.uuid()}`;
        try { await rename(p.lock, stale); } catch (renameError) {
          if (renameError?.code === "ENOENT") continue;
          throw renameError;
        }
        await rm(stale, { recursive: true, force: true });
      } finally {
        await rm(recoveryClaim, { recursive: true, force: true });
      }
    }
  }
  const fingerprint = deps.fingerprint(deps.pid);
  if (!fingerprint) {
    await rm(p.lock, { recursive: true, force: true });
    fail("cannot determine this controller process identity; refusing an unsafe owner lock");
  }
  const owner = { schemaVersion: 1, sessionId: deps.uuid(), pid: deps.pid, processFingerprint: fingerprint, acquiredAt: iso(deps) };
  await atomicJson(p.owner, owner);
  return owner;
}

async function releaseOwner(p, sessionId) {
  const current = await maybeJson(p.owner).catch(() => null);
  if (current?.sessionId === sessionId) await rm(p.lock, { recursive: true, force: true });
}

const CHILD_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  additionalProperties: false,
  required: ["schemaVersion", "controllerOutcome", "artOutcome", "summary", "nextAction", "freshEvidence", "hardBlocker"],
  properties: {
    schemaVersion: { type: "integer", const: 1 },
    controllerOutcome: { type: "string", enum: ["completed", "waiting", "failed"] },
    artOutcome: { type: "string", enum: ["improved", "rejected", "repair", "unknown"] },
    summary: { type: "string", minLength: 1 },
    nextAction: { type: "string", minLength: 1 },
    freshEvidence: { type: "array", items: { type: "object", additionalProperties: false, required: ["path", "summary"], properties: { path: { type: "string", minLength: 1 }, summary: { type: "string", minLength: 1 } } } },
    hardBlocker: { type: ["string", "null"] },
  },
};

async function ensureLayout(p) {
  await mkdir(p.intervals, { recursive: true });
  await atomicJson(p.schema, CHILD_SCHEMA);
}

function childPrompt(intervalId, customTask = null, policyContext = null) {
  if (customTask) return `Run exactly one controller smoke/check task for isekai-lab. Read AGENTS.md first and preserve all existing work. Do not edit project files, deploy, commit, push, or make remote changes. Interval identity: ${intervalId}. This is a one-shot controller check, not evidence of art improvement and it must not continue into the default art task.\n\nCustom task:\n${customTask}\n\nReturn only the required JSON result. Use artOutcome \"unknown\" and freshEvidence [] because this check is not an art interval.`;
  const policy = policyContext ? `\n\nContinuous cave policy (immutable target; do not alter it):\n${JSON.stringify({ policyId: policyContext.policy.policyId, target: policyContext.policy.target, initialReport: policyContext.policy.initialReport, initialCapture: policyContext.policy.initialCapture, scope: policyContext.policy.scope, stage: policyContext.policy.stage, artIntervalNumber: policyContext.artIntervalNumber, reviewDue: policyContext.reviewDue, researchRequired: policyContext.researchRequired, recentOutcomes: policyContext.recentOutcomes, priorNextAction: policyContext.nextAction }, null, 2)}\nUse the fixed target only as a local comparison target; it is never a runtime asset. Carry the prior next action forward unless current image evidence requires a better bounded action.${policyContext.reviewDue ? " This is a cadence review: create a fresh loop-review.json that compares the current interval with the prior two visual trends." : ""}${policyContext.researchRequired ? " The prior completed window has no improved outcome. Fresh primary-source research must produce a materially different method before selecting this interval's hypothesis." : ""}` : "";
  return `Run one bounded HD-2D background-art improvement interval for isekai-lab. Read AGENTS.md and hd-2d/visual-loop/continuous-task.md first, then follow them exactly. Read hd-2d/visual-loop/continuous-README.md for the controller contract. Interval identity: ${intervalId}.${policy} The outer controller's owner/state/receipts under .local/hd2d-continuous are read-only to you. This restriction does not apply to the tracked art-iteration workflow: you must use the supported npm run hd2d:iterate -- status/start/halt/resume/finish commands and their generated hd-2d/iterations state and scorecard as continuous-task.md requires. Before returning final JSON, run npm run hd2d:progress so the offline progress page includes currently captured evidence, including waiting work. A sandbox EPERM is not itself a hard blocker: follow continuous-task.md's narrow auto-reviewed escalation and delegation handoff contract before waiting. Return only the required JSON result. Do not deploy, commit, push, or make remote changes.`;
}

export function codexInvocation({ repoRoot = REPO_ROOT, schemaFile, resultFile, sandbox = "workspace-write", executable = process.env.CODEX_EXECUTABLE || "codex" }) {
  const sandboxArgs = sandbox === "workspace-write"
    ? ["--approve-for-me"]
    : ["--sandbox", sandbox];
  return {
    executable,
    args: ["--search", "exec", "-C", repoRoot, ...sandboxArgs, "--json", "--output-schema", schemaFile, "--output-last-message", resultFile, "-"],
  };
}

export async function spawnCodex(spec, deps) {
  const invocation = codexInvocation(spec);
  const child = spawn(invocation.executable, invocation.args, { cwd: spec.repoRoot, stdio: ["pipe", "pipe", "pipe"] });
  const started = Number.isInteger(child.pid);
  let stdoutBytes = 0, stderrBytes = 0;
  // Install listeners before any asynchronous owner/receipt write. Fast CLI
  // failures must not disappear while onSpawn is still pending.
  child.stdout.on("data", (chunk) => { stdoutBytes += chunk.length; spec.stdout.write(chunk); });
  child.stderr.on("data", (chunk) => { stderrBytes += chunk.length; spec.stderr.write(chunk); });
  child.stdin.on("error", () => { /* close/error below records early exit/EPIPE */ });
  const completion = new Promise((done) => {
    child.on("error", (error) => done({ code: -1, signal: null, started, error: error.message }));
    child.on("close", (code, signal) => done({ code, signal, started, stdoutBytes, stderrBytes }));
  });
  if (started) await spec.onSpawn?.(child.pid, deps.fingerprint(child.pid));
  child.stdin.end(spec.prompt);
  return completion;
}

function safeEvidencePath(repoRoot, value) {
  nonEmpty(value, "freshEvidence.path");
  if (value.startsWith("/") || value.includes("\\") || value.split("/").includes("..")) fail("freshEvidence.path must be repository-relative");
  const absolute = resolve(repoRoot, value);
  if (relative(repoRoot, absolute).startsWith(`..${sep}`)) fail("freshEvidence.path escapes the repository");
  return absolute;
}

async function validateResult(result, { repoRoot, startedMs, requireProgress = true }) {
  if (!isObject(result) || result.schemaVersion !== 1 || !CONTROLLER_OUTCOMES.has(result.controllerOutcome) || !ART_OUTCOMES.has(result.artOutcome)) fail("child result does not match the controller contract");
  nonEmpty(result.summary, "summary"); nonEmpty(result.nextAction, "nextAction");
  if (!Array.isArray(result.freshEvidence)) fail("freshEvidence must be an array");
  if (result.controllerOutcome === "waiting" && (typeof result.hardBlocker !== "string" || !result.hardBlocker.trim())) fail("waiting requires a hardBlocker");
  if (result.controllerOutcome !== "waiting" && result.hardBlocker !== null) fail("hardBlocker must be null unless waiting");
  const evidence = [];
  for (const item of result.freshEvidence) {
    if (!isObject(item)) fail("freshEvidence items must be objects");
    const absolute = safeEvidencePath(repoRoot, item.path);
    nonEmpty(item.summary, "freshEvidence.summary");
    const info = await stat(absolute).catch(() => null);
    if (!info?.isFile()) fail(`fresh evidence is not a regular file: ${item.path}`);
    if (info.mtimeMs + 1_000 < startedMs) fail(`evidence predates this interval: ${item.path}`);
    const sha256 = createHash("sha256").update(await readFile(absolute)).digest("hex");
    evidence.push({ path: item.path, summary: item.summary.trim(), sha256 });
  }
  if (requireProgress && result.controllerOutcome === "completed" && evidence.length === 0) fail("every completed art interval needs a fresh durable evidence artifact, including a repair or rejection");
  return { ...result, summary: result.summary.trim(), nextAction: result.nextAction.trim(), freshEvidence: evidence };
}

async function intervalReceipts(p) {
  const dirs = await (await import("node:fs/promises")).readdir(p.intervals, { withFileTypes: true });
  return Promise.all(dirs.filter((entry) => entry.isDirectory()).map(async (entry) => ({ id: entry.name, receipt: await maybeJson(resolve(p.intervals, entry.name, "receipt.json")) })));
}

async function validatePolicyReview(result, { repoRoot, policyContext }) {
  const evidence = new Map(result.freshEvidence.map((item) => [item.path, item]));
  const report = [...evidence.keys()].find((path) => path.endsWith("/index.html") || path === "index.html" || path.endsWith("/report.md") || path === "report.md");
  if (!report) fail("a policy interval requires a fresh user report (index.html or report.md) in freshEvidence");
  const reviewPath = [...evidence.keys()].find((path) => path.endsWith("/loop-review.json") || path === "loop-review.json");
  if (!reviewPath) fail("a policy interval requires fresh loop-review.json in freshEvidence");
  const review = await readJson(safeEvidencePath(repoRoot, reviewPath));
  if (!isObject(review) || review.policyId !== policyContext.policy.policyId || review.artIntervalNumber !== policyContext.artIntervalNumber || review.reviewDue !== policyContext.reviewDue || !["improving", "stagnant", "uncertain"].includes(review.stagnation) || !Array.isArray(review.observations) || !review.observations.length || review.observations.some((item) => typeof item !== "string" || !item.trim()) || typeof review.nextHypothesis !== "string" || !review.nextHypothesis.trim()) fail("loop-review.json does not match the policy review contract");
  if (policyContext.reviewDue && review.observations.length < 3) fail("a due policy review must record current plus prior-two visual trends");
  if (policyContext.researchRequired || review.stagnation === "stagnant") {
    if (!isObject(review.research) || typeof review.research.path !== "string" || !review.research.path.trim()) fail("the policy review requires research.path");
    if (!evidence.has(review.research.path)) fail("required policy research.path must be a freshEvidence path");
  }
}

async function interruptedState(p, state, deps) {
  if (!state?.currentIntervalId) return null;
  const receiptFile = resolve(p.intervals, state.currentIntervalId, "receipt.json");
  const receipt = await maybeJson(receiptFile);
  if (!receipt || !new Set(["launched", "incomplete"]).has(receipt.status)) return null;
  const child = receipt.child;
  const live = child && ownerIsLive({ pid: child.pid, processFingerprint: child.processFingerprint }, deps);
  return { receiptFile, receipt, live };
}

async function writeState(p, state) {
  await atomicJson(p.state, state);
  // Derived pages never control the durable controller state. A renderer fault is a warning.
  if (p.base === DEFAULT_ROOT) await regenerateProgress();
  return state;
}

async function executeInterval({ p, state, owner, deps, repoRoot, spawnInterval, customTask, sandbox, policy }) {
  const sequence = state.intervalSequence + 1;
  let policyContext = null;
  if (policy) {
    await verifyPolicyTarget(repoRoot, policy);
    await verifyPolicyFrozenFiles(repoRoot, policy);
    policyContext = policyIntervalContext({ policy, receipts: await intervalReceipts(p), sequence, nextAction: state.nextAction });
  }
  const intervalId = `interval-${String(sequence).padStart(6, "0")}`;
  const dir = resolve(p.intervals, intervalId);
  await mkdir(dir);
  const startedAt = iso(deps);
  const receiptFile = resolve(dir, "receipt.json");
  let receipt = { schemaVersion: 1, intervalId, status: "launched", sessionId: owner.sessionId, startedAt, child: null, operation: "codex exec bounded background-art interval", ...(policyContext ? { policyId: policy.policyId, artIntervalNumber: policyContext.artIntervalNumber } : {}) };
  await atomicJson(receiptFile, receipt);
  state = await writeState(p, { ...state, status: "active", intervalSequence: sequence, currentIntervalId: intervalId, lastOperation: "child-active", reason: null, updatedAt: startedAt });
  const stdout = await import("node:fs").then(({ createWriteStream }) => createWriteStream(resolve(dir, "events.jsonl"), { flags: "a" }));
  const stderr = await import("node:fs").then(({ createWriteStream }) => createWriteStream(resolve(dir, "stderr.log"), { flags: "a" }));
  const resultFile = resolve(dir, "result.json");
  let execution;
  try {
    execution = await spawnInterval({ repoRoot, schemaFile: p.schema, resultFile, sandbox, prompt: childPrompt(intervalId, customTask, policyContext), stdout, stderr, onSpawn: async (pid, fingerprint) => {
      receipt = { ...receipt, child: { pid, processFingerprint: fingerprint } };
      await atomicJson(receiptFile, receipt);
    } }, deps);
  } finally {
    await Promise.all([new Promise((done) => stdout.end(done)), new Promise((done) => stderr.end(done))]);
  }
  if (execution.code !== 0) {
    if (execution.started !== false) {
      receipt = { ...receipt, status: "incomplete", finishedAt: iso(deps), execution };
      await atomicJson(receiptFile, receipt);
      return { state, interrupted: `Child ${intervalId} exited ${execution.code} after launch; work/evaluation may be incomplete.`, intervalId };
    }
    receipt = { ...receipt, status: "failed-before-start", finishedAt: iso(deps), execution };
    await atomicJson(receiptFile, receipt);
    return { state: { ...state, currentIntervalId: null }, failure: `codex exec exited ${execution.code}${execution.signal ? ` (${execution.signal})` : ""}` };
  }
  try {
    const result = await validateResult(await readJson(resultFile), { repoRoot, startedMs: Date.parse(startedAt), requireProgress: !customTask });
    if (policyContext) {
      try {
        await verifyPolicyFrozenFiles(repoRoot, policy);
      } catch (error) {
        receipt = { ...receipt, status: "frozen-file-drift", finishedAt: iso(deps), execution, validationError: error.message };
        await atomicJson(receiptFile, receipt);
        return { state: { ...state, currentIntervalId: null }, policyFrozenDrift: error.message };
      }
    }
    if (policyContext && result.controllerOutcome === "completed") await validatePolicyReview(result, { repoRoot, policyContext });
    receipt = { ...receipt, status: result.controllerOutcome, finishedAt: iso(deps), execution, result };
    await atomicJson(receiptFile, receipt);
    const consecutiveUnimproved = policyContext && result.controllerOutcome === "completed"
      ? trailingPolicyUnimproved(await intervalReceipts(p), policy)
      : 0;
    return { state: { ...state, currentIntervalId: null }, result, consecutiveUnimproved };
  } catch (error) {
    receipt = { ...receipt, status: "incomplete", finishedAt: iso(deps), execution, validationError: error.message };
    await atomicJson(receiptFile, receipt);
    return { state, interrupted: `Child ${intervalId} exited after launch but its result/evidence is invalid: ${error.message}`, intervalId };
  }
}

async function stopRequested(p, sessionId) {
  const request = await maybeJson(p.stop);
  return request && (request.targetSessionId === sessionId || request.targetSessionId === null) ? request : null;
}

export async function runContinuous(options = {}, injected = {}) {
  const deps = { ...defaults, ...injected };
  const runStartedMs = deps.now().getTime();
  const p = paths(options.root);
  const repoRoot = resolve(options.repoRoot || REPO_ROOT);
  let customTask = null;
  if (options.taskFile) {
    const taskPath = safeEvidencePath(repoRoot, options.taskFile);
    const info = await lstat(taskPath).catch(() => null);
    if (!info?.isFile() || info.isSymbolicLink()) fail("--task must be a repository-relative regular file, not a symlink");
    customTask = await readFile(taskPath, "utf8");
    nonEmpty(customTask, "task file");
  }
  const sandbox = options.sandbox || (customTask ? "read-only" : "workspace-write");
  if (!customTask && repoRoot === REPO_ROOT && p.base !== DEFAULT_ROOT) fail("alternate operations roots require a one-shot --task; the art loop uses one project-wide owner root");
  if (!new Set(["read-only", "workspace-write"]).has(sandbox)) fail("sandbox must be read-only or workspace-write");
  if (!customTask && sandbox !== "workspace-write") fail("the default art task requires workspace-write; read-only is only for --task checks");
  const policy = customTask ? null : await readContinuousPolicy(repoRoot);
  const mode = options.mode || "run";
  if (!new Set(["run", "resume"]).has(mode)) fail("mode must be run or resume");
  if (options.maxIntervals !== undefined && (!Number.isInteger(options.maxIntervals) || options.maxIntervals < 1)) fail("maxIntervals must be a positive integer");
  await ensureLayout(p);
  const owner = await acquireOwner(p, deps);
  let launched = 0;
  try {
    let recoveredUnimprovedLimit = 0;
    let state = await maybeJson(p.state);
    if (!state) {
      if (mode === "resume") fail("nothing to resume");
      state = { schemaVersion: 1, status: "stopped", intervalSequence: 0, consecutiveFailures: 0, currentIntervalId: null, lastOperation: "initialized", reason: null, nextAction: "Start the first bounded interval.", updatedAt: iso(deps) };
    } else if (mode === "run") fail(`state already exists with status ${state.status}; use resume`);

    // A crash can occur after receipt publication but before the state handoff.
    // Recover that decision instead of losing its next action or repeating it.
    if (state.currentIntervalId) {
      const completed = await maybeJson(resolve(p.intervals, state.currentIntervalId, "receipt.json"));
      if (completed && ["completed", "waiting", "failed"].includes(completed.status) && completed.result) {
        state = { ...state, currentIntervalId: null, lastOperation: "recovered-receipt", reason: completed.result.summary, nextAction: completed.result.nextAction };
        if (policy?.maxConsecutiveUnimproved) {
          recoveredUnimprovedLimit = trailingPolicyUnimproved(await intervalReceipts(p), policy);
          if (recoveredUnimprovedLimit < policy.maxConsecutiveUnimproved) recoveredUnimprovedLimit = 0;
        }
      } else if (!completed) {
        await writeState(p, { ...state, status: "waiting", lastOperation: "missing-receipt", reason: "Pending interval has no receipt; inspect and reconcile its identity before resume.", updatedAt: iso(deps) });
        fail("pending interval receipt is missing; refusing a blind restart");
      }
    }
    const interrupted = await interruptedState(p, state, deps);
    if (interrupted?.live) fail(`child for ${state.currentIntervalId} is still live; do not start a concurrent owner`);
    if (interrupted) {
      if (options.acknowledgeIncomplete !== state.currentIntervalId) {
        state = await writeState(p, { ...state, status: "waiting", lastOperation: "crash-recovery", reason: `Interrupted interval ${state.currentIntervalId} has no completed receipt.`, nextAction: `Inspect its logs/result, then resume with --acknowledge-incomplete ${state.currentIntervalId} --reason ... --next ...`, updatedAt: iso(deps) });
        fail(state.reason);
      }
      nonEmpty(options.reason, "reason"); nonEmpty(options.next, "next");
      await atomicJson(interrupted.receiptFile, { ...interrupted.receipt, status: "reconciled-incomplete", reconciledAt: iso(deps), reconciliation: { reason: options.reason.trim(), nextAction: options.next.trim() } });
      state = { ...state, status: "stopped", currentIntervalId: null, lastOperation: "reconciled-incomplete", reason: options.reason.trim(), nextAction: options.next.trim(), updatedAt: iso(deps) };
    }
    const startupStop = await maybeJson(p.stop);
    if (!startupStop || Date.parse(startupStop.requestedAt) < runStartedMs || (startupStop.targetSessionId !== null && startupStop.targetSessionId !== owner.sessionId)) {
      await rm(p.stop, { force: true });
    }
    if (recoveredUnimprovedLimit) {
      return writeState(p, { ...state, status: "waiting", currentIntervalId: null, lastOperation: "policy-unimproved-limit", reason: `${recoveredUnimprovedLimit} consecutive completed policy intervals produced no accepted improvement.`, nextAction: "The completed receipt was recovered without replay. Review the receipts and explicitly resume only with a materially different bounded hypothesis.", updatedAt: iso(deps) });
    }
    state = await writeState(p, { ...state, status: "active", sessionId: owner.sessionId, lastOperation: "controller-started", reason: null, updatedAt: iso(deps) });

    for (;;) {
      const stop = await stopRequested(p, owner.sessionId);
      if (stop) {
        state = await writeState(p, { ...state, status: "stopped", currentIntervalId: null, lastOperation: "graceful-stop", reason: stop.reason, nextAction: "Resume when ready; no child was interrupted.", updatedAt: iso(deps) });
        await rm(p.stop, { force: true });
        return state;
      }
      if (options.maxIntervals !== undefined && launched >= options.maxIntervals) {
        return writeState(p, { ...state, status: "stopped", currentIntervalId: null, lastOperation: "max-intervals", reason: `Reached --max-intervals ${options.maxIntervals}.`, nextAction: "Review receipts, then resume if appropriate.", updatedAt: iso(deps) });
      }
      let outcome;
      try {
        outcome = await executeInterval({ p, state, owner, deps, repoRoot, spawnInterval: injected.spawnInterval || spawnCodex, customTask, sandbox, policy });
      } catch (error) {
        if (policy && String(error?.message).includes("policy target")) return writeState(p, { ...state, status: "waiting", currentIntervalId: null, lastOperation: "policy-target-drift", reason: error.message, nextAction: "Restore the fixed target file exactly, verify its SHA-256 against cave-loop-policy.json, then resume.", updatedAt: iso(deps) });
        if (policy && String(error?.message).includes("policy frozen file")) return writeState(p, { ...state, status: "waiting", currentIntervalId: null, lastOperation: "policy-frozen-file-drift", reason: error.message, nextAction: "Do not restore or overwrite the protected file automatically. Inspect the concurrent change, update the policy only through an explicit review, then resume.", updatedAt: iso(deps) });
        throw error;
      }
      state = outcome.state;
      launched += 1;
      if (outcome.policyFrozenDrift) {
        return writeState(p, { ...state, status: "waiting", currentIntervalId: null, lastOperation: "policy-frozen-file-drift", reason: outcome.policyFrozenDrift, nextAction: "The child result was not accepted. Do not restore or overwrite the protected file automatically; inspect the concurrent change and explicitly review the policy before resuming.", updatedAt: iso(deps) });
      }
      if (outcome.interrupted) {
        return writeState(p, { ...state, status: "waiting", lastOperation: "incomplete-child", reason: outcome.interrupted, nextAction: `Inspect ${outcome.intervalId} logs and outputs, then resume with --acknowledge-incomplete ${outcome.intervalId} --reason ... --next ...`, updatedAt: iso(deps) });
      }
      if (outcome.result?.controllerOutcome === "waiting") {
        return writeState(p, { ...state, status: "waiting", consecutiveFailures: 0, lastOperation: "child-waiting", reason: outcome.result.hardBlocker, nextAction: outcome.result.nextAction, updatedAt: iso(deps) });
      }
      if (outcome.result?.controllerOutcome === "completed") {
        state = await writeState(p, { ...state, status: "active", consecutiveFailures: 0, lastOperation: `interval-${outcome.result.artOutcome}`, reason: outcome.result.summary, nextAction: outcome.result.nextAction, updatedAt: iso(deps) });
        if (customTask) return writeState(p, { ...state, status: "stopped", lastOperation: "one-shot-task", reason: "Custom task completed; default art continuation was not started.", updatedAt: iso(deps) });
        if (policy?.maxConsecutiveUnimproved && outcome.consecutiveUnimproved >= policy.maxConsecutiveUnimproved) {
          return writeState(p, { ...state, status: "waiting", currentIntervalId: null, lastOperation: "policy-unimproved-limit", reason: `${outcome.consecutiveUnimproved} consecutive completed policy intervals produced no accepted improvement.`, nextAction: "Review the completed receipts and explicitly resume only with a materially different bounded hypothesis.", updatedAt: iso(deps) });
        }
        continue;
      }
      const count = (state.consecutiveFailures || 0) + 1;
      if (count >= 3 || outcome.result?.controllerOutcome === "failed") {
        return writeState(p, { ...state, status: "failed", consecutiveFailures: count, lastOperation: "failure-limit", reason: outcome.failure || outcome.result?.summary, nextAction: outcome.result?.nextAction || "Inspect the failed receipt and correct the blocker before resume.", updatedAt: iso(deps) });
      }
      const delay = FAILURE_DELAYS_MS[count - 1];
      state = await writeState(p, { ...state, status: "active", consecutiveFailures: count, lastOperation: "failure-backoff", reason: outcome.failure, nextAction: `Retry after ${delay} ms; stop remains available.`, updatedAt: iso(deps) });
      await deps.sleep(delay);
    }
  } finally {
    await releaseOwner(p, owner.sessionId);
  }
}

export async function requestStop({ root = DEFAULT_ROOT, reason = "Graceful stop requested." } = {}, injected = {}) {
  const deps = { ...defaults, ...injected };
  const p = paths(root);
  await mkdir(p.base, { recursive: true });
  const owner = await maybeJson(p.owner).catch(() => null);
  const live = owner && ownerIsLive(owner, deps);
  const request = { schemaVersion: 1, requestedAt: iso(deps), reason: nonEmpty(reason, "reason"), targetSessionId: live ? owner.sessionId : null };
  if (live) {
    await atomicJson(p.stop, request);
    return { ...request, status: "requested", note: "The active child is not signaled; stop occurs between intervals." };
  }
  const state = await maybeJson(p.state);
  const pending = await interruptedState(p, state, deps);
  if (state) await writeState(p, { ...state, status: pending ? "waiting" : "stopped", lastOperation: "stop-no-live-owner", reason: pending ? `${request.reason} Controller absent; pending child ${pending.live ? "is still live" : "requires reconciliation"}.` : request.reason, nextAction: state.currentIntervalId ? "Inspect the pending interval and child before resuming; its identity was preserved." : "Resume when ready.", updatedAt: iso(deps) });
  // Also covers stop arriving while the lock directory exists but its owner
  // metadata is still being published. A later explicit resume clears old requests.
  await atomicJson(p.stop, request);
  return { ...request, status: pending ? "waiting" : "stopped", note: "No live controller was found. Any pending interval identity is preserved; its child may still require reconciliation." };
}

export async function continuousStatus({ root = DEFAULT_ROOT } = {}, injected = {}) {
  const deps = { ...defaults, ...injected };
  const p = paths(root);
  const state = await maybeJson(p.state);
  const owner = await maybeJson(p.owner).catch(() => null);
  const stop = await maybeJson(p.stop);
  return { schemaVersion: 1, state: state || { status: "not-started" }, owner: owner ? { sessionId: owner.sessionId, pid: owner.pid, live: ownerIsLive(owner, deps) } : null, stopRequest: stop };
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const allowed = command === "status" ? new Set(["--root"]) : command === "stop" ? new Set(["--root", "--reason"]) : new Set(["--root", "--task", "--sandbox", "--max-intervals", "--acknowledge-incomplete", "--reason", "--next"]);
  for (let i = 0; i < rest.length; i += 2) {
    if (!allowed.has(rest[i]) || !rest[i + 1] || rest[i + 1].startsWith("--")) fail(`unknown flag or missing value: ${rest[i]}`);
  }
  const value = (flag) => {
    const index = rest.indexOf(flag);
    if (index < 0 || !rest[index + 1]) fail(`missing ${flag}`);
    return rest[index + 1];
  };
  const optional = (flag) => rest.includes(flag) ? value(flag) : undefined;
  if (command === "status") return { command, options: { root: optional("--root") } };
  if (command === "stop") return { command, options: { root: optional("--root"), reason: optional("--reason") } };
  if (command === "run" || command === "resume") return { command, options: { mode: command, root: optional("--root"), taskFile: optional("--task"), sandbox: optional("--sandbox"), maxIntervals: optional("--max-intervals") === undefined ? undefined : Number(value("--max-intervals")), acknowledgeIncomplete: optional("--acknowledge-incomplete"), reason: optional("--reason"), next: optional("--next") } };
  fail("usage: hd2d:continuous <run|status|stop|resume> [--root PATH] [--task REPO_RELATIVE_PATH] [--sandbox read-only|workspace-write] [--max-intervals N] [--acknowledge-incomplete ID --reason TEXT --next TEXT]");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const { command, options } = parseArgs(process.argv.slice(2));
    const result = command === "status" ? await continuousStatus(options) : command === "stop" ? await requestStop(options) : await runContinuous(options);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
