#!/usr/bin/env node
/** Build the offline art RSI run index from immutable run evidence. */
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptArtRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CASES = [
  ['villager', '村人'],
  ['hero', '勇者'],
  ['red-dragon', 'レッドドラゴン'],
];

const escapeHtml = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const escapeAttribute = escapeHtml;
const runNumber = id => Number((String(id).match(/\d+(?!.*\d)/) || ['-1'])[0]);
const compareRuns = (a, b) => runNumber(b.id) - runNumber(a.id) || b.id.localeCompare(a.id, undefined, { numeric: true });
async function exists(file) { try { await stat(file); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } }
async function json(file) { try { return JSON.parse(await readFile(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } }
const text = (...values) => values.find(value => typeof value === 'string' && value.trim())?.trim() || '';
const compact = value => String(value || '').replace(/\s+/g, ' ').trim();

function decisionLabel(value) {
  return ({ adopt: '採用', reject: '不採用', defer: '採用保留', unknown: '未確定' })[value] || '判定未記録';
}

function selectedVersion(id) { return id === 'loop-01' ? 'v2' : 'candidate'; }

async function readRun(artRoot, id) {
  const root = path.join(artRoot, 'runs', id);
  const [run, plan, review, state] = await Promise.all(['run.json', 'plan.json', 'parent-review.json', 'state.json'].map(file => json(path.join(root, file))));
  const version = selectedVersion(id);
  const images = await Promise.all(CASES.map(async ([key, label]) => {
    const relative = `${version}/${key}.png`;
    return { key, label, relative, available: await exists(path.join(root, relative)) };
  }));
  const status = state?.operational_state;
  const decision = review?.candidate_decision || run?.candidateDecision;
  return {
    id,
    report: await exists(path.join(root, 'report.html')),
    status,
    decision,
    hasReview: Boolean(review),
    adopted: text(review?.adopted),
    tried: compact(text(run?.generationSummaryJa, run?.revisionHypothesis, run?.objective, plan?.question, '記録なし')),
    images,
  };
}

function imageCell(run, image) {
  if (!image.available) return `<span class="missing">画像なし</span>`;
  const target = `runs/${encodeURIComponent(run.id)}/${image.relative}`;
  return `<a class="thumb" href="${escapeAttribute(target)}"><img src="${escapeAttribute(target)}" alt="${escapeAttribute(`${run.id} の${image.label}候補`)}" loading="lazy"></a>`;
}

function row(run) {
  const report = `runs/${encodeURIComponent(run.id)}/report.html`;
  const reportLink = run.report ? `<a href="${escapeAttribute(report)}">比較レポート</a>` : '<span class="missing">レポート未作成</span>';
  const result = run.status && run.status !== 'complete' ? `進行中（${run.status}）` : run.decision ? decisionLabel(run.decision) : run.hasReview ? '個別判定（比較レポート参照）' : '判定未記録';
  const adoption = run.adopted ? `採用対象: ${escapeHtml(run.adopted)}` : run.hasReview ? '採用対象: 比較レポート参照' : '採用対象: 記録なし';
  return `<tr><th scope="row"><code>${escapeHtml(run.id)}</code><br>${reportLink}</th><td>${escapeHtml(run.tried)}</td>${run.images.map(image => `<td>${imageCell(run, image)}</td>`).join('')}<td><strong>${escapeHtml(result)}</strong><br><span>${adoption}</span></td></tr>`;
}

export async function buildIndex({ artRoot = scriptArtRoot } = {}) {
  const runsRoot = path.join(artRoot, 'runs');
  const entries = await readdir(runsRoot, { withFileTypes: true });
  const ids = entries.filter(entry => entry.isDirectory()).map(entry => entry.name);
  const runs = (await Promise.all(ids.map(id => readRun(artRoot, id)))).sort(compareRuns);
  const body = runs.map(row).join('\n');
  const html = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>キャラクター美術の反復研究</title>
<style>
:root{color-scheme:dark}body{margin:0;background:#161a23;color:#eee8dc;font:16px/1.7 system-ui,sans-serif}main{max-width:1180px;margin:auto;padding:32px 20px}h1{font-size:28px}a{color:#b8dce8}section{border-top:1px solid #4b505b;padding-top:20px;margin-top:28px}.table-scroll{overflow-x:auto;border:1px solid #4b505b;border-radius:8px}table{border-collapse:collapse;width:100%;min-width:940px}th,td{border-bottom:1px solid #3e4450;padding:12px;vertical-align:top;text-align:left}thead th{background:#232833;white-space:nowrap}tbody tr:last-child>*{border-bottom:0}code{white-space:nowrap}.thumb{display:block;width:112px;height:112px;background:#232833}.thumb img{display:block;width:100%;height:100%;object-fit:contain;image-rendering:auto}.missing{color:#c9b78e}.scroll-hint{display:none;color:#c9b78e}@media(max-width:600px){main{padding:20px 12px}h1{font-size:24px}.table-scroll{margin-inline:-2px}.scroll-hint{display:block}}
</style></head><body><main>
<h1>キャラクター美術の反復研究</h1>
<p><a href="iterations/SCORECARD.md">スコアカード</a> · <a href="iterations/README.md">継続CLIの手順</a> · <a href="../../docs/character-art-rsi-2026-11.md">研究の進め方と今後の計画</a></p>
<p>PIXEL路線の記録です。最新の試作を上から表示します。サムネイルは各周の比較候補です。採用状況は結果欄で候補とは分けて確認できます。画像・評価が未作成の場合は未記録として表示します。</p>
<section><h2>何を反復したか</h2><p class="scroll-hint">表は横にスクロールできます。</p><div class="table-scroll" tabindex="0" aria-label="反復run一覧（横にスクロールできます）"><table><thead><tr><th>run / 記録</th><th>試したこと</th><th>村人候補</th><th>勇者候補</th><th>レッドドラゴン候補</th><th>結果 / 採用対象</th></tr></thead><tbody>
${body}
</tbody></table></div></section>
<section><h2>再利用する制作手順</h2><p>目・髪なしの共通素体 → 顔・髪・衣装の描き分け → 人物の仕草。大型モンスターは構造を独立させ、人間と輪郭・影色・明暗・ハイライトの語彙を共有します。</p><p><a href="skills/character-art/SKILL.md">制作skill</a> · <a href="skills/character-art-judge/SKILL.md">評価skill</a> · <a href="references/artist-methods.json">参考にした作者の制作解説</a></p><p>各周の採点はエージェントの主観です。少数の作例から、安定した再現性やOctopathを超えたことを実証したとは扱いません。原画像・プロンプト・固定した基準・盲検評価・親の判断を各runへ保存しています。</p></section>
</main></body></html>\n`;
  await mkdir(artRoot, { recursive: true });
  await writeFile(path.join(artRoot, 'index.html'), html, 'utf8');
  return { runs: runs.map(run => run.id), output: path.join(artRoot, 'index.html') };
}

if (process.argv[1] && path.basename(process.argv[1]) === 'build-index.mjs') {
  const args = process.argv.slice(2);
  const artRootIndex = args.indexOf('--art-root');
  if (artRootIndex >= 0 && !args[artRootIndex + 1]) throw new Error('build-index: --art-root requires a path');
  const artRoot = artRootIndex >= 0 ? path.resolve(args[artRootIndex + 1]) : scriptArtRoot;
  buildIndex({ artRoot }).then(result => console.log(JSON.stringify(result, null, 2))).catch(error => { console.error(`build-index: ${error.message}`); process.exitCode = 1; });
}
