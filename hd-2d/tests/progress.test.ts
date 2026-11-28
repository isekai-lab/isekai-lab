import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
// @ts-ignore -- Node executes project ESM directly.
import { buildProgress } from '../scripts/build-progress.mjs';
const testDir = dirname(fileURLToPath(import.meta.url));

async function fixture() {
  const repo = await mkdtemp(resolve(tmpdir(), 'hd2d-progress-'));
  const iterations = resolve(repo, 'hd-2d/iterations');
  const result = resolve(repo, 'hd-2d/results/2026-01-01/interval-000003');
  const continuous = resolve(repo, '.local/hd2d-continuous');
  await mkdir(resolve(iterations, 'cycles/interval-000003/events'), { recursive: true });
  await mkdir(resolve(result, 'baseline'), { recursive: true }); await mkdir(resolve(result, 'candidate'), { recursive: true });
  await mkdir(resolve(continuous, 'intervals/interval-000003'), { recursive: true });
  const captures = (id: string) => ['town', 'forest', 'cave'].flatMap(mapId => ['landscape', 'portrait'].map(orientation => ({ mapId, orientation, image: `${mapId}-${orientation}.png`, contentId: id })));
  for (const folder of ['baseline', 'candidate']) for (const capture of captures(folder)) await writeFile(resolve(result, folder, capture.image), 'png');
  await writeFile(resolve(result, 'baseline/manifest.json'), JSON.stringify({ captures: captures('base') }));
  await writeFile(resolve(result, 'candidate/manifest.json'), JSON.stringify({ captures: captures('candidate') }));
  await writeFile(resolve(result, 'plan.json'), JSON.stringify({ question: '<script>x</script>', evaluationBasis: 'basis-new', nextAction: 'capture' }));
  await writeFile(resolve(iterations, 'state.json'), JSON.stringify({ cycleId: 'interval-000003', status: 'waiting', nextAction: 'approve review', events: [{ at: '2026-01-01T00:00:00Z', reason: 'blocked' }] }));
  await writeFile(resolve(continuous, 'state.json'), JSON.stringify({ status: 'waiting', updatedAt: '2026-01-01T00:01:00Z', reason: 'external payload denied' }));
  await writeFile(resolve(continuous, 'intervals/interval-000003/receipt.json'), JSON.stringify({ status: 'waiting', startedAt: '2026-01-01T00:01:00Z' }));
  await writeFile(resolve(continuous, 'intervals/interval-000003/result.json'), JSON.stringify({ controllerOutcome: 'waiting', artOutcome: 'unknown', summary: 'captures exist', nextAction: 'approve review', hardBlocker: 'external payload denied' }));
  await mkdir(resolve(repo, 'hd-2d/visual-loop'), { recursive: true });
  await writeFile(resolve(repo, 'target.png'), 'fixed'); await writeFile(resolve(repo, 'initial.html'), 'initial'); await writeFile(resolve(repo, 'initial.png'), 'initial-image');
  await writeFile(resolve(repo, 'hd-2d/visual-loop/cave-loop-policy.json'), JSON.stringify({ schemaVersion: 1, policyId: 'test-cave', target: { path: 'target.png', sha256: createHash('sha256').update('fixed').digest('hex') }, initialReport: 'initial.html', initialCapture: 'initial.png', firstIntervalSequence: 4, reviewEvery: 3, stagnationWindow: 3 }));
  return { repo, iterations, continuous, result };
}

test('progress renderer shows waiting captures safely and never treats a missing comparison as scored', async () => {
  const f = await fixture();
  await buildProgress({ repoRoot: f.repo, iterationsRoot: f.iterations, continuousRoot: f.continuous });
  const index = await readFile(resolve(f.iterations, 'index.html'), 'utf8');
  const report = await readFile(resolve(f.iterations, 'reports/interval-000003.html'), 'utf8');
  assert.match(index, /外側ランナー: <b>waiting/); assert.match(index, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.match(report, /unknown（待機）/); assert.match(report, /approve review/); assert.match(report, /未検証/);
  assert.match(report, /candidate\/cave-landscape\.png/);
  assert.match(index, /固定目標/); assert.match(index, /test-cave/); assert.match(index, /initial\.html/); assert.match(index, /開始時点/);
});

test('policy panel ignores a newer non-policy candidate and falls back to the initial capture', async () => {
  const f = await fixture();
  const newer = resolve(f.repo, 'hd-2d/results/2026-01-02/interval-000004');
  await mkdir(resolve(newer, 'candidate'), { recursive: true });
  await writeFile(resolve(newer, 'candidate/cave-landscape.png'), 'newer-non-policy');
  await writeFile(resolve(newer, 'candidate/manifest.json'), JSON.stringify({ finishedAt: '2026-01-02T00:00:00Z', captures: [{ mapId: 'cave', orientation: 'landscape', image: 'cave-landscape.png', contentId: 'abandoned' }] }));
  await mkdir(resolve(f.continuous, 'intervals/interval-000004'), { recursive: true });
  await writeFile(resolve(f.continuous, 'intervals/interval-000004/receipt.json'), JSON.stringify({ status: 'completed', startedAt: '2026-01-02T00:00:00Z', result: { controllerOutcome: 'completed' } }));
  await buildProgress({ repoRoot: f.repo, iterationsRoot: f.iterations, continuousRoot: f.continuous });
  const index = await readFile(resolve(f.iterations, 'index.html'), 'utf8');
  const policyOnly = index.split('<section><h2>サイクル一覧</h2>')[0];
  assert.match(policyOnly, /採用中の作業版（開始時点を維持）/);
  assert.doesNotMatch(policyOnly, /2026-01-02\/interval-000004\/candidate\/cave-landscape\.png/);
});

test('progress renderer excludes symlink images and writes only its injected output root', async () => {
  const f = await fixture();
  await rm(resolve(f.result, 'candidate/town-landscape.png'));
  await symlink('/etc/hosts', resolve(f.result, 'candidate/town-landscape.png'));
  const output = resolve(f.repo, 'derived');
  await buildProgress({ repoRoot: f.repo, iterationsRoot: f.iterations, continuousRoot: f.continuous, outputRoot: output });
  const index = await readFile(resolve(output, 'index.html'), 'utf8');
  assert.match(index, /candidate画像: 未記録/);
  await assert.rejects(() => readFile(resolve(f.iterations, 'index.html')));
});

test('empty active child result remains a newest unknown row', async () => {
  const f = await fixture();
  await mkdir(resolve(f.continuous, 'intervals/interval-000004'), { recursive: true });
  await writeFile(resolve(f.continuous, 'intervals/interval-000004/receipt.json'), JSON.stringify({ status: 'launched', startedAt: '2026-01-02T00:00:00Z' }));
  await writeFile(resolve(f.continuous, 'intervals/interval-000004/result.json'), '');
  await buildProgress({ repoRoot: f.repo, iterationsRoot: f.iterations, continuousRoot: f.continuous });
  const index = await readFile(resolve(f.iterations, 'index.html'), 'utf8');
  assert.ok(index.indexOf('reports/interval-000004.html') < index.indexOf('reports/interval-000003.html'));
  assert.match(index, /interval-000004[\s\S]*?unknown/);
});

test('default lifecycle hooks regenerate only the fixture repository progress page', async () => {
  const repo = await mkdtemp(resolve(tmpdir(), 'hd2d-progress-hook-'));
  const scripts = resolve(repo, 'hd-2d/scripts'); await mkdir(scripts, { recursive: true });
  for (const name of ['build-progress.mjs', 'continuous-policy.mjs', 'iteration.mjs', 'continuous-iterate.mjs']) await copyFile(resolve(testDir, '../scripts', name), resolve(scripts, name));
  const { start } = await import(pathToFileURL(resolve(scripts, 'iteration.mjs')).href);
  const plan = resolve(repo, 'plan.json');
  await writeFile(plan, JSON.stringify({ schemaVersion: 1, cycleId: 'hook-cycle', owner: 'test', question: 'new camera', baseline: 'base', evaluationBasis: 'basis', decisionRule: 'human', nextAction: 'capture' }));
  await start({ planFile: plan });
  const page = await readFile(resolve(repo, 'hd-2d/iterations/index.html'), 'utf8');
  assert.match(page, /hook-cycle/);
});

test('outer interval state hook regenerates a fixture page after a completed child', async () => {
  const repo = await mkdtemp(resolve(tmpdir(), 'hd2d-progress-continuous-'));
  const scripts = resolve(repo, 'hd-2d/scripts'); await mkdir(scripts, { recursive: true });
  for (const name of ['build-progress.mjs', 'continuous-policy.mjs', 'continuous-iterate.mjs']) await copyFile(resolve(testDir, '../scripts', name), resolve(scripts, name));
  const { runContinuous } = await import(pathToFileURL(resolve(scripts, 'continuous-iterate.mjs')).href);
  await runContinuous({ mode: 'run', maxIntervals: 1 }, {
    uuid: () => 'test-session', pid: process.pid, fingerprint: () => 'fixture', pidAlive: () => true, now: () => new Date(), sleep: async () => {},
    spawnInterval: async (spec: any) => { await spec.onSpawn(process.pid, 'fixture'); await writeFile(resolve(repo, 'fresh.json'), '{}'); await writeFile(spec.resultFile, JSON.stringify({ schemaVersion: 1, controllerOutcome: 'completed', artOutcome: 'unknown', summary: 'fresh interval', nextAction: 'review', freshEvidence: [{ path: 'fresh.json', summary: 'fresh' }], hardBlocker: null })); return { code: 0, signal: null }; },
  });
  const page = await readFile(resolve(repo, 'hd-2d/iterations/index.html'), 'utf8');
  assert.match(page, /interval-000001/); assert.match(page, /外側ランナー/);
});


test('a rejected policy candidate is labeled as rejected and does not replace the selected working image', async () => {
  const f = await fixture();
  await writeFile(resolve(f.continuous, 'state.json'), JSON.stringify({ status: 'waiting', intervalSequence: 4 }));
  await writeFile(resolve(f.continuous, 'intervals/interval-000003/receipt.json'), JSON.stringify({ status: 'completed', policyId: 'test-cave', artIntervalNumber: 1, result: { controllerOutcome: 'completed', artOutcome: 'rejected' } }));
  await buildProgress({ repoRoot: f.repo, iterationsRoot: f.iterations, continuousRoot: f.continuous });
  const index = await readFile(resolve(f.iterations, 'index.html'), 'utf8');
  const policyOnly = index.split('<section><h2>サイクル一覧</h2>')[0];
  assert.match(policyOnly, /自動実行は停止中です/);
  assert.match(policyOnly, /採用中の作業版（開始時点を維持）[\s\S]*?initial\.png/);
  assert.match(policyOnly, /最新の試行：interval-000003（不採用）[\s\S]*?candidate\/cave-landscape\.png/);
  await writeFile(resolve(f.continuous, 'intervals/interval-000003/receipt.json'), JSON.stringify({ status: 'launched', policyId: 'test-cave' }));
  await buildProgress({ repoRoot: f.repo, iterationsRoot: f.iterations, continuousRoot: f.continuous });
  const active = (await readFile(resolve(f.iterations, 'index.html'), 'utf8')).split('<section><h2>サイクル一覧</h2>')[0];
  assert.doesNotMatch(active, /candidate\/cave-landscape\.png/);
});
