import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
// @ts-ignore -- Node executes the project ESM scripts directly.
import { codexInvocation, continuousStatus, requestStop, runContinuous, spawnCodex } from '../scripts/continuous-iterate.mjs';

async function fixture() {
  const base = await mkdtemp(resolve(tmpdir(), 'hd2d-continuous-'));
  const root = resolve(base, 'ops');
  const repoRoot = resolve(base, 'repo');
  await mkdir(repoRoot);
  return { base, root, repoRoot };
}

async function cavePolicy(repoRoot: string, overrides: Record<string, unknown> = {}) {
  await writeFile(resolve(repoRoot, 'target.png'), 'fixed-target');
  await writeFile(resolve(repoRoot, 'initial.html'), '<p>initial</p>');
  await mkdir(resolve(repoRoot, 'hd-2d/visual-loop'), { recursive: true });
  await writeFile(resolve(repoRoot, 'hd-2d/visual-loop/cave-loop-policy.json'), JSON.stringify({
    schemaVersion: 1, policyId: 'test-cave', target: { path: 'target.png', sha256: createHash('sha256').update('fixed-target').digest('hex') }, initialReport: 'initial.html', firstIntervalSequence: 1, reviewEvery: 3, stagnationWindow: 3,
    ...overrides,
  }));
}

function deps(overrides: Record<string, unknown> = {}) {
  let uuid = 0;
  return {
    now: () => new Date(),
    uuid: () => `uuid-${++uuid}`,
    pid: 101,
    pidAlive: (pid: number) => pid === 101 || pid === 202,
    fingerprint: (pid: number) => pid === 101 ? 'controller-start' : pid === 202 ? 'child-start' : null,
    sleep: async () => {},
    ...overrides,
  };
}

function successfulFake(repoRoot: string, outcome: Partial<Record<string, unknown>> = {}) {
  let count = 0;
  return async (spec: any) => {
    count += 1;
    await spec.onSpawn(202, 'child-start');
    spec.stdout.write('{"event":"fake"}\n');
    const evidence = `evidence-${count}.json`;
    await writeFile(resolve(repoRoot, evidence), JSON.stringify({ count }));
    await writeFile(spec.resultFile, JSON.stringify({
      schemaVersion: 1,
      controllerOutcome: 'completed',
      artOutcome: 'unknown',
      summary: 'Fresh comparison recorded; improvement remains unknown.',
      nextAction: 'Try a different material hierarchy hypothesis.',
      freshEvidence: [{ path: evidence, summary: 'fresh interval comparison' }],
      hardBlocker: null,
      ...outcome,
    }));
    return { code: 0, signal: null };
  };
}

test('art invocation uses live search and automatic review without conflicting or unsafe sandbox flags', () => {
  const invocation = codexInvocation({ repoRoot: '/repo', schemaFile: '/schema', resultFile: '/result', executable: 'fake-codex' });
  assert.equal(invocation.executable, 'fake-codex');
  assert.deepEqual(invocation.args.slice(0, 2), ['--search', 'exec']);
  assert.equal(invocation.args.includes('--approve-for-me'), true);
  assert.equal(invocation.args.includes('--sandbox'), false);
  assert.equal(invocation.args.includes('--model'), false);
  assert.equal(invocation.args.includes('--dangerously-bypass-approvals-and-sandbox'), false);
});

test('read-only checks retain the explicit sandbox and never request automatic approval', () => {
  const invocation = codexInvocation({ repoRoot: '/repo', schemaFile: '/schema', resultFile: '/result', sandbox: 'read-only', executable: 'fake-codex' });
  const sandboxIndex = invocation.args.indexOf('--sandbox');
  assert.deepEqual(invocation.args.slice(sandboxIndex, sandboxIndex + 2), ['--sandbox', 'read-only']);
  assert.equal(invocation.args.includes('--approve-for-me'), false);
  assert.equal(invocation.args.includes('--dangerously-bypass-approvals-and-sandbox'), false);
});

test('one bounded interval records separate operational and art outcomes with hashed fresh evidence', async () => {
  const f = await fixture();
  const state = await runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'run', maxIntervals: 1 }, { ...deps(), spawnInterval: successfulFake(f.repoRoot) });
  assert.equal(state.status, 'stopped');
  assert.equal(state.lastOperation, 'max-intervals');
  const receipt = JSON.parse(await readFile(resolve(f.root, 'intervals/interval-000001/receipt.json'), 'utf8'));
  assert.equal(receipt.status, 'completed');
  assert.equal(receipt.result.artOutcome, 'unknown');
  assert.match(receipt.result.freshEvidence[0].sha256, /^[a-f0-9]{64}$/);
});

test('art prompt protects only outer controller state and requires the tracked iteration workflow', async () => {
  const f = await fixture();
  const fake = successfulFake(f.repoRoot);
  await runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'run', maxIntervals: 1 }, { ...deps(), spawnInterval: async (spec: any) => {
    assert.match(spec.prompt, /outer controller's owner\/state\/receipts under \.local\/hd2d-continuous are read-only/);
    assert.match(spec.prompt, /must use the supported npm run hd2d:iterate -- status\/start\/halt\/resume\/finish commands/);
    assert.match(spec.prompt, /sandbox EPERM is not itself a hard blocker/);
    assert.match(spec.prompt, /narrow auto-reviewed escalation and delegation handoff contract/);
    return fake(spec);
  } });
});

test('policy stamps art intervals, makes the third review due, and requires fresh research after three non-improvements', async () => {
  const f = await fixture(); await cavePolicy(f.repoRoot);
  let count = 0;
  const state = await runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'run', maxIntervals: 4 }, { ...deps(), spawnInterval: async (spec: any) => {
    count += 1;
    assert.match(spec.prompt, new RegExp(`"artIntervalNumber": ${count}`));
    if (count === 3) assert.match(spec.prompt, /"reviewDue": true/);
    if (count === 4) assert.match(spec.prompt, /"researchRequired": true/);
    await spec.onSpawn(202, 'child-start');
    const report = `report-${count}/report.md`, review = `loop-review-${count}/loop-review.json`;
    await mkdir(resolve(f.repoRoot, `report-${count}`), { recursive: true }); await writeFile(resolve(f.repoRoot, report), 'user report'); await mkdir(resolve(f.repoRoot, `loop-review-${count}`), { recursive: true });
    const research = `research-${count}.json`, freshEvidence: any[] = [{ path: report, summary: 'user report' }, { path: review, summary: 'review' }];
    if (count === 4) { await writeFile(resolve(f.repoRoot, research), '{"method":"new source method"}'); freshEvidence.push({ path: research, summary: 'fresh research method' }); }
    await writeFile(resolve(f.repoRoot, review), JSON.stringify({ policyId: 'test-cave', artIntervalNumber: count, reviewDue: count === 3, stagnation: 'uncertain', observations: count === 3 ? ['prior one', 'prior two', 'current'] : ['current'], nextHypothesis: 'change the large material mass', ...(count === 4 ? { research: { path: research } } : {}) }));
    await writeFile(spec.resultFile, JSON.stringify({ schemaVersion: 1, controllerOutcome: 'completed', artOutcome: 'unknown', summary: 'comparison remains uncertain', nextAction: 'test a new mass hypothesis', freshEvidence, hardBlocker: null }));
    return { code: 0, signal: null };
  } });
  assert.equal(state.status, 'stopped');
  const third = JSON.parse(await readFile(resolve(f.root, 'intervals/interval-000003/receipt.json'), 'utf8'));
  assert.equal(third.policyId, 'test-cave'); assert.equal(third.artIntervalNumber, 3);
});

test('a no-improvement policy window rejects a completed result without fresh research evidence', async () => {
  const f = await fixture(); await cavePolicy(f.repoRoot);
  for (let number = 1; number <= 3; number += 1) {
    await mkdir(resolve(f.root, `intervals/interval-00000${number}`), { recursive: true });
    await writeFile(resolve(f.root, `intervals/interval-00000${number}/receipt.json`), JSON.stringify({ status: 'completed', policyId: 'test-cave', artIntervalNumber: number, result: { controllerOutcome: 'completed', artOutcome: 'unknown', summary: 'unknown', nextAction: 'next' } }));
  }
  await writeFile(resolve(f.root, 'state.json'), JSON.stringify({ schemaVersion: 1, status: 'stopped', intervalSequence: 3, consecutiveFailures: 0, currentIntervalId: null, lastOperation: 'stopped', nextAction: 'new method' }));
  const state = await runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'resume', maxIntervals: 1 }, { ...deps(), spawnInterval: async (spec: any) => {
    assert.match(spec.prompt, /"researchRequired": true/); await spec.onSpawn(202, 'child-start');
    await mkdir(resolve(f.repoRoot, 'report'), { recursive: true }); await mkdir(resolve(f.repoRoot, 'review'), { recursive: true });
    await writeFile(resolve(f.repoRoot, 'report/report.md'), 'report');
    await writeFile(resolve(f.repoRoot, 'review/loop-review.json'), JSON.stringify({ policyId: 'test-cave', artIntervalNumber: 4, reviewDue: false, stagnation: 'uncertain', observations: ['current'], nextHypothesis: 'new method' }));
    await writeFile(spec.resultFile, JSON.stringify({ schemaVersion: 1, controllerOutcome: 'completed', artOutcome: 'unknown', summary: 'unknown', nextAction: 'new method', freshEvidence: [{ path: 'report/report.md', summary: 'report' }, { path: 'review/loop-review.json', summary: 'review' }], hardBlocker: null }));
    return { code: 0, signal: null };
  } });
  assert.equal(state.status, 'waiting'); assert.match(state.reason, /requires research.path/);
});

test('policy target drift prevents a child launch', async () => {
  const f = await fixture(); await cavePolicy(f.repoRoot, { target: { path: 'target.png', sha256: '0'.repeat(64) } });
  let launched = false;
  const state = await runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'run', maxIntervals: 1 }, { ...deps(), spawnInterval: async () => { launched = true; return { code: 0, signal: null }; } });
  assert.equal(state.status, 'waiting'); assert.equal(state.lastOperation, 'policy-target-drift'); assert.match(state.reason, /target hash drifted/);
  assert.equal(launched, false);
});

test('three consecutive unimproved policy receipts pause before a fourth launch and explicit resume permits one new attempt', async () => {
  const f = await fixture(); await cavePolicy(f.repoRoot, { maxConsecutiveUnimproved: 3 });
  let launches = 0;
  const fake = async (spec: any) => {
    launches += 1;
    const number = launches;
    await spec.onSpawn(202, 'child-start');
    const report = `bounded-${number}/report.md`;
    const review = `bounded-${number}/loop-review.json`;
    await mkdir(resolve(f.repoRoot, `bounded-${number}`), { recursive: true });
    await writeFile(resolve(f.repoRoot, report), 'bounded report');
    const freshEvidence: any[] = [{ path: report, summary: 'report' }, { path: review, summary: 'review' }];
    const research = `bounded-${number}/research.json`;
    if (number > 3) {
      await writeFile(resolve(f.repoRoot, research), '{"method":"different bounded method"}');
      freshEvidence.push({ path: research, summary: 'new research' });
    }
    await writeFile(resolve(f.repoRoot, review), JSON.stringify({
      policyId: 'test-cave', artIntervalNumber: number, reviewDue: number === 3,
      stagnation: 'uncertain', observations: number === 3 ? ['prior one', 'prior two', 'current'] : ['current'],
      nextHypothesis: 'different bounded material treatment', ...(number > 3 ? { research: { path: research } } : {}),
    }));
    await writeFile(spec.resultFile, JSON.stringify({ schemaVersion: 1, controllerOutcome: 'completed', artOutcome: 'unknown', summary: 'no accepted improvement', nextAction: 'review a different bounded hypothesis', freshEvidence, hardBlocker: null }));
    return { code: 0, signal: null };
  };
  const paused = await runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'run' }, { ...deps(), spawnInterval: fake });
  assert.equal(launches, 3);
  assert.equal(paused.status, 'waiting');
  assert.equal(paused.currentIntervalId, null);
  assert.equal(paused.lastOperation, 'policy-unimproved-limit');
  const third = JSON.parse(await readFile(resolve(f.root, 'intervals/interval-000003/receipt.json'), 'utf8'));
  assert.equal(third.status, 'completed');

  const pausedAgain = await runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'resume' }, { ...deps(), spawnInterval: fake });
  assert.equal(launches, 4);
  assert.equal(pausedAgain.status, 'waiting');
  assert.equal(pausedAgain.lastOperation, 'policy-unimproved-limit');
});

test('frozen policy file drift prevents launch without restoring the file', async () => {
  const f = await fixture();
  await writeFile(resolve(f.repoRoot, 'protected.ts'), 'baseline');
  await cavePolicy(f.repoRoot, { frozenFiles: [{ path: 'protected.ts', sha256: createHash('sha256').update('baseline').digest('hex') }] });
  await writeFile(resolve(f.repoRoot, 'protected.ts'), 'concurrent edit');
  let launches = 0;
  const state = await runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'run' }, { ...deps(), spawnInterval: async () => { launches += 1; throw Error('must not launch'); } });
  assert.equal(launches, 0);
  assert.equal(state.status, 'waiting');
  assert.equal(state.lastOperation, 'policy-frozen-file-drift');
  assert.equal(await readFile(resolve(f.repoRoot, 'protected.ts'), 'utf8'), 'concurrent edit');
});

test('frozen drift during a child makes its result unaccepted and prevents continuation', async () => {
  const f = await fixture();
  await writeFile(resolve(f.repoRoot, 'protected.ts'), 'baseline');
  await cavePolicy(f.repoRoot, { frozenFiles: [{ path: 'protected.ts', sha256: createHash('sha256').update('baseline').digest('hex') }] });
  let launches = 0;
  const state = await runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'run' }, { ...deps(), spawnInterval: async (spec: any) => {
    launches += 1;
    await spec.onSpawn(202, 'child-start');
    await mkdir(resolve(f.repoRoot, 'drift-result'), { recursive: true });
    await writeFile(resolve(f.repoRoot, 'drift-result/report.md'), 'report');
    await writeFile(resolve(f.repoRoot, 'drift-result/loop-review.json'), JSON.stringify({ policyId: 'test-cave', artIntervalNumber: 1, reviewDue: false, stagnation: 'uncertain', observations: ['current'], nextHypothesis: 'next' }));
    await writeFile(spec.resultFile, JSON.stringify({ schemaVersion: 1, controllerOutcome: 'completed', artOutcome: 'unknown', summary: 'candidate ready', nextAction: 'continue', freshEvidence: [{ path: 'drift-result/report.md', summary: 'report' }, { path: 'drift-result/loop-review.json', summary: 'review' }], hardBlocker: null }));
    await writeFile(resolve(f.repoRoot, 'protected.ts'), 'changed while child ran');
    return { code: 0, signal: null };
  } });
  assert.equal(launches, 1);
  assert.equal(state.status, 'waiting');
  assert.equal(state.lastOperation, 'policy-frozen-file-drift');
  const receipt = JSON.parse(await readFile(resolve(f.root, 'intervals/interval-000001/receipt.json'), 'utf8'));
  assert.equal(receipt.status, 'frozen-file-drift');
  assert.equal(receipt.result, undefined);
});

test('live owner blocks overlap while a reused PID fingerprint is safely reclaimed', async () => {
  const live = await fixture();
  await mkdir(resolve(live.root, 'owner.lock'), { recursive: true });
  await writeFile(resolve(live.root, 'owner.lock/owner.json'), JSON.stringify({ schemaVersion: 1, sessionId: 'live', pid: 101, processFingerprint: 'controller-start' }));
  await assert.rejects(() => runContinuous({ root: live.root, repoRoot: live.repoRoot, mode: 'run', maxIntervals: 1 }, { ...deps(), spawnInterval: successfulFake(live.repoRoot) }), /another owner holds/);

  const reused = await fixture();
  await mkdir(resolve(reused.root, 'owner.lock'), { recursive: true });
  await writeFile(resolve(reused.root, 'owner.lock/owner.json'), JSON.stringify({ schemaVersion: 1, sessionId: 'old', pid: 303, processFingerprint: 'old-start' }));
  const state = await runContinuous({ root: reused.root, repoRoot: reused.repoRoot, mode: 'run', maxIntervals: 1 }, {
    ...deps({ pidAlive: () => true, fingerprint: (pid: number) => pid === 303 ? 'new-start' : pid === 101 ? 'controller-start' : 'child-start' }),
    spawnInterval: successfulFake(reused.repoRoot),
  });
  assert.equal(state.status, 'stopped');
});

test('graceful stop targets the active session and never interrupts its child', async () => {
  const f = await fixture();
  let stopResult: any;
  const injected = deps();
  const fake = async (spec: any) => {
    await spec.onSpawn(202, 'child-start');
    stopResult = await requestStop({ root: f.root, reason: 'review now' }, injected);
    await writeFile(resolve(f.repoRoot, 'done.json'), '{}');
    await writeFile(spec.resultFile, JSON.stringify({ schemaVersion: 1, controllerOutcome: 'completed', artOutcome: 'unknown', summary: 'done', nextAction: 'review', freshEvidence: [{ path: 'done.json', summary: 'done' }], hardBlocker: null }));
    return { code: 0, signal: null };
  };
  const state = await runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'run' }, { ...injected, spawnInterval: fake });
  assert.equal(stopResult.status, 'requested');
  assert.match(stopResult.note, /not signaled/);
  assert.equal(state.status, 'stopped');
  assert.equal(state.lastOperation, 'graceful-stop');
});

test('an interrupted receipt requires explicit reconciliation and is never blindly relaunched', async () => {
  const f = await fixture();
  await mkdir(resolve(f.root, 'intervals/interval-000001'), { recursive: true });
  await writeFile(resolve(f.root, 'state.json'), JSON.stringify({ schemaVersion: 1, status: 'active', intervalSequence: 1, consecutiveFailures: 0, currentIntervalId: 'interval-000001', lastOperation: 'child-active', nextAction: 'evaluate' }));
  await writeFile(resolve(f.root, 'intervals/interval-000001/receipt.json'), JSON.stringify({ schemaVersion: 1, intervalId: 'interval-000001', status: 'launched', child: { pid: 404, processFingerprint: 'dead-child' } }));
  let launches = 0;
  const fake = async (spec: any) => { launches += 1; return successfulFake(f.repoRoot)(spec); };
  await assert.rejects(() => runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'resume', maxIntervals: 1 }, { ...deps(), spawnInterval: fake }), /Interrupted interval/);
  assert.equal(launches, 0);
  const resumed = await runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'resume', maxIntervals: 1, acknowledgeIncomplete: 'interval-000001', reason: 'no result was produced', next: 'preserve baseline and make a new hypothesis' }, { ...deps(), spawnInterval: fake });
  assert.equal(resumed.status, 'stopped');
  assert.equal(launches, 1);
  const old = JSON.parse(await readFile(resolve(f.root, 'intervals/interval-000001/receipt.json'), 'utf8'));
  assert.equal(old.status, 'reconciled-incomplete');
});

test('hard blockers wait and repeated execution failures back off only twice before failing', async () => {
  const waiting = await fixture();
  const waitFake = async (spec: any) => {
    await spec.onSpawn(202, 'child-start');
    await writeFile(spec.resultFile, JSON.stringify({ schemaVersion: 1, controllerOutcome: 'waiting', artOutcome: 'unknown', summary: 'Search unavailable.', nextAction: 'Restore live search.', freshEvidence: [], hardBlocker: 'Japanese primary-source search is unavailable.' }));
    return { code: 0, signal: null };
  };
  const waitingState = await runContinuous({ root: waiting.root, repoRoot: waiting.repoRoot, mode: 'run' }, { ...deps(), spawnInterval: waitFake });
  assert.equal(waitingState.status, 'waiting');
  assert.match(waitingState.reason, /search is unavailable/);

  const failing = await fixture();
  const delays: number[] = [];
  let attempts = 0;
  const failedState = await runContinuous({ root: failing.root, repoRoot: failing.repoRoot, mode: 'run' }, {
    ...deps({ sleep: async (ms: number) => { delays.push(ms); } }),
    spawnInterval: async () => { attempts += 1; return { code: 9, signal: null, started: false }; },
  });
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [5_000, 30_000]);
  assert.equal(failedState.status, 'failed');
});

test('a child failure after launch waits for reconciliation without an automatic retry', async () => {
  const f = await fixture(); let attempts = 0;
  const state = await runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'run' }, { ...deps(), spawnInterval: async (spec: any) => {
    attempts += 1; await spec.onSpawn(202, 'child-start'); return { code: 7, signal: null, started: true };
  } });
  assert.equal(attempts, 1); assert.equal(state.status, 'waiting');
  assert.equal(state.currentIntervalId, 'interval-000001'); assert.match(state.nextAction, /acknowledge-incomplete/);
});

test('a custom read-only task runs once and cannot fall through into art continuation', async () => {
  const f = await fixture(); await writeFile(resolve(f.repoRoot, 'smoke.md'), 'Use live search and report connectivity.'); let attempts = 0;
  const state = await runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'run', taskFile: 'smoke.md' }, { ...deps(), spawnInterval: async (spec: any) => {
    attempts += 1; assert.equal(spec.sandbox, 'read-only'); assert.match(spec.prompt, /one-shot controller check/); await spec.onSpawn(202, 'child-start');
    await writeFile(spec.resultFile, JSON.stringify({ schemaVersion: 1, controllerOutcome: 'completed', artOutcome: 'unknown', summary: 'Connectivity checked.', nextAction: 'Review smoke result.', freshEvidence: [], hardBlocker: null }));
    return { code: 0, signal: null, started: true };
  } });
  assert.equal(attempts, 1); assert.equal(state.status, 'stopped'); assert.equal(state.lastOperation, 'one-shot-task');
});

test('every completed art outcome requires fresh durable evidence and invalid output is not retried', async () => {
  const invalid = await fixture();
  const noEvidence = async (spec: any) => {
    await spec.onSpawn(202, 'child-start');
    await writeFile(spec.resultFile, JSON.stringify({ schemaVersion: 1, controllerOutcome: 'completed', artOutcome: 'unknown', summary: 'no evidence', nextAction: 'inspect', freshEvidence: [], hardBlocker: null }));
    return { code: 0, signal: null };
  };
  const delays: number[] = [];
  const state = await runContinuous({ root: invalid.root, repoRoot: invalid.repoRoot, mode: 'run' }, { ...deps({ sleep: async (ms: number) => { delays.push(ms); } }), spawnInterval: noEvidence });
  assert.equal(state.status, 'waiting');
  assert.equal(delays.length, 0);

  const rejected = await fixture();
  const finite = async (spec: any) => {
    await spec.onSpawn(202, 'child-start');
    await writeFile(resolve(rejected.repoRoot, 'rejection.json'), '{"reason":"contact regressed"}');
    await writeFile(spec.resultFile, JSON.stringify({ schemaVersion: 1, controllerOutcome: 'completed', artOutcome: 'rejected', summary: 'Candidate visibly regressed contact.', nextAction: 'Try mass hierarchy instead.', freshEvidence: [{ path: 'rejection.json', summary: 'finite rejection record' }], hardBlocker: null }));
    return { code: 0, signal: null };
  };
  const rejectedState = await runContinuous({ root: rejected.root, repoRoot: rejected.repoRoot, mode: 'run', maxIntervals: 1 }, { ...deps(), spawnInterval: finite });
  assert.equal(rejectedState.status, 'stopped');
  assert.equal((await continuousStatus({ root: rejected.root }, deps())).state.lastOperation, 'max-intervals');
});

test('published structured-output schema declares const and enum types', async () => {
  const f = await fixture();
  const fake = successfulFake(f.repoRoot);
  await runContinuous({ root: f.root, repoRoot: f.repoRoot, maxIntervals: 1 }, {
    ...deps(), spawnInterval: async (spec: any) => {
      const schema = JSON.parse(await readFile(spec.schemaFile, 'utf8'));
      assert.equal(schema.properties.schemaVersion.type, 'integer');
      assert.equal(schema.properties.controllerOutcome.type, 'string');
      assert.equal(schema.properties.artOutcome.type, 'string');
      return fake(spec);
    },
  });
});

test('status CLI honors an isolated root and stop preserves an orphan live child', async () => {
  const f = await fixture();
  await mkdir(resolve(f.root, 'intervals/interval-000001'), { recursive: true });
  await writeFile(resolve(f.root, 'state.json'), JSON.stringify({ status: 'active', marker: 'isolated', currentIntervalId: 'interval-000001', intervalSequence: 1 }));
  await writeFile(resolve(f.root, 'intervals/interval-000001/receipt.json'), JSON.stringify({ status: 'incomplete', child: { pid: 202, processFingerprint: 'child-start' } }));
  const cli = spawnSync(process.execPath, ['hd-2d/scripts/continuous-iterate.mjs', 'status', '--root', f.root], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(JSON.parse(cli.stdout).state.marker, 'isolated');
  const typo = spawnSync(process.execPath, ['hd-2d/scripts/continuous-iterate.mjs', 'run', '--max-interval', '1', '--root', f.root], { encoding: 'utf8' });
  assert.notEqual(typo.status, 0, 'a misspelled interval limit must not silently launch an unbounded run');
  const stop = await requestStop({ root: f.root }, deps());
  assert.equal(stop.status, 'waiting');
  const state = JSON.parse(await readFile(resolve(f.root, 'state.json'), 'utf8'));
  assert.equal(state.status, 'waiting');
  assert.equal(state.currentIntervalId, 'interval-000001');
  await assert.rejects(() => runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'resume' }, deps()), /still live/);
});

test('fast CLI failure is captured while spawn receipt publication is delayed', { timeout: 5000 }, async () => {
  const f = await fixture();
  const prior = process.env.CODEX_EXECUTABLE;
  process.env.CODEX_EXECUTABLE = process.execPath; // Node rejects the Codex --search flag immediately.
  try {
    const result = await spawnCodex({ repoRoot: f.repoRoot, schemaFile: '/unused', resultFile: '/unused', prompt: 'check', stdout: { write() {} }, stderr: { write() {} }, onSpawn: async () => { await new Promise(resolve => setTimeout(resolve, 200)); } }, { fingerprint: () => 'test-child' });
    assert.equal(result.started, true);
    assert.notEqual(result.code, 0);
  } finally {
    if (prior === undefined) delete process.env.CODEX_EXECUTABLE;
    else process.env.CODEX_EXECUTABLE = prior;
  }
});

test('competing stale-owner recoveries produce only one active child', { timeout: 10000 }, async () => {
  const f = await fixture();
  await mkdir(resolve(f.root, 'owner.lock'), { recursive: true });
  await writeFile(resolve(f.root, 'owner.lock/owner.json'), JSON.stringify({ sessionId: 'dead-session', pid: 303, processFingerprint: 'old-start' }));
  let release!: () => void, childStarted!: () => void, launches = 0;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { childStarted = resolve; });
  const fake = successfulFake(f.repoRoot);
  const run = (prefix: string): Promise<{ status: string; value?: unknown; reason?: unknown }> => {
    let n = 0;
    return runContinuous({ root: f.root, repoRoot: f.repoRoot, maxIntervals: 1 }, { ...deps({ uuid: () => `${prefix}-${++n}` }), spawnInterval: async (spec: any) => { launches++; childStarted(); await gate; return fake(spec); } }).then((value: unknown) => ({ status: 'fulfilled', value }), (reason: unknown) => ({ status: 'rejected', reason }));
  };
  const a = run('a'), b = run('b');
  await started;
  const loser = await Promise.race([a, b]);
  assert.equal(loser.status, 'rejected');
  assert.equal(launches, 1);
  release();
  const both = await Promise.all([a, b]);
  assert.equal(both.filter(x => x.status === 'fulfilled').length, 1);
});

test('completed receipt crash recovery preserves its next action without replaying it', async () => {
  const f = await fixture();
  await mkdir(resolve(f.root, 'intervals/interval-000001'), { recursive: true });
  await writeFile(resolve(f.root, 'state.json'), JSON.stringify({ status: 'active', intervalSequence: 1, currentIntervalId: 'interval-000001', nextAction: 'obsolete task' }));
  await writeFile(resolve(f.root, 'intervals/interval-000001/receipt.json'), JSON.stringify({ status: 'completed', result: { summary: 'completed once', nextAction: 'new art hypothesis' } }));
  let launches = 0;
  const fake = successfulFake(f.repoRoot);
  await runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'resume', maxIntervals: 1 }, { ...deps(), spawnInterval: async (spec: any) => {
    const state = JSON.parse(await readFile(resolve(f.root, 'state.json'), 'utf8'));
    assert.equal(state.nextAction, 'new art hypothesis');
    assert.equal(state.currentIntervalId, 'interval-000002');
    launches++;
    return fake(spec);
  } });
  assert.equal(launches, 1);
});

test('crash recovery after the bounded non-improvement receipt pauses without launching a fourth child', async () => {
  const f = await fixture(); await cavePolicy(f.repoRoot, { maxConsecutiveUnimproved: 3 });
  for (let number = 1; number <= 3; number += 1) {
    await mkdir(resolve(f.root, `intervals/interval-00000${number}`), { recursive: true });
    await writeFile(resolve(f.root, `intervals/interval-00000${number}/receipt.json`), JSON.stringify({ status: 'completed', policyId: 'test-cave', artIntervalNumber: number, result: { controllerOutcome: 'completed', artOutcome: 'unknown', summary: 'no gain', nextAction: 'different hypothesis' } }));
  }
  await writeFile(resolve(f.root, 'state.json'), JSON.stringify({ status: 'active', intervalSequence: 3, currentIntervalId: 'interval-000003', nextAction: 'obsolete' }));
  let launches = 0;
  const state = await runContinuous({ root: f.root, repoRoot: f.repoRoot, mode: 'resume' }, { ...deps(), spawnInterval: async () => { launches += 1; throw Error('must not launch'); } });
  assert.equal(launches, 0);
  assert.equal(state.status, 'waiting');
  assert.equal(state.lastOperation, 'policy-unimproved-limit');
  assert.equal(state.currentIntervalId, null);
});

test('fresh stop during startup wins before the first expensive child', async () => {
  const f = await fixture();
  await mkdir(f.root, { recursive: true });
  await writeFile(resolve(f.root, 'stop-request.json'), JSON.stringify({ targetSessionId: null, requestedAt: '2030-01-02T00:00:00Z', reason: 'stop during startup' }));
  let launches = 0;
  const result = await runContinuous({ root: f.root, repoRoot: f.repoRoot, maxIntervals: 1 }, { ...deps({ now: () => new Date('2030-01-01T00:00:00Z') }), spawnInterval: async () => { launches++; throw Error('must not launch'); } });
  assert.equal(result.lastOperation, 'graceful-stop');
  assert.equal(launches, 0);
});
