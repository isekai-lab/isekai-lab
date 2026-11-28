import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
// @ts-ignore -- Node executes the project ESM scripts directly.
import { finish, halt, resume, start, status } from '../scripts/iteration.mjs';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
async function fixture() {
  const root = await mkdtemp(resolve(tmpdir(), 'hd2d-iteration-'));
  const plan = resolve(root, 'plan.json');
  const evidence = resolve(root, 'evidence.json');
  await writeFile(plan, JSON.stringify({ schemaVersion: 1, cycleId: 'loop-test-01', owner: 'one', question: 'q', baseline: 'base', evaluationBasis: 'basis-a', decisionRule: 'human', nextAction: 'capture' }));
  await writeFile(evidence, 'evidence');
  return { root, plan, evidence };
}
test('iteration refuses overlap and a duplicate finished cycle identity', async () => {
  const f = await fixture(); await start({ root: resolve(f.root, 'iterations'), planFile: f.plan });
  await assert.rejects(() => start({ root: resolve(f.root, 'iterations'), planFile: f.plan }), /is active/);
  const root = resolve(f.root, 'iterations'); const record = resolve(f.root, 'record.json');
  await writeFile(record, JSON.stringify({ schemaVersion: 1, cycleId: 'loop-test-01', operation: { status: 'completed', summary: 'done' }, evidence: [{ path: 'evidence.json', sha256: digest('evidence') }] }));
  await finish({ root, recordFile: record, evidenceBase: f.root });
  await assert.rejects(() => start({ root, planFile: f.plan }), /already exists/);
});
test('resume records owner and never launches tools', async () => {
  const f = await fixture(); const root = resolve(f.root, 'iterations'); await start({ root, planFile: f.plan }); await halt({ root, state: 'waiting', reason: 'pause', next: 'evaluate' });
  const resumed = await resume({ root, owner: 'two' }); assert.equal(resumed.owner, 'two'); assert.match(resumed.handoff, /No tools were launched/); assert.equal((await status({ root })).status, 'active');
});
test('finish without measurement is unknown and rejects missing or mismatched evidence', async () => {
  const f = await fixture(); const root = resolve(f.root, 'iterations'); await start({ root, planFile: f.plan });
  const record = resolve(f.root, 'record.json'); await writeFile(record, JSON.stringify({ schemaVersion: 1, cycleId: 'loop-test-01', operation: { status: 'completed', summary: 'done' }, evidence: [{ path: 'missing.json', sha256: digest('x') }] }));
  const mismatched = JSON.parse(await readFile(record, 'utf8'));
  await writeFile(record, JSON.stringify({ ...mismatched, cycleId: 'wrong-cycle' }));
  await assert.rejects(() => finish({ root, recordFile: record, evidenceBase: f.root }), /must match the active cycle/);
  await writeFile(record, JSON.stringify(mismatched));
  await assert.rejects(() => finish({ root, recordFile: record, evidenceBase: f.root }), /not a regular file/);
  await writeFile(record, JSON.stringify({ schemaVersion: 1, cycleId: 'loop-test-01', operation: { status: 'completed', summary: 'done' }, evidence: [{ path: 'evidence.json', sha256: digest('wrong') }] }));
  await assert.rejects(() => finish({ root, recordFile: record, evidenceBase: f.root }), /hash mismatch/);
  await writeFile(record, JSON.stringify({ schemaVersion: 1, cycleId: 'loop-test-01', operation: { status: 'completed', summary: 'done' }, evidence: [{ path: 'evidence.json', sha256: digest('evidence') }] }));
  assert.equal((await finish({ root, recordFile: record, evidenceBase: f.root })).verdict, 'unknown');
});
test('halt and resume retain append-only history', async () => {
  const f = await fixture(); const root = resolve(f.root, 'iterations'); await start({ root, planFile: f.plan }); await halt({ root, state: 'failed', reason: 'interrupted', next: 'inspect report' }); await resume({ root, owner: 'reconciler' });
  const current = await status({ root }); assert.deepEqual(current.events.map((x: { type: string }) => x.type), ['started', 'halted', 'resumed']);
});
test('scorecard separates actual evaluation bases and preserves final handoff', async () => {
  const f = await fixture(); const root = resolve(f.root, 'iterations'); await start({ root, planFile: f.plan }); const record = resolve(f.root, 'record.json'); await writeFile(record, JSON.stringify({ schemaVersion: 1, cycleId: 'loop-test-01', operation: { status: 'completed', summary: 'done' }, evidence: [{ path: 'evidence.json', sha256: digest('evidence') }], measurement: { metrics: { score: 1 }, judgment: 'defer' } })); await finish({ root, recordFile: record, evidenceBase: f.root });
  await writeFile(record, JSON.stringify({ schemaVersion: 1, cycleId: 'loop-test-01', operation: { status: 'completed', summary: 'done' }, owner: 'final-owner', nextAction: 'human review', uncertainty: 'one run', baselineId: 'before', candidateId: 'after', evidence: [{ path: 'evidence.json', sha256: digest('evidence') }], measurement: { metrics: { score: 1 }, judgment: 'defer' } }));
  // Recreate this first finished cycle with its richer final record in a separate fixture below.
  const g = await fixture(); const secondPlan = resolve(g.root, 'plan-two.json'); await writeFile(secondPlan, JSON.stringify({ schemaVersion: 1, cycleId: 'loop-test-02', owner: 'two', question: 'q', baseline: 'base', evaluationBasis: 'basis-b', decisionRule: 'human', nextAction: 'capture' }));
  await start({ root: resolve(g.root, 'iterations'), planFile: g.plan }); await finish({ root: resolve(g.root, 'iterations'), recordFile: record, evidenceBase: f.root });
  const handoff = await status({ root: resolve(g.root, 'iterations') }); assert.equal(handoff.nextAction, 'human review'); assert.equal(handoff.owner, 'final-owner');
  await start({ root: resolve(g.root, 'iterations'), planFile: secondPlan }); const secondRecord = resolve(g.root, 'record.json'); await writeFile(secondRecord, JSON.stringify({ schemaVersion: 1, cycleId: 'loop-test-02', operation: { status: 'completed', summary: 'done2' }, evidence: [{ path: 'evidence.json', sha256: digest('evidence') }] })); await finish({ root: resolve(g.root, 'iterations'), recordFile: secondRecord, evidenceBase: g.root });
  const scorecard = await readFile(resolve(g.root, 'iterations', 'SCORECARD.md'), 'utf8'); assert.match(scorecard, /basis-a/); assert.match(scorecard, /basis-b/); assert.match(scorecard, /before/); assert.match(scorecard, /human review/); assert.match(scorecard, /not ranked/); assert.match(scorecard, /separate group/);
});

test('concurrent starts cannot acquire two active identities', async () => {
  const f = await fixture();
  const root = resolve(f.root, 'iterations');
  const second = resolve(f.root, 'second-plan.json');
  const original = JSON.parse(await readFile(f.plan, 'utf8'));
  await writeFile(second, JSON.stringify({ ...original, cycleId: 'other-cycle' }));
  const attempts = await Promise.allSettled([
    start({ root, planFile: f.plan }),
    start({ root, planFile: second }),
  ]);
  assert.equal(attempts.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal((await status({ root })).status, 'active');
});

test('latest comparable result follows completion time rather than cycle name', async () => {
  const f = await fixture();
  const root = resolve(f.root, 'iterations');
  const template = JSON.parse(await readFile(f.plan, 'utf8'));
  const record = resolve(f.root, 'record.json');
  await writeFile(record, JSON.stringify({
    schemaVersion: 1, cycleId: 'loop-test-01', operation: { status: 'completed', summary: 'reviewed' },
    evidence: [{ path: 'evidence.json', sha256: digest('evidence') }],
    measurement: { metrics: { score: 1 }, judgment: 'defer' },
  }));
  for (const cycleId of ['z-first', 'a-latest']) {
    await writeFile(f.plan, JSON.stringify({ ...template, cycleId }));
    await start({ root, planFile: f.plan });
    const input = JSON.parse(await readFile(record, 'utf8'));
    await writeFile(record, JSON.stringify({ ...input, cycleId }));
    await finish({ root, recordFile: record, evidenceBase: f.root });
  }
  const scorecard = await readFile(resolve(root, 'SCORECARD.md'), 'utf8');
  assert.match(scorecard, /\| a-latest \| basis-a \| finished \| defer \| yes \|/);
  assert.match(scorecard, /\| z-first \| basis-a \| finished \| defer \| no \|/);
});
