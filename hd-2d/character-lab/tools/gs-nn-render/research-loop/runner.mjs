import { createHash, randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { rebuildProgress } from "./progress.mjs";
import { withHeartbeat } from "./live-status.mjs";

export const REPO = resolve(import.meta.dirname, "../../../../..");
export const OPS = resolve(REPO, ".local/nn-render-research");
export const LOOP = "hd-2d/character-lab/tools/gs-nn-render/research-loop";
export const CYCLES = "hd-2d/character-lab/work/nn-render/research/cycles";

const controllerOutcomes = new Set(["completed", "waiting", "failed"]);
const researchOutcomes = new Set(["improved", "rejected", "diagnostic", "unknown"]);
const adoptions = new Set(["adopt", "reject", "defer", "unknown"]);
const stagnationValues = new Set(["improving", "stagnant", "uncertain"]);
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const fail = (message) => { throw new Error(`nn-render: ${message}`); };
const nonEmpty = (value, name) => {
  if (typeof value !== "string" || !value.trim()) fail(`${name} must be non-empty`);
  return value.trim();
};
const readJson = async (file) => JSON.parse(await readFile(file, "utf8"));
const maybeJson = async (file) => readJson(file).catch((error) => {
  if (error?.code === "ENOENT") return null;
  throw error;
});
const digest = async (file) => createHash("sha256").update(await readFile(file)).digest("hex");

const defaults = {
  now: () => new Date(), pid: process.pid, uuid: randomUUID,
  fingerprint(pid) {
    const result = spawnSync("ps", ["-p", String(pid), "-o", "lstart="], { encoding: "utf8" });
    return result.status === 0 && result.stdout.trim() ? result.stdout.trim() : null;
  },
  alive(pid) {
    try { process.kill(pid, 0); return true; } catch (error) { return error?.code === "EPERM"; }
  },
};
const iso = (deps) => deps.now().toISOString();
async function atomicJson(file, value, deps = defaults) {
  const temp = `${file}.${deps.pid}.${deps.uuid()}.tmp`;
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`);
  await rename(temp, file);
}
function paths(ops) {
  return {
    ops, state: resolve(ops, "state.json"), lock: resolve(ops, "owner.lock"),
    owner: resolve(ops, "owner.lock/owner.json"), recovery: resolve(ops, "owner-recovery.lock"),
    stop: resolve(ops, "stop-request.json"), intervals: resolve(ops, "intervals"),
    schema: resolve(ops, "child-result.schema.json"),
  };
}
function isLive(owner, deps) {
  if (!object(owner) || !Number.isInteger(owner.pid) || typeof owner.startFingerprint !== "string") return false;
  if (!deps.alive(owner.pid)) return false;
  const actual = deps.fingerprint(owner.pid);
  return actual === null || actual === owner.startFingerprint;
}
async function acquire(p, deps) {
  await mkdir(p.ops, { recursive: true });
  for (;;) {
    try { await mkdir(p.lock); break; } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      const old = await maybeJson(p.owner).catch(() => null);
      if (!old || isLive(old, deps)) fail("another controller owns this research loop");
      try { await mkdir(p.recovery); } catch (claimError) {
        if (claimError?.code === "EEXIST") fail("stale owner recovery is already in progress");
        throw claimError;
      }
      try {
        const current = await maybeJson(p.owner).catch(() => null);
        if (!current || current.sessionId !== old.sessionId || current.pid !== old.pid
          || current.startFingerprint !== old.startFingerprint || isLive(current, deps)) {
          fail("owner changed during stale-lock recovery");
        }
        const stale = `${p.lock}.stale-${deps.uuid()}`;
        await rename(p.lock, stale);
        await rm(stale, { recursive: true, force: true });
      } finally { await rm(p.recovery, { recursive: true, force: true }); }
    }
  }
  const startFingerprint = deps.fingerprint(deps.pid);
  if (!startFingerprint) { await rm(p.lock, { recursive: true, force: true }); fail("cannot fingerprint controller PID"); }
  const owner = { schemaVersion: 1, sessionId: deps.uuid(), pid: deps.pid, startFingerprint, acquiredAt: iso(deps) };
  try { await atomicJson(p.owner, owner, deps); } catch (error) {
    await rm(p.lock, { recursive: true, force: true }); throw error;
  }
  return owner;
}
async function release(p, sessionId) {
  if ((await maybeJson(p.owner).catch(() => null))?.sessionId === sessionId) await rm(p.lock, { recursive: true, force: true });
}

export async function regularFile(repo, value, name = "path") {
  nonEmpty(value, name);
  if (value.startsWith("/") || value.includes("\\") || value.split("/").includes("..")) fail(`${name} must be repository-relative`);
  const file = resolve(repo, value), rel = relative(repo, file);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`)) fail(`${name} escapes repository`);
  let cursor = repo;
  for (const component of rel.split(sep)) {
    cursor = resolve(cursor, component);
    const info = await lstat(cursor).catch(() => null);
    if (!info || info.isSymbolicLink()) fail(`${name} is missing or traverses a symlink: ${value}`);
  }
  if (!(await lstat(file)).isFile()) fail(`${name} is not a regular file: ${value}`);
  return file;
}
async function validPng(file, name) {
  const data = await readFile(file), signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (data.length < 24 || !data.subarray(0, 8).equals(signature) || data.toString("ascii", 12, 16) !== "IHDR"
    || data.readUInt32BE(16) < 1 || data.readUInt32BE(20) < 1) fail(`${name} is not a valid positive-size PNG`);
}
export async function readPolicy(repo = REPO) {
  const policy = await readJson(resolve(repo, LOOP, "policy.json"));
  if (!object(policy) || policy.schemaVersion !== 1) fail("policy schemaVersion must be 1");
  nonEmpty(policy.id, "policy.id");
  if (policy.reviewEvery !== 3) fail("policy.reviewEvery must be exactly 3");
  for (const key of ["baseline", "floor", "initialCandidate", "historySeeds", "task", "firstAction"]) nonEmpty(policy[key], `policy.${key}`);
  if (!object(policy.frozenAsset) || !/^[a-f0-9]{64}$/.test(policy.frozenAsset.sha256 || "")) fail("frozen asset hash is invalid");
  await regularFile(repo, policy.frozenAsset.path, "frozenAsset.path");
  return policy;
}
export async function verifyFrozen(repo, policy) {
  const file = await regularFile(repo, policy.frozenAsset.path, "frozenAsset.path");
  if (await digest(file) !== policy.frozenAsset.sha256) fail(`frozen asset hash drifted: ${policy.frozenAsset.path}`);
}

const evidenceSchema = { type: "object", additionalProperties: false, required: ["path", "summary"], properties: { path: { type: "string", minLength: 1 }, summary: { type: "string", minLength: 1 } } };
export const CHILD_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema", type: "object", additionalProperties: false,
  required: ["schemaVersion", "controllerOutcome", "researchOutcome", "summary", "nextAction", "hardBlocker", "planPath", "evaluationPath", "reviewPath", "reportPath", "freshEvidence"],
  properties: {
    schemaVersion: { type: "integer", const: 1 }, controllerOutcome: { type: "string", enum: [...controllerOutcomes] },
    researchOutcome: { type: "string", enum: [...researchOutcomes] }, summary: { type: "string", minLength: 1 },
    nextAction: { type: "string", minLength: 1 }, hardBlocker: { type: ["string", "null"] },
    planPath: { type: "string", minLength: 1 }, evaluationPath: { type: "string", minLength: 1 },
    reviewPath: { type: "string", minLength: 1 }, reportPath: { type: "string", minLength: 1 },
    freshEvidence: { type: "array", items: evidenceSchema },
  },
};
const childFields = new Set(CHILD_SCHEMA.required);
export function codexInvocation({ repoRoot, schemaFile, resultFile, executable = process.env.CODEX_EXECUTABLE || "codex" }) {
  return { executable, args: ["--search", "exec", "-C", repoRoot, "--approve-for-me", "--json", "--output-schema", schemaFile, "--output-last-message", resultFile, "-"] };
}
export async function spawnCodex(spec, deps = defaults) {
  const invocation = codexInvocation(spec);
  const child = spawn(invocation.executable, invocation.args, { cwd: spec.repoRoot, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, CLAUDE_CODE_DISABLE_ARTIFACT: "1" } });
  const started = Number.isInteger(child.pid);
  let stdoutBytes = 0, stderrBytes = 0, settled = false;
  child.stdout.on("data", (chunk) => { stdoutBytes += chunk.length; spec.stdout.write(chunk); });
  child.stderr.on("data", (chunk) => { stderrBytes += chunk.length; spec.stderr.write(chunk); });
  child.stdin.on("error", () => {});
  const completion = new Promise((done) => {
    const finish = (result) => { if (!settled) { settled = true; done({ ...result, started, stdoutBytes, stderrBytes }); } };
    child.on("error", (error) => finish({ code: -1, signal: null, error: error.message }));
    child.on("close", (code, signal) => finish({ code, signal }));
  });
  if (started) {
    try { await spec.onSpawn(child.pid, deps.fingerprint(child.pid)); }
    catch (error) {
      child.stdin.end();
      const ended = await completion;
      return { ...ended, code: ended.code === 0 ? -1 : ended.code, registrationFailed: true, error: `child registration failed: ${error.message}` };
    }
  }
  child.stdin.end(spec.prompt);
  return completion;
}

const prefixFor = (id) => `${CYCLES}/${id}/`;
function promptFor(id, context) {
  return [
    "Run exactly one bounded NN-render research interval.",
    `Read AGENTS.md and ${LOOP}/task.md and follow them exactly.`,
    "The research-loop harness is read-only to the child. Do not launch another controller, edit its policy, or weaken its gates.",
    `Interval identity: ${id}. Write interval artifacts only below ${CYCLES}/${id}/.`,
    "Return only JSON matching the supplied schema.",
    `Immutable controller context: ${JSON.stringify(context)}`,
    "Qualitative measurement requires actual current-interval PNGs, observations, baseline/candidate references; do not invent scores.",
    context.requiredDirectionId ? `Execute directionId ${context.requiredDirectionId}.` : `Begin from: ${context.firstAction}`,
  ].join("\n\n");
}
async function receipts(p) {
  const entries = await readdir(p.intervals, { withFileTypes: true }).catch((error) => {
    if (error?.code === "ENOENT") return [];
    throw error;
  });
  return Promise.all(entries.filter((entry) => entry.isDirectory()).map(async (entry) => ({
    id: entry.name, receipt: await maybeJson(resolve(p.intervals, entry.name, "receipt.json")),
  })));
}
export async function buildIntervalContext(p, policy, state = {}) {
  const completed = (await receipts(p)).filter(({ receipt }) => receipt?.policyId === policy.id
    && receipt?.status === "completed" && receipt?.result?.controllerOutcome === "completed"
    && Number.isInteger(receipt.completedOrdinal)).sort((a, b) => a.receipt.completedOrdinal - b.receipt.completedOrdinal);
  const previousCycles = completed.slice(-2).map(({ id, receipt }) => ({
    id, completedOrdinal: receipt.completedOrdinal, researchOutcome: receipt.result.researchOutcome,
    evaluationPath: receipt.result.evaluationPath, reportPath: receipt.result.reportPath,
    images: receipt.evaluation.images, nextPlan: receipt.evaluation.nextPlan,
  }));
  const completedOrdinal = completed.length + 1, last = completed.at(-1)?.receipt;
  const all = (await receipts(p)).filter(({ receipt }) => receipt).sort((a, b) => a.id.localeCompare(b.id));
  const noncompleted = all.filter(({ receipt }) => receipt.status !== "completed").at(-1);
  return {
    policyId: policy.id, taskPath: policy.task, completedOrdinal, reviewDue: completedOrdinal % 3 === 0,
    requiredDirectionId: last?.evaluation?.nextPlan?.directionId || null, previousCycles,
    initialBaseline: policy.baseline, initialCandidate: policy.initialCandidate, floor: policy.floor,
    firstAction: policy.firstAction, continuity: {
      stateReason: state.reason || null, stateNextAction: state.nextAction || null,
      latestNoncompleted: noncompleted ? {
        id: noncompleted.id, status: noncompleted.receipt.status,
        reportPath: noncompleted.receipt.result?.reportPath || null,
        evaluationPath: noncompleted.receipt.result?.evaluationPath || null,
        nextAction: noncompleted.receipt.result?.nextAction || noncompleted.receipt.reconciliation?.nextAction || null,
      } : null,
    },
  };
}
function validateNextPlan(plan, name) {
  if (!object(plan)) fail(`${name} must be an object`);
  nonEmpty(plan.directionId, `${name}.directionId`); nonEmpty(plan.action, `${name}.action`);
  if (!Array.isArray(plan.changes) || !plan.changes.length || plan.changes.some((value) => typeof value !== "string" || !value.trim())) {
    fail(`${name}.changes must contain at least one change`);
  }
}
function validateMetric(metric) {
  if (!object(metric) || typeof metric.name !== "string" || !metric.name.trim()
    || typeof metric.unit !== "string" || !metric.unit.trim() || !["min", "max"].includes(metric.direction)
    || !(metric.value === null || (typeof metric.value === "number" && Number.isFinite(metric.value)))) {
    fail("metric requires name, unit, direction, and a finite number or null");
  }
}
async function validateEvaluation(repo, result, id, startedMs) {
  const prefix = prefixFor(id);
  for (const key of ["planPath", "evaluationPath", "reviewPath", "reportPath"]) {
    if (typeof result[key] !== "string" || !result[key].startsWith(prefix)) fail(`${key} must be inside the current interval`);
    await regularFile(repo, result[key], key);
  }
  const evaluation = await readJson(await regularFile(repo, result.evaluationPath, "evaluationPath"));
  for (const key of ["basisId", "trainingSetId", "hypothesis", "directionId", "baselineReference", "candidateReference", "uncertainty"]) nonEmpty(evaluation[key], `evaluation.${key}`);
  if (!adoptions.has(evaluation.adoption) || typeof evaluation.measured !== "boolean") fail("evaluation adoption/measured is invalid");
  if (!Array.isArray(evaluation.metrics)) fail("evaluation.metrics must be an array");
  evaluation.metrics.forEach(validateMetric);
  if (!Array.isArray(evaluation.observations) || !evaluation.observations.length
    || evaluation.observations.some((value) => typeof value !== "string" || !value.trim())) fail("evaluation needs observations");
  validateNextPlan(evaluation.nextPlan, "evaluation.nextPlan");
  const baseline = await regularFile(repo, evaluation.baselineReference, "baselineReference");
  const candidate = await regularFile(repo, evaluation.candidateReference, "candidateReference");
  if (!Array.isArray(evaluation.images)) fail("evaluation.images must be an array");
  const images = [];
  for (const imagePath of evaluation.images) {
    if (typeof imagePath !== "string" || !imagePath.toLowerCase().endsWith(".png")) fail("evaluation images must be PNG paths");
    const file = await regularFile(repo, imagePath, "evaluation image");
    await validPng(file, "evaluation image");
    images.push({ path: imagePath, file });
  }
  if (evaluation.measured) {
    if (!evaluation.candidateReference.startsWith(prefix) || (await lstat(candidate)).mtimeMs + 1_000 < startedMs) fail("measured result needs a fresh current-interval candidate");
    let freshPng = false;
    for (const image of images) if (image.path.startsWith(prefix) && (await lstat(image.file)).mtimeMs + 1_000 >= startedMs) freshPng = true;
    if (!freshPng) fail("measured result needs a fresh current-interval PNG");
  }
  if (result.researchOutcome === "improved" && (!evaluation.measured || evaluation.adoption !== "adopt" || !images.length)) {
    fail("improved requires adopted measured actual-image evidence");
  }
  return {
    evaluation,
    artifactHashes: {
      baseline: { path: evaluation.baselineReference, sha256: await digest(baseline) },
      candidate: { path: evaluation.candidateReference, sha256: await digest(candidate) },
      images: await Promise.all(images.map(async (image) => ({ path: image.path, sha256: await digest(image.file) }))),
    },
  };
}
async function hashEvidence(repo, result, id, startedMs) {
  if (!Array.isArray(result.freshEvidence)) fail("freshEvidence must be an array");
  const prefix = prefixFor(id), submitted = new Map();
  for (const item of result.freshEvidence) {
    if (!object(item)) fail("freshEvidence items must be objects");
    if (Object.keys(item).some((key) => !["path", "summary"].includes(key))) fail("freshEvidence item has an unknown property");
    nonEmpty(item.path, "freshEvidence.path"); nonEmpty(item.summary, "freshEvidence.summary");
    if (!item.path.startsWith(prefix)) fail("freshEvidence must be inside the current interval");
    if (submitted.has(item.path)) fail(`duplicate freshEvidence: ${item.path}`);
    submitted.set(item.path, item);
  }
  for (const required of [result.planPath, result.evaluationPath, result.reviewPath, result.reportPath]) {
    if (!submitted.has(required)) fail("freshEvidence must include plan, evaluation, review, and report");
  }
  const hashed = [];
  for (const item of submitted.values()) {
    const file = await regularFile(repo, item.path, "freshEvidence.path");
    if ((await lstat(file)).mtimeMs + 1_000 < startedMs) fail(`evidence predates interval: ${item.path}`);
    hashed.push({ path: item.path, summary: item.summary.trim(), sha256: await digest(file) });
  }
  return hashed;
}
async function validateReview(repo, result, evaluation, id, context, evidence, enforceResearch, startedMs) {
  const review = await readJson(await regularFile(repo, result.reviewPath, "reviewPath"));
  if (!object(review) || review.completedOrdinal !== context.completedOrdinal || review.reviewDue !== context.reviewDue
    || !stagnationValues.has(review.stagnation) || !Array.isArray(review.observations) || !review.observations.length
    || review.observations.some((value) => typeof value !== "string" || !value.trim())) fail("review cadence contract is invalid");
  validateNextPlan(review.nextPlan, "review.nextPlan");
  if (!isDeepStrictEqual(review.nextPlan, evaluation.nextPlan)) fail("review.nextPlan must exactly match evaluation.nextPlan");
  const outcomes = [...context.previousCycles.map((cycle) => cycle.researchOutcome), result.researchOutcome];
  const noGain = outcomes.length === 3 && outcomes.every((value) => value !== "improved");
  const researchRequired = context.reviewDue && (noGain || review.stagnation !== "improving");
  if (context.reviewDue) {
    const expected = [...context.previousCycles.map((cycle) => cycle.id), id];
    if (context.previousCycles.length !== 2 || JSON.stringify(review.comparedCycles) !== JSON.stringify(expected)) fail("due review must name exact current and prior-two completed IDs");
  }
  if (!researchRequired || !enforceResearch) return { review, research: null, researchRequired };
  if (typeof review.researchPath !== "string" || !review.researchPath.startsWith(prefixFor(id))
    || !evidence.some((item) => item.path === review.researchPath)) fail("required research must be current and in freshEvidence");
  const research = await readJson(await regularFile(repo, review.researchPath, "researchPath"));
  if (!Array.isArray(research.searchQueries) || !research.searchQueries.length
    || research.searchQueries.some((value) => typeof value !== "string" || !value.trim())
    || !Array.isArray(research.sources) || !research.sources.length) fail("forced research needs actual queries and opened sources");
  for (const source of research.sources) {
    const openedAt = Date.parse(source.openedAt || "");
    if (!object(source) || !/^https?:\/\//.test(source.url || "") || Number.isNaN(openedAt)
      || openedAt + 1_000 < startedMs || openedAt > Date.now() + 60_000) fail("research source URL/openedAt is invalid or not fresh");
    for (const key of ["technique", "decision", "reason"]) nonEmpty(source[key], `source.${key}`);
  }
  if (evaluation.nextPlan.directionId === evaluation.directionId) fail("forced research requires a changed next directionId");
  return { review, research, researchRequired };
}
export async function validateResult(repo, raw, id, startedMs, context) {
  if (!object(raw) || raw.schemaVersion !== 1 || !controllerOutcomes.has(raw.controllerOutcome) || !researchOutcomes.has(raw.researchOutcome)) fail("child result contract is invalid");
  if (Object.keys(raw).some((key) => !childFields.has(key)) || [...childFields].some((key) => !(key in raw))) fail("child result properties do not match the strict schema");
  nonEmpty(raw.summary, "summary"); nonEmpty(raw.nextAction, "nextAction");
  if (raw.controllerOutcome === "waiting") nonEmpty(raw.hardBlocker, "hardBlocker");
  else if (raw.hardBlocker !== null) fail("hardBlocker must be null unless waiting");
  const { evaluation, artifactHashes } = await validateEvaluation(repo, raw, id, startedMs);
  if (context.requiredDirectionId && evaluation.directionId !== context.requiredDirectionId) fail("evaluation direction does not follow prior nextPlan");
  const freshEvidence = await hashEvidence(repo, raw, id, startedMs);
  const extra = await validateReview(repo, raw, evaluation, id, context, freshEvidence, raw.controllerOutcome === "completed", startedMs);
  return { ...raw, summary: raw.summary.trim(), nextAction: raw.nextAction.trim(), freshEvidence, evaluation, artifactHashes, ...extra };
}

async function save(p, repo, state, deps) {
  await atomicJson(p.state, state, deps);
  try {
    await rebuildProgress({ repoRoot: repo, opsRoot: p.ops, deps });
    if (state.indexWarning) {
      const clean = { ...state }; delete clean.indexWarning; delete clean.indexWarningAt;
      await atomicJson(p.state, clean, deps); return clean;
    }
    return state;
  } catch (error) {
    const warned = { ...state, indexWarning: `Offline index rebuild failed: ${error.message}`, indexWarningAt: iso(deps) };
    await atomicJson(p.state, warned, deps);
    console.error(`nn-render: ${warned.indexWarning}`);
    return warned;
  }
}
async function interrupted(p, state, deps) {
  if (!state?.currentIntervalId) return null;
  const receiptFile = resolve(p.intervals, state.currentIntervalId, "receipt.json"), receipt = await maybeJson(receiptFile);
  if (!receipt) return { receiptFile, receipt: null, live: false, missing: true };
  if (!["launched", "incomplete"].includes(receipt.status)) return null;
  const live = receipt.child && isLive({ pid: receipt.child.pid, startFingerprint: receipt.child.startFingerprint }, deps);
  return { receiptFile, receipt, live, missing: false };
}
async function sessionStop(p, sessionId) {
  const request = await maybeJson(p.stop);
  return request?.targetSessionId === sessionId ? request : null;
}
async function consumeStop(p, request) {
  if ((await maybeJson(p.stop))?.requestId === request.requestId) await rm(p.stop, { force: true });
}
const closeStream = async (stream) => new Promise((done) => stream.end(done));

async function execute({ p, state, owner, repo, policy, deps, spawnInterval }) {
  const sequence = state.intervalSequence + 1, id = `interval-${String(sequence).padStart(6, "0")}`;
  const intervalDir = resolve(p.intervals, id), outputDir = resolve(repo, CYCLES, id);
  if (await lstat(intervalDir).catch(() => null)) fail(`operations sequence collision: ${id}`);
  const context = await buildIntervalContext(p, policy, state);
  await mkdir(intervalDir);
  const startedAt = iso(deps), receiptFile = resolve(intervalDir, "receipt.json");
  let receipt = { schemaVersion: 1, intervalId: id, policyId: policy.id, completedOrdinal: context.completedOrdinal, status: "prelaunch-check", sessionId: owner.sessionId, startedAt, child: null, context };
  await atomicJson(receiptFile, receipt, deps);
  let prelaunchError = null;
  if (await lstat(outputDir).catch(() => null)) prelaunchError = `research output sequence collision: ${id}`;
  else {
    try { await verifyFrozen(repo, policy); } catch (error) { prelaunchError = error.message; }
  }
  if (prelaunchError) {
    receipt = { ...receipt, status: "waiting", finishedAt: iso(deps), prelaunchError };
    await atomicJson(receiptFile, receipt, deps);
    return {
      state: { ...state, intervalSequence: sequence, currentIntervalId: null }, terminal: "waiting",
      reason: prelaunchError, nextAction: "Reconcile immutable input or interval identity before resume; no child was launched.",
    };
  }
  await mkdir(outputDir, { recursive: true });
  receipt = { ...receipt, status: "launched" };
  await atomicJson(receiptFile, receipt, deps);
  state = await save(p, repo, { ...state, status: "active", intervalSequence: sequence, currentIntervalId: id, lastOperation: "child-launching", reason: null, updatedAt: startedAt }, deps);
  const stdout = createWriteStream(resolve(intervalDir, "events.jsonl"), { flags: "a" });
  const stderr = createWriteStream(resolve(intervalDir, "stderr.log"), { flags: "a" });
  const resultFile = resolve(intervalDir, "result.json");
  let execution;
  try {
    execution = await withHeartbeat(
      () => spawnInterval({
        repoRoot: repo, schemaFile: p.schema, resultFile, prompt: promptFor(id, context), stdout, stderr,
        onSpawn: async (pid, startFingerprint) => {
          if (!startFingerprint) fail("cannot fingerprint launched child");
          receipt = { ...receipt, child: { pid, startFingerprint } };
          await atomicJson(receiptFile, receipt, deps);
        },
      }, deps),
      () => rebuildProgress({ repoRoot: repo, opsRoot: p.ops, deps }),
      {
        intervalMs: 30_000,
        onTickError: (error) => console.error(`nn-render: live progress refresh failed: ${error.message}`),
      },
    );
  } catch (error) {
    execution = { code: -1, signal: null, started: receipt.child !== null, error: error.message };
  } finally { await Promise.all([closeStream(stdout), closeStream(stderr)]); }
  if (execution.code !== 0) {
    receipt = { ...receipt, status: execution.started ? "incomplete" : "failed-before-start", finishedAt: iso(deps), execution };
    await atomicJson(receiptFile, receipt, deps);
    return execution.started
      ? { state, terminal: "waiting", reason: `Child ${id} exited after launch; explicit reconciliation is required.`, nextAction: `Inspect logs, then resume with --acknowledge-incomplete ${id} --reason ... --next ...` }
      : { state: { ...state, currentIntervalId: null }, terminal: "failed", reason: `Child failed before start: ${execution.error || execution.code}`, nextAction: "Correct the local launch problem, then resume." };
  }
  try {
    const result = await validateResult(repo, await readJson(resultFile), id, Date.parse(startedAt), context);
    receipt = { ...receipt, status: result.controllerOutcome, finishedAt: iso(deps), execution, result, evaluation: result.evaluation };
    await atomicJson(receiptFile, receipt, deps); // terminal receipt precedes state handoff
    return { state: { ...state, currentIntervalId: null }, result, terminal: result.controllerOutcome, reason: result.hardBlocker || result.summary, nextAction: result.nextAction };
  } catch (error) {
    receipt = { ...receipt, status: "incomplete", finishedAt: iso(deps), execution, validationError: error.message };
    await atomicJson(receiptFile, receipt, deps);
    return { state, terminal: "waiting", reason: `Child ${id} returned invalid evidence: ${error.message}`, nextAction: `Inspect preserved output, then explicitly acknowledge ${id}; it will not auto-retry.` };
  }
}

export async function run(options = {}, injected = {}) {
  const deps = { ...defaults, ...injected }, repo = resolve(options.repoRoot || REPO), ops = resolve(options.opsRoot || OPS);
  const runStartedMs = deps.now().getTime();
  if ((repo !== REPO || ops !== OPS) && !injected.allowTestRoots) fail("alternate roots are test-injection only");
  const mode = options.mode || "run";
  if (!["run", "resume"].includes(mode)) fail("mode must be run or resume");
  if (options.maxIntervals !== undefined && (!Number.isInteger(options.maxIntervals) || options.maxIntervals < 1)) fail("maxIntervals must be positive");
  const p = paths(ops), policy = await readPolicy(repo);
  await mkdir(p.intervals, { recursive: true }); await atomicJson(p.schema, CHILD_SCHEMA, deps);
  const owner = await acquire(p, deps);
  let state, launched = 0;
  try {
    state = await maybeJson(p.state);
    if (!state) {
      if (mode === "resume") fail("nothing to resume");
      state = { schemaVersion: 1, status: "stopped", intervalSequence: 0, currentIntervalId: null, lastOperation: "initialized", reason: null, nextAction: policy.firstAction, updatedAt: iso(deps) };
    } else if (mode === "run") fail(`state already exists with status ${state.status}; use resume`);

    if (state.currentIntervalId) {
      const terminal = await maybeJson(resolve(p.intervals, state.currentIntervalId, "receipt.json"));
      if (terminal?.result && controllerOutcomes.has(terminal.status)) {
        state = await save(p, repo, { ...state, status: terminal.status === "completed" ? "active" : terminal.status, currentIntervalId: null, lastOperation: "recovered-terminal-receipt", reason: terminal.result.hardBlocker || terminal.result.summary, nextAction: terminal.result.nextAction, updatedAt: iso(deps) }, deps);
        if (terminal.status !== "completed" || state.indexWarning) return state;
      }
    }
    const pending = await interrupted(p, state, deps);
    if (pending?.live) {
      state = await save(p, repo, { ...state, status: "waiting", lastOperation: "live-child-preserved", reason: `Child for ${state.currentIntervalId} is still live; no overlap was launched.`, nextAction: "Wait for or inspect the child.", updatedAt: iso(deps) }, deps);
      fail(state.reason);
    }
    if (pending) {
      if (options.acknowledgeIncomplete !== state.currentIntervalId) {
        state = await save(p, repo, { ...state, status: "waiting", lastOperation: pending.missing ? "missing-receipt" : "incomplete-child", reason: `Incomplete interval ${state.currentIntervalId} requires explicit acknowledgement.`, nextAction: `Resume with --acknowledge-incomplete ${state.currentIntervalId} --reason ... --next ... after inspection.`, updatedAt: iso(deps) }, deps);
        fail(state.reason);
      }
      nonEmpty(options.reason, "reason"); nonEmpty(options.next, "next");
      if (pending.receipt) await atomicJson(pending.receiptFile, { ...pending.receipt, status: "reconciled-incomplete", reconciledAt: iso(deps), reconciliation: { reason: options.reason.trim(), nextAction: options.next.trim() } }, deps);
      state = { ...state, status: "stopped", currentIntervalId: null, lastOperation: "reconciled-incomplete", reason: options.reason.trim(), nextAction: options.next.trim(), updatedAt: iso(deps) };
    }
    const staleStop = await maybeJson(p.stop);
    if (staleStop && staleStop.targetSessionId !== owner.sessionId) {
      if (staleStop.targetSessionId === null && Date.parse(staleStop.requestedAt) >= runStartedMs) {
        await atomicJson(p.stop, { ...staleStop, targetSessionId: owner.sessionId }, deps);
      } else await consumeStop(p, staleStop);
    }
    state = await save(p, repo, { ...state, status: "active", sessionId: owner.sessionId, lastOperation: "controller-started", reason: null, updatedAt: iso(deps) }, deps);
    if (state.indexWarning) return await save(p, repo, { ...state, status: "waiting", lastOperation: "index-rebuild-required", reason: state.indexWarning, nextAction: "Run the index command, then resume; no experiment was launched.", updatedAt: iso(deps) }, deps);
    for (;;) {
      const before = await sessionStop(p, owner.sessionId);
      if (before) {
        state = await save(p, repo, { ...state, status: "stopped", currentIntervalId: null, lastOperation: "graceful-stop-before-launch", reason: before.reason, nextAction: "Resume when ready; no child was interrupted.", updatedAt: iso(deps) }, deps);
        await consumeStop(p, before); return state;
      }
      if (options.maxIntervals !== undefined && launched >= options.maxIntervals) return await save(p, repo, { ...state, status: "stopped", currentIntervalId: null, lastOperation: "max-intervals", reason: `Reached --max-intervals ${options.maxIntervals}.`, nextAction: "Review receipts, then resume when appropriate.", updatedAt: iso(deps) }, deps);
      let outcome;
      try { outcome = await execute({ p, state, owner, repo, policy, deps, spawnInterval: injected.spawnInterval || spawnCodex }); }
      catch (error) {
        const waiting = /frozen asset hash drifted|sequence collision/.test(error.message);
        return await save(p, repo, { ...state, status: waiting ? "waiting" : "failed", currentIntervalId: null, lastOperation: waiting ? "prelaunch-safety-stop" : "controller-error", reason: error.message, nextAction: waiting ? "Reconcile immutable input or interval identity before resume." : "Inspect the controller error before resume.", updatedAt: iso(deps) }, deps);
      }
      state = outcome.state; launched += 1;
      state = await save(p, repo, { ...state, status: outcome.terminal === "completed" ? "active" : outcome.terminal, lastOperation: outcome.result ? `interval-${outcome.result.researchOutcome}` : "postlaunch-stop", reason: outcome.reason, nextAction: outcome.nextAction, updatedAt: iso(deps) }, deps);
      if (state.indexWarning) return await save(p, repo, { ...state, status: "waiting", lastOperation: "index-rebuild-required", reason: state.indexWarning, nextAction: "Rebuild the offline index, then resume; the completed receipt remains authoritative.", updatedAt: iso(deps) }, deps);
      if (outcome.terminal !== "completed") return state;
      const after = await sessionStop(p, owner.sessionId);
      if (after) {
        state = await save(p, repo, { ...state, status: "stopped", lastOperation: "graceful-stop-after-child", reason: after.reason, nextAction: "Resume when ready; the completed child is preserved.", updatedAt: iso(deps) }, deps);
        await consumeStop(p, after); return state;
      }
    }
  } finally {
    try { await rebuildProgress({ repoRoot: repo, opsRoot: ops, deps }); } catch (error) { console.error(`nn-render: final index rebuild failed: ${error.message}`); }
    await release(p, owner.sessionId);
  }
}

export async function stop(options = {}, injected = {}) {
  const deps = { ...defaults, ...injected }, ops = resolve(options.opsRoot || OPS), repo = resolve(options.repoRoot || REPO);
  if ((ops !== OPS || repo !== REPO) && !injected.allowTestRoots) fail("alternate roots are test-injection only");
  const p = paths(ops); await mkdir(p.ops, { recursive: true });
  const owner = await maybeJson(p.owner).catch(() => null), live = isLive(owner, deps);
  const request = { schemaVersion: 1, requestId: deps.uuid(), requestedAt: iso(deps), reason: nonEmpty(options.reason || "Graceful stop requested.", "reason"), targetSessionId: live ? owner.sessionId : null };
  await atomicJson(p.stop, request, deps);
  const state = await maybeJson(p.state), pending = await interrupted(p, state, deps);
  if (!live && state) await atomicJson(p.state, {
    ...state, status: pending ? "waiting" : "stopped", lastOperation: "stop-without-live-controller",
    reason: pending ? `${request.reason} Pending child identity was preserved.` : request.reason,
    nextAction: pending ? "Inspect the pending child before resume." : "Resume when ready.", updatedAt: iso(deps),
  }, deps);
  let indexWarning = null;
  try { await rebuildProgress({ repoRoot: repo, opsRoot: ops, deps }); } catch (error) { indexWarning = `Offline index rebuild failed: ${error.message}`; }
  return { status: live ? "requested" : pending ? "waiting" : "stopped", note: live ? "Active child is not signaled; stop occurs between intervals." : "No live controller; resume consumes this stale request.", request, indexWarning };
}
export async function status(options = {}, injected = {}) {
  const deps = { ...defaults, ...injected }, ops = resolve(options.opsRoot || OPS);
  if (ops !== OPS && !injected.allowTestRoots) fail("alternate operations roots are test-injection only");
  const p = paths(ops), owner = await maybeJson(p.owner).catch(() => null);
  return { schemaVersion: 1, state: await maybeJson(p.state) || { status: "not-started" }, owner: owner ? { ...owner, live: isLive(owner, deps) } : null, stopRequest: await maybeJson(p.stop) };
}
function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (!["run", "resume", "stop", "status", "index"].includes(command)) fail("usage: runner.mjs <run|resume|stop|status|index>");
  const allowed = command === "stop" ? new Set(["--reason"]) : new Set(["--max-intervals", "--acknowledge-incomplete", "--reason", "--next"]);
  if (["status", "index"].includes(command) && rest.length) fail(`${command} accepts no flags`);
  for (let index = 0; index < rest.length; index += 2) if (!allowed.has(rest[index]) || !rest[index + 1] || rest[index + 1].startsWith("--")) fail(`unknown flag or missing value: ${rest[index]}`);
  const value = (flag) => { const index = rest.indexOf(flag); return index < 0 ? undefined : rest[index + 1]; };
  if (command === "stop") return { command, options: { reason: value("--reason") } };
  return { command, options: { mode: command, maxIntervals: value("--max-intervals") === undefined ? undefined : Number(value("--max-intervals")), acknowledgeIncomplete: value("--acknowledge-incomplete"), reason: value("--reason"), next: value("--next") } };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const { command, options } = parseArgs(process.argv.slice(2));
    const result = command === "stop" ? await stop(options) : command === "status" ? await status(options)
      : command === "index" ? await rebuildProgress({ repoRoot: REPO, opsRoot: OPS }) : await run(options);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
