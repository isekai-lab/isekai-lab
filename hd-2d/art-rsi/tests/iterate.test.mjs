import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';

const exec = promisify(execFile);
const sourceScript = new URL('../scripts/iterate.mjs', import.meta.url);
const sourceIndexScript = new URL('../scripts/build-index.mjs', import.meta.url);
const cases = ['villager', 'hero', 'red-dragon'];
const criteria = ['appeal', 'octopathReferenceCloseness', 'characterMonsterPersonality', 'smallScaleAppeal'];
const digest = value => createHash('sha256').update(value).digest('hex');
const jwrite = (file, value) => writeFile(file, `${JSON.stringify(value, null, 2)}\n`);

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'iterate-repo-')); const art = path.join(root, 'hd-2d/art-rsi');
  await mkdir(path.join(art, 'scripts'), { recursive: true }); await mkdir(path.join(art, 'iterations'), { recursive: true }); await mkdir(path.join(art, 'runs'), { recursive: true }); await mkdir(path.join(root, 'inputs'), { recursive: true });
  await copyFile(sourceScript, path.join(art, 'scripts/iterate.mjs'));
  await copyFile(sourceIndexScript, path.join(art, 'scripts/build-index.mjs'));
  for (const name of ['baseline.png', 'art.md', 'judge.md']) await writeFile(path.join(root, 'inputs', name), name);
  const protocol = { version: 1, basis_id: 'basis', cases, criteria, blind_safe: true }; await jwrite(path.join(root, 'inputs/protocol.json'), protocol);
  const plan = { version: 1, run_id: 'test-run', owner: 'owner', question: 'question', decision_rule: 'rule', baseline: { id: 'base', paths: ['inputs/baseline.png'] }, skills: { art: 'inputs/art.md', judge: 'inputs/judge.md' }, protocol: 'inputs/protocol.json', evaluation: { basis_id: 'basis', cases, criteria }, work: { bounded_action: 'one action', limit: 'one call' }, next: { owner: 'owner', action: 'review' } };
  await jwrite(path.join(root, 'plan.json'), plan); return { root, art, plan, script: await realpath(path.join(art, 'scripts/iterate.mjs')) };
}
async function cli(f, ...args) { const result = await exec(process.execPath, [f.script, ...args], { cwd: f.root }); return JSON.parse(result.stdout); }
async function sha(file) { return digest(await readFile(file)); }
async function addMeasuredEvidence(f) {
  const run = path.join(f.art, 'runs/test-run'); await mkdir(path.join(run, 'review/packets'), { recursive: true });
  const imageEntries = {}; const completion = [];
  for (const version of ['baseline', 'candidate']) for (const id of cases) { const relative = `${version}/${id}.png`; const file = path.join(run, relative); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, `${relative}\n`); imageEntries[`${version}/${id}`] = { sha256: await sha(file) }; completion.push({ path: relative, sha256: await sha(file) }); }
  const measurements = { protocolVersion: 'basis', images: imageEntries }; await jwrite(path.join(run, 'review/measurements.json'), measurements);
  const mapping = Object.fromEntries(cases.map((id, index) => [id, index % 2 ? { A: 'candidate', B: 'baseline' } : { A: 'baseline', B: 'candidate' }])); await jwrite(path.join(run, 'review/blind-map.json'), mapping);
  await writeFile(path.join(run, 'review/packets/pair.png'), 'packet');
  const rawFiles = [{ path: 'review/packets/pair.png', sha256: await sha(path.join(run, 'review/packets/pair.png')) }]; await jwrite(path.join(run, 'review/raw-evidence.json'), { version: 1, files: rawFiles });
  completion.push({ path: 'review/raw-evidence.json', sha256: await sha(path.join(run, 'review/raw-evidence.json')) }, { path: 'review/measurements.json', sha256: await sha(path.join(run, 'review/measurements.json')) }, { path: 'review/blind-map.json', sha256: await sha(path.join(run, 'review/blind-map.json')) }, ...rawFiles);
  await jwrite(path.join(run, 'review/completion-evidence.json'), { version: 1, files: completion });
  const scoredCases = cases.map(id => ({ id, overallPreferred: 'tie', candidates: Object.fromEntries(['A', 'B'].map(candidate => [candidate, { scores: Object.fromEntries(criteria.map(name => [name, { value: 2, evidence: `${candidate} ${name}` }])) }])) }));
  await jwrite(path.join(run, 'evaluation-blind.json'), { basis_id: 'basis', raw_review_capture: { path: 'review/raw-evidence.json', sha256: await sha(path.join(run, 'review/raw-evidence.json')) }, measurement_evidence: { path: 'review/measurements.json', sha256: await sha(path.join(run, 'review/measurements.json')) }, cases: scoredCases });
  await jwrite(path.join(run, 'parent-review.json'), { candidate_decision: 'defer', reason: 'keep evidence', next: { owner: 'owner', action: 'next work' }, measurement_summary: 'owner summary', latest: 'test-run', best_comparable: 'base', adopted: 'base', decode_mapping: { path: 'review/blind-map.json', sha256: await sha(path.join(run, 'review/blind-map.json')) }, verification_evidence: { path: 'review/completion-evidence.json', sha256: await sha(path.join(run, 'review/completion-evidence.json')) } });
  return run;
}

test('concurrent start reserves ACTIVE and run without overwrite', async t => {
  const f = await fixture(); t.after(() => rm(f.root, { recursive: true, force: true }));
  const results = await Promise.allSettled([cli(f, 'start', '--plan', 'plan.json'), cli(f, 'start', '--plan', 'plan.json')]);
  assert.equal(results.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(results.filter(x => x.status === 'rejected').length, 1);
  assert.equal(JSON.parse(await readFile(path.join(f.art, 'iterations/ACTIVE.json'))).run_id, 'test-run');
  assert.equal(JSON.parse(await readFile(path.join(f.art, 'runs/test-run/state.json'))).operational_state, 'active');
});

test('status rejects actual plan and protocol tampering', async t => {
  const f = await fixture(); t.after(() => rm(f.root, { recursive: true, force: true })); await cli(f, 'start', '--plan', 'plan.json');
  const run = path.join(f.art, 'runs/test-run'); const savedPlan = await readFile(path.join(run, 'plan.json'));
  await jwrite(path.join(run, 'plan.json'), { tampered: true }); let state = await cli(f, 'status', '--run', 'test-run'); assert.match(state.source_drift.join(' '), /plan\.json/);
  await writeFile(path.join(run, 'plan.json'), savedPlan); await jwrite(path.join(run, 'protocol.json'), { tampered: true }); state = await cli(f, 'status', '--run', 'test-run'); assert.match(state.source_drift.join(' '), /protocol\.json/);
});

test('measured closure preserves owner fields, history, and immutable nested evidence', async t => {
  const f = await fixture(); t.after(() => rm(f.root, { recursive: true, force: true })); await cli(f, 'start', '--plan', 'plan.json'); const run = await addMeasuredEvidence(f);
  await cli(f, 'recover', '--run', 'test-run', '--owner', 'owner', '--reason', 'pause', '--next', 'finish', '--state', 'waiting');
  const complete = await cli(f, 'complete', '--run', 'test-run'); assert.equal(complete.measurement, 'owner summary'); assert.equal(complete.operation_history.at(-2).operation, 'recover');
  let state = await cli(f, 'status', '--run', 'test-run'); assert.equal(state.completion_ready, true);
  const scorecard = await readFile(path.join(f.art, 'iterations/SCORECARD.md'), 'utf8'); assert.match(scorecard, /owner summary/); assert.match(scorecard, /latest=test-run; best=base; adopted=base/);
  const index = await readFile(path.join(f.art, 'index.html'), 'utf8'); assert.match(index, /test-run/); assert.match(index, /採用保留/);
  await writeFile(path.join(run, 'review/packets/pair.png'), 'changed'); state = await cli(f, 'status', '--run', 'test-run'); assert.equal(state.completion_ready, false); assert.match(state.completion_errors.join(' '), /pair\.png/);
});

test('unknown result closes without fabricated scores or raw measurement', async t => {
  const f = await fixture(); t.after(() => rm(f.root, { recursive: true, force: true })); await cli(f, 'start', '--plan', 'plan.json'); const run = path.join(f.art, 'runs/test-run');
  await jwrite(path.join(run, 'evaluation-blind.json'), { basis_id: 'basis', measurement_status: 'unknown', unknown_reason: 'judge unavailable' });
  await jwrite(path.join(run, 'parent-review.json'), { candidate_decision: 'unknown', reason: 'not measured', next: { owner: 'owner', action: 'retry later' }, measurement_summary: 'Unknown — judge unavailable', latest: 'test-run', best_comparable: 'base', adopted: 'base' });
  const complete = await cli(f, 'complete', '--run', 'test-run'); assert.equal(complete.measurement, 'Unknown — judge unavailable'); assert.equal(complete.operational_state, 'complete');
  const evaluation = JSON.parse(await readFile(path.join(run, 'evaluation-blind.json'))); assert.equal(evaluation.cases, undefined);
});
