#!/usr/bin/env node
/** Non-generative controller for bounded art RSI runs. */
import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIndex } from './build-index.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const artRoot = path.join(repoRoot, 'hd-2d/art-rsi');
const cases = ['villager', 'hero', 'red-dragon'];
const criteria = ['appeal', 'octopathReferenceCloseness', 'characterMonsterPersonality', 'smallScaleAppeal'];
const shaPattern = /^[a-f0-9]{64}$/;
const hash = async file => createHash('sha256').update(await readFile(file)).digest('hex');
const iso = () => new Date().toISOString();
const nonempty = value => typeof value === 'string' && value.trim().length > 0;

function inside(root, value) { const resolved = path.resolve(root, value); if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) throw new Error(`Path escapes project root: ${value}`); return resolved; }
function rel(file) { return path.relative(repoRoot, file).split(path.sep).join('/'); }
async function json(file) { return JSON.parse(await readFile(file, 'utf8')); }
async function writeJson(file, value) { const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`; await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' }); await rename(temporary, file); }
async function exists(file) { try { await stat(file); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } }
function arg(args, name, required = true) { const i = args.indexOf(name); const value = i < 0 ? undefined : args[i + 1]; if (required && !value) throw new Error(`Missing ${name}`); return value; }
function runId(value) { if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(value)) throw new Error('run_id must use lowercase letters, digits, and hyphens'); return value; }
function validateNext(next, label = 'next') { if (!nonempty(next?.owner) || !nonempty(next?.action)) throw new Error(`${label} requires non-empty owner and action`); }
function validatePlan(plan) {
  if (plan.version !== 1 || !plan.run_id || !nonempty(plan.owner) || !nonempty(plan.question) || !nonempty(plan.decision_rule)) throw new Error('Plan requires version 1, run_id, owner, question, and decision_rule');
  runId(plan.run_id);
  if (!nonempty(plan.baseline?.id) || !Array.isArray(plan.baseline.paths) || !plan.baseline.paths.length) throw new Error('Plan baseline requires id and non-empty paths');
  if (!nonempty(plan.skills?.art) || !nonempty(plan.skills?.judge)) throw new Error('Plan skills requires art and judge paths');
  if (JSON.stringify(plan.evaluation?.cases) !== JSON.stringify(cases) || JSON.stringify(plan.evaluation?.criteria) !== JSON.stringify(criteria) || !nonempty(plan.evaluation?.basis_id)) throw new Error('Plan evaluation must use fixed cases and criteria');
  if (!nonempty(plan.work?.bounded_action) || !nonempty(plan.work?.limit)) throw new Error('Plan requires bounded work and next owner/action');
  validateNext(plan.next, 'Plan next');
}

async function sourceEntries(plan) {
  const entries = [{ kind: 'plan-source', source: plan.__source }, ...(plan.protocol ? [{ kind: 'protocol', source: plan.protocol }] : []), ...plan.baseline.paths.map(source => ({ kind: 'baseline', source })), { kind: 'art-skill', source: plan.skills.art }, { kind: 'judge-skill', source: plan.skills.judge }];
  return Promise.all(entries.map(async entry => { const file = inside(repoRoot, entry.source); if (!(await exists(file))) throw new Error(`Required source does not exist: ${entry.source}`); return { ...entry, source: rel(file), sha256: await hash(file) }; }));
}
function markdown(value) { return String(value ?? '').replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/[\r\n]+/g, ' '); }
async function checkReceipts(run, receipts) {
  const errors = [];
  for (const item of receipts || []) { if (!nonempty(item?.path) || !shaPattern.test(item?.sha256 || '')) { errors.push('invalid receipt'); continue; } const file = inside(run, item.path); if (!(await exists(file)) || await hash(file) !== item.sha256) errors.push(`${item.path} changed or is missing`); }
  return errors;
}
async function summaryErrors(run) {
  const file = path.join(run, 'evidence-summary.json'); if (!(await exists(file))) return ['evidence-summary.json is missing'];
  try { const value = await json(file); return value.version === 1 && value.immutable_receipts?.length ? checkReceipts(run, value.immutable_receipts) : ['evidence-summary.json has no immutable receipts']; } catch (error) { return [`evidence-summary.json is invalid: ${error.message}`]; }
}
async function writeScorecard(runs) {
  const names = (await readdir(runs, { withFileTypes: true })).filter(x => x.isDirectory()).map(x => x.name).sort(); const rows = [];
  for (const name of names) {
    const run = path.join(runs, name); const stateFile = path.join(run, 'state.json'); if (!(await exists(stateFile))) continue;
    const state = await json(stateFile); const verified = state.operational_state === 'complete' && !(await summaryErrors(run)).length;
    const reviewFile = path.join(run, 'parent-review.json'); const review = verified && await exists(reviewFile) ? await json(reviewFile) : null;
    const measured = verified ? (review?.measurement_summary || state.measurement || 'No admissible measurement') : 'Not verified';
    const rank = verified ? `latest=${review?.latest ?? 'unspecified'}; best=${review?.best_comparable ?? 'unspecified'}; adopted=${review?.adopted ?? 'unspecified'}` : 'not published';
    const verdict = verified ? `${review?.candidate_decision || 'unknown'}; ${rank}` : 'pending verification';
    rows.push(`| ${markdown(state.updated_at)} / ${markdown(state.plan?.evaluation?.basis_id)} | ${markdown(state.operational_state)} | ${markdown(state.plan?.baseline?.id)} → ${markdown(name)} | ${markdown(measured)} | ${markdown(verdict)}; ${markdown(state.reason)} | ${markdown(state.next?.action)} / ${markdown(state.next?.owner)} | [run](../runs/${encodeURIComponent(name)}/) |`);
  }
  const body = ['# Character art RSI scorecard', '', 'Operational state is separate from evaluation. Missing evidence is unknown, not zero.', '', '| Updated at / basis | Operational state | Baseline → candidate | Metric / measured results | Verified verdict / uncertainty | Next action / owner | Evidence |', '| --- | --- | --- | --- | --- | --- | --- |', ...rows, ''].join('\n');
  await writeFile(path.join(artRoot, 'iterations', 'SCORECARD.md'), body);
}
async function checkFrozen(run) {
  const changed = [];
  try {
    const receipt = await json(path.join(run, 'source-hashes.json'));
    for (const entry of receipt.entries || []) {
      const original = inside(repoRoot, entry.source); const frozen = inside(repoRoot, entry.frozen);
      if (!(await exists(original)) || await hash(original) !== entry.sha256) changed.push(entry.source);
      if (!(await exists(frozen)) || await hash(frozen) !== entry.sha256) changed.push(`${entry.frozen} (frozen)`);
      if (entry.kind === 'plan-source' && await exists(frozen) && JSON.stringify(await json(path.join(run, 'plan.json'))) !== JSON.stringify(await json(frozen))) changed.push('plan.json (does not match frozen plan source)');
      if (entry.kind === 'protocol') { const actual = path.join(run, 'protocol.json'); if (!(await exists(actual)) || await hash(actual) !== entry.sha256) changed.push('protocol.json (does not match frozen protocol source)'); }
    }
    if (!(receipt.entries || []).some(x => x.kind === 'protocol')) { const plan = await json(path.join(run, 'plan.json')); const protocol = await json(path.join(run, 'protocol.json')); if (protocol.basis_id !== plan.evaluation.basis_id || JSON.stringify(protocol.cases) !== JSON.stringify(cases) || JSON.stringify(protocol.criteria) !== JSON.stringify(criteria)) changed.push('protocol.json (generated protocol identity mismatch)'); }
  } catch (error) { changed.push(`source receipt invalid: ${error.message}`); }
  return [...new Set(changed)];
}

function receipt(value, label) { if (!nonempty(value?.path) || !shaPattern.test(value?.sha256 || '')) throw new Error(`${label} requires path and lowercase SHA-256`); return { path: value.path, sha256: value.sha256 }; }
function validateBlind(value, plan) {
  if (plan && value.basis_id !== plan.evaluation.basis_id) throw new Error('evaluation-blind.json basis_id does not match plan');
  const mode = value.measurement_status || 'measured';
  if (mode === 'unknown') {
    if (!nonempty(value.unknown_reason)) throw new Error('Unknown measurement requires unknown_reason');
    if (value.cases != null || value.raw_review_capture != null || value.measurement_evidence != null) throw new Error('Unknown measurement must not contain cases or raw measurement receipts');
    return { mode, receipts: [] };
  }
  if (mode !== 'measured' || !Array.isArray(value.cases) || value.cases.length !== 3) throw new Error('Measured evaluation requires three cases');
  for (const [index, item] of value.cases.entries()) {
    if (item.id !== cases[index] || !item.candidates?.A || !item.candidates?.B) throw new Error('Blind cases must be villager, hero, red-dragon with A/B candidates');
    if (!['A', 'B', 'tie'].includes(item.overallPreferred)) throw new Error(`Missing valid ${item.id} overallPreferred`);
    for (const candidate of ['A', 'B']) for (const criterion of criteria) { const score = item.candidates[candidate].scores?.[criterion]; if (!Number.isInteger(score?.value) || score.value < 0 || score.value > 4 || !nonempty(score.evidence)) throw new Error(`Missing valid ${item.id}/${candidate}/${criterion}`); }
  }
  const raw = receipt(value.raw_review_capture, 'raw_review_capture'); if (raw.path !== 'review/raw-evidence.json') throw new Error('raw_review_capture must point to review/raw-evidence.json');
  return { mode, receipts: [raw, receipt(value.measurement_evidence, 'measurement_evidence')] };
}
async function verifyReceipt(run, item) { const file = inside(run, item.path); if (!(await exists(file)) || await hash(file) !== item.sha256) throw new Error(`Evidence hash mismatch: ${item.path}`); return file; }
async function verifyManifest(run, item, label) {
  const value = await json(await verifyReceipt(run, item)); if (!Array.isArray(value.files) || !value.files.length) throw new Error(`${label} requires files receipts`);
  const nested = []; const seen = new Set();
  for (const entry of value.files) { const checked = receipt(entry, `${label} file`); if (seen.has(checked.path)) throw new Error(`Duplicate ${label} path: ${checked.path}`); seen.add(checked.path); await verifyReceipt(run, checked); nested.push(checked); }
  return { nested, seen };
}
async function verifyMeasured(run, plan, blind, review, blindReceipts) {
  for (const item of blindReceipts) await verifyReceipt(run, item);
  const raw = await verifyManifest(run, blindReceipts[0], 'raw review capture');
  const measurement = blindReceipts[1]; if (measurement.path !== 'review/measurements.json') throw new Error('measurement_evidence must point to review/measurements.json');
  const measurements = await json(path.join(run, measurement.path)); if (measurements.protocolVersion !== plan.evaluation.basis_id) throw new Error('Measurement protocolVersion does not match basis_id');
  const mappingReceipt = receipt(review.decode_mapping, 'parent-review decode_mapping'); if (mappingReceipt.path !== 'review/blind-map.json') throw new Error('decode_mapping must point to review/blind-map.json');
  await verifyReceipt(run, mappingReceipt); const mapping = await json(path.join(run, mappingReceipt.path));
  for (const item of blind.cases) { const decoded = mapping[item.id]; if (!decoded || new Set([decoded.A, decoded.B]).size !== 2 || !['baseline', 'candidate'].includes(decoded.A) || !['baseline', 'candidate'].includes(decoded.B)) throw new Error(`Invalid decode mapping for ${item.id}`); }
  for (const id of cases) for (const version of ['baseline', 'candidate']) { const key = `${version}/${id}`; const expected = measurements.images?.[key]?.sha256; const image = path.join(run, `${key}.png`); if (!shaPattern.test(expected || '') || !(await exists(image)) || await hash(image) !== expected) throw new Error(`Measurement image hash does not match: ${key}`); }
  const verificationReceipt = receipt(review.verification_evidence, 'parent-review verification_evidence'); const verified = await verifyManifest(run, verificationReceipt, 'completion evidence');
  const needed = ['review/raw-evidence.json', 'review/measurements.json', 'review/blind-map.json', ...cases.flatMap(id => [`baseline/${id}.png`, `candidate/${id}.png`])];
  for (const name of needed) if (!verified.seen.has(name)) throw new Error(`Completion evidence is missing required file: ${name}`);
  return { receipts: [mappingReceipt, verificationReceipt], nested: [...raw.nested, ...verified.nested] };
}
async function validateCompletion(run) {
  const plan = await json(path.join(run, 'plan.json')); const drift = await checkFrozen(run); if (drift.length) throw new Error(`Frozen source hash mismatch: ${drift.join(', ')}`);
  const blind = await json(path.join(run, 'evaluation-blind.json')); const checked = validateBlind(blind, plan); const review = await json(path.join(run, 'parent-review.json'));
  if (!['adopt', 'reject', 'defer', 'unknown'].includes(review.candidate_decision) || !nonempty(review.reason)) throw new Error('parent-review requires candidate_decision and reason');
  validateNext(review.next, 'parent-review next'); if (checked.mode === 'unknown' && review.candidate_decision !== 'unknown') throw new Error('Unknown measurement requires unknown decision');
  const extra = checked.mode === 'measured' ? await verifyMeasured(run, plan, blind, review, checked.receipts) : { receipts: [], nested: [] };
  return { blind, review, mode: checked.mode, receipts: [...checked.receipts, ...extra.receipts], nested: extra.nested };
}

async function reserveActive(file, value) { await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' }); }
async function clearReservation(file, token) { try { if ((await json(file)).reservation_token === token) await unlink(file); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
async function start(args) {
  const planFile = inside(repoRoot, arg(args, '--plan')); const plan = await json(planFile); plan.__source = rel(planFile); validatePlan(plan);
  const iterations = path.join(artRoot, 'iterations'); const runs = path.join(artRoot, 'runs'); const run = path.join(runs, plan.run_id); const active = path.join(iterations, 'ACTIVE.json');
  await mkdir(iterations, { recursive: true }); await mkdir(runs, { recursive: true }); const token = randomUUID(); const reservedAt = iso();
  try { await reserveActive(active, { run_id: plan.run_id, owner: plan.owner, status: 'reserving', reservation_token: token, updated_at: reservedAt }); } catch (error) { if (error.code === 'EEXIST') throw new Error('An active run already exists'); throw error; }
  let reservedRun = false; let frozenPlan;
  try {
    try { await mkdir(run); reservedRun = true; } catch (error) { if (error.code === 'EEXIST') throw new Error(`Run already exists: ${plan.run_id}`); throw error; }
    const entries = await sourceEntries(plan); await mkdir(path.join(run, 'frozen')); frozenPlan = { ...plan }; delete frozenPlan.__source; await writeJson(path.join(run, 'plan.json'), frozenPlan);
    for (const [index, entry] of entries.entries()) { const target = path.join(run, 'frozen', `${String(index).padStart(2, '0')}-${entry.kind}-${path.basename(entry.source)}`); await copyFile(inside(repoRoot, entry.source), target, constants.COPYFILE_EXCL); entry.frozen = rel(target); }
    if (plan.protocol) await copyFile(inside(repoRoot, plan.protocol), path.join(run, 'protocol.json'), constants.COPYFILE_EXCL); else await writeJson(path.join(run, 'protocol.json'), { version: 1, basis_id: plan.evaluation.basis_id, cases, criteria, blind_safe: true });
    await writeJson(path.join(run, 'source-hashes.json'), { algorithm: 'sha256', entries });
    const state = { version: 1, run_id: plan.run_id, operational_state: 'active', owner: plan.owner, reason: 'Started bounded work; no evaluation has been recorded.', next: plan.next, measurement: null, plan: frozenPlan, operation_history: [{ at: reservedAt, operation: 'start', owner: plan.owner, state: 'active' }], updated_at: iso() };
    await writeJson(path.join(run, 'state.json'), state); await writeJson(path.join(run, 'handoff.json'), { run_id: plan.run_id, status: 'active', owner: plan.owner, reason: state.reason, next: plan.next, evidence: [] });
    if ((await json(active)).reservation_token !== token) throw new Error('Active reservation ownership changed');
    await writeJson(active, { run_id: plan.run_id, owner: plan.owner, status: 'active', reservation_token: token, updated_at: state.updated_at }); await writeScorecard(runs); return state;
  } catch (error) {
    if (reservedRun) { const interrupted = { version: 1, run_id: plan.run_id, operational_state: 'interrupted', owner: plan.owner, reason: `Start interrupted: ${error.message}`, next: plan.next, measurement: null, ...(frozenPlan ? { plan: frozenPlan } : {}), operation_history: [{ at: iso(), operation: 'start', owner: plan.owner, state: 'interrupted', reason: error.message }], updated_at: iso() }; try { await writeJson(path.join(run, 'state.json'), interrupted); await writeJson(path.join(run, 'handoff.json'), { run_id: plan.run_id, status: 'interrupted', owner: plan.owner, reason: interrupted.reason, next: plan.next, evidence: ['Partial run preserved.'] }); } catch {} }
    await clearReservation(active, token); throw error;
  }
}
async function locate(args) { const id = runId(arg(args, '--run')); const run = path.join(artRoot, 'runs', id); if (!(await exists(path.join(run, 'state.json')))) throw new Error(`Unknown run: ${id}`); return run; }
async function status(args) {
  const run = await locate(args); const state = await json(path.join(run, 'state.json')); const drift = await checkFrozen(run); let errors = [];
  if (state.operational_state === 'complete') errors = await summaryErrors(run); else { try { await validateCompletion(run); } catch (error) { errors = [error.message]; } }
  await writeScorecard(path.join(artRoot, 'runs')); return { ...state, source_drift: drift, completion_ready: !drift.length && !errors.length, completion_errors: errors };
}
async function recover(args) {
  const run = await locate(args); const state = await json(path.join(run, 'state.json')); if (state.operational_state === 'complete') throw new Error('Completed runs cannot be recovered');
  const owner = arg(args, '--owner'); const reason = arg(args, '--reason'); const action = arg(args, '--next'); const operational = arg(args, '--state', false) || 'waiting';
  if (!nonempty(owner) || !nonempty(reason) || !nonempty(action)) throw new Error('recover requires non-empty owner, reason, next'); if (!['active', 'waiting'].includes(operational)) throw new Error('recover --state must be active or waiting');
  const active = path.join(artRoot, 'iterations', 'ACTIVE.json'); const token = randomUUID(); let reserved = false;
  if (await exists(active)) { const current = await json(active); if (current.run_id !== state.run_id || current.owner !== owner) throw new Error(`Another active owner/run is reserved: ${current.run_id}/${current.owner}`); }
  else { await reserveActive(active, { run_id: state.run_id, owner, status: 'recovering', reservation_token: token, updated_at: iso() }); reserved = true; }
  try {
    state.operational_state = operational; state.owner = owner; state.reason = reason; state.next = { owner, action }; state.updated_at = iso(); state.operation_history = [...(state.operation_history || []), { at: state.updated_at, operation: 'recover', owner, state: operational, reason, next: action }];
    await writeJson(path.join(run, 'state.json'), state); await writeJson(path.join(run, 'handoff.json'), { run_id: state.run_id, status: operational, owner, reason, next: state.next, evidence: ['No generation or evaluation rerun by recover.'], operation_history: state.operation_history });
    const current = await json(active); await writeJson(active, { run_id: state.run_id, owner, status: operational, reservation_token: current.reservation_token || token, updated_at: state.updated_at }); await writeScorecard(path.join(artRoot, 'runs')); return state;
  } catch (error) { if (reserved) await clearReservation(active, token); throw error; }
}
async function complete(args) {
  const run = await locate(args); const state = await json(path.join(run, 'state.json')); if (state.operational_state === 'complete') throw new Error('Run is already complete'); const active = path.join(artRoot, 'iterations', 'ACTIVE.json');
  if (await exists(active)) { const current = await json(active); if (current.run_id !== state.run_id || current.owner !== state.owner) throw new Error(`Another active owner/run is reserved: ${current.run_id}/${current.owner}`); }
  const checked = await validateCompletion(run); const base = ['plan.json', 'protocol.json', 'source-hashes.json', 'evaluation-blind.json', 'parent-review.json'];
  for (const optional of ['run.json', 'report.html', 'summary.json', 'verification.json']) if (await exists(path.join(run, optional))) base.push(optional);
  const paths = [...new Set([...base, ...checked.receipts.map(x => x.path), ...checked.nested.map(x => x.path)])]; const immutable = [];
  for (const item of paths) immutable.push({ path: item, sha256: await hash(inside(run, item)) });
  const completedAt = iso(); await writeJson(path.join(run, 'evidence-summary.json'), { version: 1, completed_at: completedAt, measurement_status: checked.mode, immutable_receipts: immutable });
  state.operational_state = 'complete'; state.reason = checked.review.reason; state.measurement = checked.review.measurement_summary || (checked.mode === 'unknown' ? `Unknown: ${checked.blind.unknown_reason}` : 'Blind A/B evaluation recorded for all fixed cases and criteria.'); state.next = checked.review.next; state.updated_at = completedAt; state.operation_history = [...(state.operation_history || []), { at: completedAt, operation: 'complete', owner: state.owner, state: 'complete', measurement_status: checked.mode }];
  await writeJson(path.join(run, 'state.json'), state); await writeJson(path.join(run, 'handoff.json'), { run_id: state.run_id, status: 'complete', owner: state.owner, reason: state.reason, next: state.next, evidence: ['evidence-summary.json'], operation_history: state.operation_history });
  if (await exists(active) && (await json(active)).run_id === state.run_id) await rename(active, path.join(run, 'active-cleared.json')); await writeScorecard(path.join(artRoot, 'runs')); await buildIndex({ artRoot }); return state;
}
export { validatePlan, validateBlind, start, status, recover, complete };
async function main() { const [command, ...args] = process.argv.slice(2); const fn = { start, status, recover, complete }[command]; if (!fn) throw new Error('Usage: iterate.mjs <start|status|recover|complete>'); console.log(JSON.stringify(await fn(args), null, 2)); }
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(error => { console.error(`iterate: ${error.message}`); process.exitCode = 1; });
