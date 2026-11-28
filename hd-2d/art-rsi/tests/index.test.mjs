import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const indexModule = new URL('../scripts/build-index.mjs', import.meta.url);
const reportScript = new URL('../scripts/build-report.py', import.meta.url);
const indexScript = new URL('../scripts/build-index.mjs', import.meta.url);
const { buildIndex } = await import(indexModule);
const exec = promisify(execFile);
const jwrite = (file, value) => writeFile(file, `${JSON.stringify(value)}\n`);

async function run(root, id, { run = {}, plan = {}, review, state, images = [] } = {}) {
  const dir = path.join(root, 'runs', id);
  await mkdir(dir, { recursive: true });
  await jwrite(path.join(dir, 'run.json'), { runId: id, generationSummaryJa: `${id} <試行>`, ...run });
  await jwrite(path.join(dir, 'plan.json'), { question: `${id} question`, ...plan });
  if (review) await jwrite(path.join(dir, 'parent-review.json'), review);
  if (state) await jwrite(path.join(dir, 'state.json'), state);
  for (const image of images) { const file = path.join(dir, image); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, 'png'); }
  return dir;
}

test('index is newest-first, uses legacy v2 and candidate thumbnails, and escapes evidence text', async t => {
  const art = await mkdtemp(path.join(os.tmpdir(), 'art-index-')); t.after(() => rm(art, { recursive: true, force: true })); await mkdir(path.join(art, 'runs'));
  await run(art, 'loop-2', { review: { candidate_decision: 'adopt', adopted: 'loop-2-candidate', reason: 'safe' }, state: { operational_state: 'complete' }, images: ['candidate/villager.png'] });
  await run(art, 'loop-10', { review: { candidate_decision: 'defer', adopted: 'older & <selected>', reason: 'reason <not markup>' }, state: { operational_state: 'complete' }, images: ['candidate/villager.png', 'candidate/hero.png', 'candidate/red-dragon.png'] });
  await run(art, 'loop-01', { review: { candidate_decision: 'adopt', adopted: 'v2', reason: 'legacy' }, state: { operational_state: 'complete' }, images: ['v2/villager.png', 'v2/hero.png', 'v2/red-dragon.png'] });
  await buildIndex({ artRoot: art }); const html = await readFile(path.join(art, 'index.html'), 'utf8');
  assert.ok(html.indexOf('loop-10') < html.indexOf('loop-2'));
  assert.ok(html.indexOf('loop-2') < html.indexOf('loop-01'));
  assert.match(html, /runs\/loop-01\/v2\/villager\.png/);
  assert.match(html, /runs\/loop-10\/candidate\/red-dragon\.png/);
  assert.match(html, /older &amp; &lt;selected&gt;/);
  assert.doesNotMatch(html, /reason <not markup>/);
  assert.match(html, /採用保留/);
});

test('index keeps an in-progress run visible without inventing missing evidence', async t => {
  const art = await mkdtemp(path.join(os.tmpdir(), 'art-index-')); t.after(() => rm(art, { recursive: true, force: true })); await mkdir(path.join(art, 'runs'));
  await run(art, 'loop-04', { run: { generationSummaryJa: '候補を生成中' }, state: { operational_state: 'active' }, images: ['candidate/villager.png'] });
  await buildIndex({ artRoot: art }); const html = await readFile(path.join(art, 'index.html'), 'utf8');
  assert.match(html, /進行中（active）/);
  assert.match(html, /画像なし/);
  assert.match(html, /採用対象: 記録なし/);
  assert.match(html, /runs\/loop-04\/candidate\/villager\.png/);
});

test('per-run report refreshes the index next to its supplied run root', async t => {
  const art = await mkdtemp(path.join(os.tmpdir(), 'art-report-index-')); t.after(() => rm(art, { recursive: true, force: true }));
  const scripts = path.join(art, 'scripts'); const root = path.join(art, 'runs/loop-01'); await mkdir(scripts, { recursive: true });
  const { copyFile } = await import('node:fs/promises'); await copyFile(reportScript, path.join(scripts, 'build-report.py')); await copyFile(indexScript, path.join(scripts, 'build-index.mjs'));
  const cases = ['villager', 'hero', 'red-dragon'].map(id => ({ id, overallPreferred: 'A', candidates: { A: { scores: {} }, B: { scores: {} } } }));
  await run(art, 'loop-01', { review: { candidate_decision: 'defer', reason: 'test', adopted: 'none' }, state: { operational_state: 'complete' } });
  await mkdir(path.join(root, 'review'), { recursive: true });
  await jwrite(path.join(root, 'evaluation-blind.json'), { cases }); await jwrite(path.join(root, 'review/blind-map.json'), {});
  const generated = await exec('python3', [path.join(scripts, 'build-report.py'), '--run-root', root]);
  assert.match(generated.stdout, new RegExp(art.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(await readFile(path.join(art, 'index.html'), 'utf8'), /loop-01/);
});
