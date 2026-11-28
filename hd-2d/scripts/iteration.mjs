import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { regenerateProgress } from "./build-progress.mjs";
const DEFAULT_ROOT = resolve(import.meta.dirname, "../iterations"), PAUSED = new Set(["stopped", "waiting", "failed"]), VERDICTS = new Set(["adopt", "reject", "defer"]);
const fail = (m) => {
  throw Error(`hd2d:iterate: ${m}`);
}, now = () => (new Date()).toISOString(), obj = (x) => x !== null && typeof x === "object" && !Array.isArray(x), txt = (x, n) => {
  if (typeof x !== "string" || !x.trim())
    fail(`${n} must be a non-empty string`);
  return x.trim();
}, read = (f) => readFile(f, "utf8").then(JSON.parse), hash = (x) => createHash("sha256").update(x).digest("hex");
const paths = (root) => {
  const base = resolve(root);
  return { base, cycles: resolve(base, "cycles"), state: resolve(base, "state.json"), score: resolve(base, "SCORECARD.md"), lock: resolve(base, ".iteration.lock") };
};
const progress = async (p) => { if (p.base === DEFAULT_ROOT) await regenerateProgress(); };
async function write(file, value, exclusive = false) {
  const data = JSON.stringify(value, null, 2) + "\n";
  if (exclusive)
    return writeFile(file, data, { flag: "wx" });
  const temp = `${file}.tmp`;
  await writeFile(temp, data);
  await rename(temp, file);
}
async function get(p) {
  try {
    return await read(p.state);
  } catch (e) {
    if (e?.code === "ENOENT")
      return null;
    throw e;
  }
}
async function ensure(p) {
  await mkdir(p.cycles, { recursive: true });
}
async function lock(p, fn) {
  await ensure(p);
  try {
    await mkdir(p.lock);
  } catch (e) {
    if (e?.code === "EEXIST")
      fail(`mutation lock exists at ${relative(process.cwd(), p.lock) || ".iteration.lock"}; inspect it before retrying`);
    throw e;
  }
  try {
    return await fn();
  } finally {
    await rm(p.lock, { recursive: true, force: true });
  }
}
function cycle(x) {
  txt(x, "cycleId");
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(x))
    fail("cycleId must use lowercase letters, digits, and hyphens");
  return x;
}
function plan(x) {
  if (!obj(x) || x.schemaVersion !== 1)
    fail("plan.schemaVersion must be 1");
  return { schemaVersion: 1, cycleId: cycle(x.cycleId), ...Object.fromEntries(["owner", "question", "baseline", "evaluationBasis", "decisionRule", "nextAction"].map((k) => [k, txt(x[k], k)])) };
}
const event = (p, id, n, type) => resolve(p.cycles, id, "events", `${String(n).padStart(3, "0")}-${type}.json`);
async function need(p) {
  const s = await get(p);
  if (!s)
    fail("no cycle has been started");
  return s;
}
const md = (x) => String(x).replaceAll("|", "\\|").replaceAll("\n", " ");
async function score(p) {
  const state = await get(p), rows = [];
  for (const e of (await readdir(p.cycles, { withFileTypes: true })).filter((x) => x.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const pl = await read(resolve(p.cycles, e.name, "plan.json")).catch(() => null);
    if (pl)
      rows.push({ id: e.name, plan: pl, decision: await read(resolve(p.cycles, e.name, "decision.json")).catch(() => null) });
  }
  const lastEvent = state?.events?.at(-1);
  const out = ["# HD2D Iteration Scorecard", "", "Human decision record. A total score is never an adoption decision.", "",
    `Current operation: ${md(state?.cycleId ?? "none")} / ${md(state?.status ?? "idle")} at ${md(lastEvent?.at ?? "unknown")} (UTC).`,
    `Owner / next action: ${md(state?.owner ?? "unassigned")} / ${md(state?.nextAction ?? "choose a bounded plan")}.`,
    ...(lastEvent?.reason ? [`Reason: ${md(lastEvent.reason)}`] : []), "",
    "| Cycle | Basis | Operational state | Verdict | Latest in basis | Best comparable |", "| --- | --- | --- | --- | --- | --- |"];
  for (const r of rows) {
    const same = rows.filter((x) => x.plan.evaluationBasis === r.plan.evaluationBasis && x.decision?.measurement).sort((a, b) => a.decision.completedAt.localeCompare(b.decision.completedAt)), st = state?.cycleId === r.id ? state.status : r.decision ? "finished" : "recorded";
    out.push(`| ${r.id} | ${md(r.plan.evaluationBasis)} | ${st} | ${r.decision?.verdict ?? "unknown"} | ${same.at(-1)?.id === r.id ? "yes" : "no"} | ${md(r.decision?.bestComparable ?? "not ranked")} |`);
  }
  for (const r of rows) {
    const d = r.decision;
    if (!d)
      continue;
    out.push("", `## ${r.id}`, "",
      `- Updated at (UTC): ${md(d.completedAt)}`,
      `- Baseline → candidate: \`${md(d.baselineId ?? "not recorded")}\` → \`${md(d.candidateId ?? "not recorded")}\``,
      `- Decision rationale: ${md(d.measurement?.rationale ?? "No admissible measurement recorded; verdict remains unknown.")}`,
      `- Owner / next action: ${md(d.owner ?? r.plan.owner)} / ${md(d.nextAction ?? r.plan.nextAction)}`,
      `- Uncertainty: ${md(d.uncertainty ?? "not recorded")}`,
      `- Metrics: \`${md(JSON.stringify(d.measurement?.metrics ?? { verdict: "unknown" }))}\``,
      `- Evidence: ${d.evidence.map((x) => `[${md(x.path)}](${x.scorecardPath ?? x.path})`).join(", ")}`);
  }
  out.push("", "Only the same evaluation basis is comparable. A new basis starts a separate group; best is not inferred from metrics or adoption.", "");
  await writeFile(p.score, out.join("\n"));
}
export async function start({ root = DEFAULT_ROOT, planFile }) {
  const p = paths(root);
  return lock(p, async () => {
    const old = await get(p), ids = (await readdir(p.cycles, { withFileTypes: true })).filter((x) => x.isDirectory());
    if (!old && ids.length)
      fail("orphan cycle records exist without state.json; inspect and reconcile before starting");
    if (old && old.status !== "finished")
      fail(`cycle ${old.cycleId} is ${old.status}; finish or halt it first`);
    if (old && (!await lstat(resolve(p.cycles, old.cycleId, "plan.json")).catch(() => null) || !await lstat(resolve(p.cycles, old.cycleId, "decision.json")).catch(() => null)))
      fail("finished state has incomplete immutable records; inspect and reconcile before starting");
    const pl = plan(await read(resolve(planFile))), dir = resolve(p.cycles, pl.cycleId);
    if (await lstat(dir).catch(() => null))
      fail(`cycle ${pl.cycleId} already exists; cycle identity cannot be overwritten`);
    await mkdir(resolve(dir, "events"), { recursive: true });
    await write(resolve(dir, "plan.json"), pl, true);
    const at = now(), result = { ...pl, status: "active", startedAt: at, events: [{ type: "started", at, owner: pl.owner, operation: pl.nextAction }] };
    await write(p.state, result);
    await score(p);
    await progress(p);
    return result;
  });
}
export async function status({ root = DEFAULT_ROOT } = {}) {
  return need(paths(root));
}
export async function halt({ root = DEFAULT_ROOT, state, reason, next }) {
  if (!PAUSED.has(state))
    fail("halt --state must be stopped, waiting, or failed");
  const p = paths(root);
  return lock(p, async () => {
    const s = await need(p);
    if (s.status !== "active")
      fail(`cannot halt a ${s.status} cycle`);
    const e = { schemaVersion: 1, type: "halted", at: now(), state, reason: txt(reason, "reason"), nextAction: txt(next, "next") };
    await write(event(p, s.cycleId, s.events.length + 1, "halt"), e, true);
    const r = { ...s, status: state, nextAction: e.nextAction, events: [...s.events, { type: "halted", at: e.at, state, reason: e.reason, operation: e.nextAction }] };
    await write(p.state, r);
    await score(p);
    await progress(p);
    return r;
  });
}
export async function resume({ root = DEFAULT_ROOT, owner }) {
  const p = paths(root);
  return lock(p, async () => {
    const s = await need(p);
    if (!PAUSED.has(s.status))
      fail(`resume requires stopped, waiting, or failed; found ${s.status}`);
    const e = { schemaVersion: 1, type: "resumed", at: now(), previousState: s.status, owner: txt(owner, "owner"), operation: s.nextAction, toolsLaunched: false };
    await write(event(p, s.cycleId, s.events.length + 1, "resume"), e, true);
    const r = { ...s, status: "active", owner: e.owner, events: [...s.events, { type: "resumed", at: e.at, owner: e.owner, operation: e.operation, toolsLaunched: false }] };
    await write(p.state, r);
    await score(p);
    await progress(p);
    return { ...r, handoff: `Owner ${e.owner} must explicitly perform: ${e.operation}. No tools were launched.` };
  });
}
async function evidence(items, base, p) {
  if (!Array.isArray(items) || !items.length)
    fail("finish requires evidence");
  const out = [];
  for (const x of items) {
    if (!obj(x) || typeof x.path !== "string" || !/^[a-f0-9]{64}$/i.test(x.sha256 ?? ""))
      fail("evidence requires repository-relative path and SHA-256");
    if (x.path.startsWith("/") || x.path.includes("\\") || x.path.split("/").includes(".."))
      fail("evidence.path must be repository-relative");
    const f = resolve(base, x.path);
    if (relative(base, f).startsWith(`..${sep}`))
      fail("evidence.path escapes repository");
    const st = await lstat(f).catch(() => null);
    if (!st?.isFile() || st.isSymbolicLink())
      fail(`evidence path is not a regular file: ${x.path}`);
    const actual = hash(await readFile(f));
    if (actual !== x.sha256.toLowerCase())
      fail(`evidence hash mismatch: ${x.path}`);
    out.push({ path: x.path, sha256: actual, scorecardPath: relative(p.base, f).split(sep).join("/") });
  }
  return out;
}
function record(x) {
  if (!obj(x) || x.schemaVersion !== 1 || !obj(x.operation) || x.operation.status !== "completed")
    fail("record requires schemaVersion 1 and operation.status completed");
  const hand = Object.fromEntries(["nextAction", "owner", "uncertainty", "baselineId", "candidateId", "bestComparable"].filter((k) => x[k] !== void 0).map((k) => [k, txt(x[k], k)])), operation = { status: "completed", summary: txt(x.operation.summary, "operation.summary") };
  if (x.measurement === void 0)
    return { operation, ...hand, measurement: null, verdict: "unknown" };
  if (!obj(x.measurement) || !obj(x.measurement.metrics) || !Object.keys(x.measurement.metrics).length || !VERDICTS.has(x.measurement.judgment))
    fail("measurement requires metrics and judgment adopt, reject, or defer");
  return { operation, ...hand, measurement: { metrics: x.measurement.metrics, judgment: x.measurement.judgment, ...x.measurement.rationale ? { rationale: txt(x.measurement.rationale, "measurement.rationale") } : {} }, verdict: x.measurement.judgment };
}
export async function finish({ root = DEFAULT_ROOT, recordFile, evidenceBase = process.cwd() }) {
  const p = paths(root);
  return lock(p, async () => {
    const s = await need(p);
    if (s.status !== "active")
      fail(`finish requires an active cycle; found ${s.status}`);
    const file = resolve(p.cycles, s.cycleId, "decision.json");
    if (await lstat(file).catch(() => null))
      fail("decision already exists; records are append-only");
    const raw = await read(resolve(recordFile));
    if (raw.cycleId !== s.cycleId)
      fail("record.cycleId must match the active cycle");
    const parsed = record(raw), ev = await evidence(raw.evidence, resolve(evidenceBase), p), d = { schemaVersion: 1, cycleId: s.cycleId, completedAt: now(), ...parsed, evidence: ev };
    await write(file, d, true);
    const r = { ...s, status: "finished", owner: parsed.owner ?? s.owner, nextAction: parsed.nextAction ?? s.nextAction, finishedAt: d.completedAt, verdict: d.verdict, events: [...s.events, { type: "finished", at: d.completedAt, operation: parsed.operation.summary, verdict: d.verdict }] };
    await write(p.state, r);
    await score(p);
    await progress(p);
    return r;
  });
}
function args(a) {
  const [c, ...v] = a, get2 = (f) => {
    const i = v.indexOf(f);
    if (i < 0 || !v[i + 1])
      fail(`missing ${f}`);
    return v[i + 1];
  };
  if (c === "start")
    return [c, { planFile: get2("--plan") }];
  if (c === "status")
    return [c, {}];
  if (c === "resume")
    return [c, { owner: get2("--owner") }];
  if (c === "finish")
    return [c, { recordFile: get2("--record") }];
  if (c === "halt")
    return [c, { state: get2("--state"), reason: get2("--reason"), next: get2("--next") }];
  fail("usage: hd2d:iterate <start|status|resume|finish|halt>");
}
if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const [c, o] = args(process.argv.slice(2));
    console.log(JSON.stringify(await { start, status, resume, finish, halt }[c](o), null, 2));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
