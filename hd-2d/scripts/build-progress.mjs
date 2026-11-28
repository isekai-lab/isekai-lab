import { lstat, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { policyIntervalContext, readContinuousPolicy } from "./continuous-policy.mjs";

const REPO = resolve(import.meta.dirname, "../..");
const esc = (value) => String(value ?? "未記録").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const json = async (file) => JSON.parse(await readFile(file, "utf8"));
// codex may create an empty output-last-message result while its child is active.
const maybe = async (file) => {
  try { const raw = await readFile(file, "utf8"); return raw.trim() ? JSON.parse(raw) : null; }
  catch (error) { if (error?.code === "ENOENT") return null; throw error; }
};
const stamp = (value) => typeof value === "string" ? value : "未記録";
const css = `<style>:root{color-scheme:dark}body{margin:0;background:#161a23;color:#eee8dc;font:16px/1.7 system-ui,sans-serif}main{max-width:1180px;margin:auto;padding:32px 20px}h1{font-size:28px}h2{font-size:21px}a{color:#b8dce8}section{border-top:1px solid #4b505b;padding-top:20px;margin-top:28px}.state{padding:12px;border-left:4px solid #c9b78e;background:#232833}.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.detail-grid{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}.pair{display:grid;grid-template-columns:1fr 1fr;gap:10px}.card{background:#232833;padding:10px;border-radius:8px}.thumb,img{display:block;width:100%;background:#111923}.thumb{aspect-ratio:16/9;object-fit:contain}.detail-grid .thumb{aspect-ratio:auto;max-height:480px;object-fit:contain}.missing{min-height:5em;display:grid;place-items:center;color:#c9b78e}.meta{font-size:13px;color:#c9d0dc}.table-scroll{overflow-x:auto;border:1px solid #4b505b;border-radius:8px}table{border-collapse:collapse;width:100%;min-width:850px}th,td{border-bottom:1px solid #3e4450;padding:10px;vertical-align:top;text-align:left}thead th{background:#232833}code{overflow-wrap:anywhere}.scroll-hint{display:none;color:#c9b78e}@media(max-width:650px){main{padding:20px 12px}.detail-grid,.pair,.policy-cards{grid-template-columns:1fr}.scroll-hint{display:block}h1{font-size:24px}}</style>`;

async function regularInside(root, file) {
  const absolute = resolve(file), rel = relative(root, absolute);
  if (!rel || rel.startsWith(`..${sep}`) || rel === "..") return false;
  let at = root;
  for (const piece of rel.split(sep)) { at = resolve(at, piece); const info = await lstat(at).catch(() => null); if (!info || info.isSymbolicLink()) return false; }
  return (await lstat(absolute)).isFile();
}
async function linkFor(repo, output, file) {
  if (!(await regularInside(repo, file))) return null;
  return relative(output, file).split(sep).join("/").split("/").map(encodeURIComponent).join("/");
}
async function atomic(file, text) { const temp = `${file}.${process.pid}.tmp`; await writeFile(temp, text); await rename(temp, file); }
function verdict(decision, state, receipt) {
  const value = decision?.verdict || decision?.measurement?.judgment;
  if (["adopt", "reject", "defer"].includes(value)) return ({ adopt: "採用", reject: "不採用", defer: "保留" })[value];
  if (receipt?.result?.artOutcome === "rejected") return "不採用";
  if (state?.status === "waiting" || receipt?.status === "waiting") return "unknown（待機）";
  return "unknown";
}
function findCapture(manifest, mapId, orientation) { return manifest?.captures?.find((c) => c.mapId === mapId && c.orientation === orientation) ?? null; }
function evidenceLinks(item, output, repo) {
  return Promise.all((item.evidence ?? []).map(async (e) => { const file = resolve(repo, e.path); const href = await linkFor(repo, output, file); return href ? `<a href="${esc(href)}">${esc(e.path)}</a>` : esc(e.path); }));
}
async function scanResults(results) {
  const dates = await readdir(results, { withFileTypes: true }).catch(() => []), found = [];
  for (const date of dates.filter((x) => x.isDirectory())) for (const dir of await readdir(resolve(results, date.name), { withFileTypes: true })) if (dir.isDirectory()) found.push({ id: dir.name, dir: resolve(results, date.name, dir.name), date: date.name });
  return found;
}
async function collect({ repo, iterations, results, continuous }) {
  const state = await maybe(resolve(iterations, "state.json"));
  const outerState = await maybe(resolve(continuous, "state.json"));
  const records = new Map();
  for (const result of await scanResults(results)) records.set(result.id, { ...result });
  const cycles = await readdir(resolve(iterations, "cycles"), { withFileTypes: true }).catch(() => []);
  for (const cycle of cycles.filter((x) => x.isDirectory())) {
    const id = cycle.name, dir = resolve(iterations, "cycles", id), old = records.get(id) ?? { id, dir: null, date: "" };
    records.set(id, { ...old, plan: await maybe(resolve(dir, "plan.json")), decision: await maybe(resolve(dir, "decision.json")), events: await readdir(resolve(dir, "events")).then(async (xs) => Promise.all(xs.filter((x) => x.endsWith(".json")).map((x) => maybe(resolve(dir, "events", x))))).catch(() => []) });
  }
  const intervals = await readdir(resolve(continuous, "intervals"), { withFileTypes: true }).catch(() => []);
  for (const interval of intervals.filter((x) => x.isDirectory())) {
    const id = interval.name, old = records.get(id) ?? { id, dir: null, date: "" }, dir = resolve(continuous, "intervals", id);
    records.set(id, { ...old, receipt: await maybe(resolve(dir, "receipt.json")), result: await maybe(resolve(dir, "result.json")) });
  }
  for (const item of records.values()) if (item.dir) {
    item.plan ??= await maybe(resolve(item.dir, "plan.json"));
    item.comparison = await maybe(resolve(item.dir, "comparison.json"));
    item.baseline = await maybe(resolve(item.dir, "baseline", "manifest.json")) ?? await maybe(resolve(item.dir, "baseline-recapture", "manifest.json"));
    item.candidate = await maybe(resolve(item.dir, "candidate", "manifest.json"));
  }
  for (const item of records.values()) item.updated = item.decision?.completedAt ?? item.result?.finishedAt ?? item.receipt?.finishedAt ?? item.receipt?.startedAt ?? item.candidate?.finishedAt ?? item.baseline?.finishedAt ?? item.plan?.startedAt ?? "";
  const policy = await readContinuousPolicy(repo);
  const receiptRecords = await Promise.all(intervals.filter((x) => x.isDirectory()).map(async (interval) => ({ id: interval.name, receipt: await maybe(resolve(continuous, "intervals", interval.name, "receipt.json")) })));
  const sequence = (outerState?.intervalSequence ?? 0) + 1;
  const policyStatus = policy && sequence >= policy.firstIntervalSequence ? policyIntervalContext({ policy, receipts: receiptRecords, sequence, nextAction: outerState?.nextAction }) : null;
  return { state, outerState, policy, policyStatus, items: [...records.values()].sort((a, b) => String(b.updated).localeCompare(String(a.updated))) };
}
async function image(item, manifest, kind, mapId, orientation, output, repo) {
  const capture = findCapture(manifest, mapId, orientation);
  if (!capture || !item.dir) return `<div class="missing">${esc(kind)}画像: 未記録</div>`;
  const file = resolve(item.dir, kind === "baseline" && !(await maybe(resolve(item.dir, "baseline", "manifest.json"))) ? "baseline-recapture" : kind, capture.image);
  const href = await linkFor(repo, output, file);
  return href ? `<a href="${esc(href)}"><img class="thumb" src="${esc(href)}" alt="${esc(`${item.id} ${kind} ${mapId} ${orientation}`)}" loading="lazy"></a>` : `<div class="missing">${esc(kind)}画像: 未記録</div>`;
}
function statusText(item, state) { return state?.cycleId === item.id ? state.status : item.decision ? "finished" : item.result?.controllerOutcome ?? item.receipt?.status ?? "recorded"; }
async function policyPanel({ policy, policyStatus, items, repo, output, outerState }) {
  if (!policy) return "";
  const target = await linkFor(repo, output, resolve(repo, policy.target.path));
  const initial = await linkFor(repo, output, resolve(repo, policy.initialCapture ?? ""));
  const initialReport = await linkFor(repo, output, resolve(repo, policy.initialReport));
  const latest = items.find((item) => item.receipt?.status === "completed" && item.receipt?.policyId === policy.policyId && findCapture(item.candidate, "cave", "landscape") && item.dir);
  const latestCapture = latest && findCapture(latest.candidate, "cave", "landscape");
  const latestLink = latestCapture ? await linkFor(repo, output, resolve(latest.dir, "candidate", latestCapture.image)) : null;
  const selected = items.find((item) => item.receipt?.status === "completed" && item.receipt?.policyId === policy.policyId && item.decision?.verdict === "adopt" && findCapture(item.candidate, "cave", "landscape") && item.dir);
  const selectedCapture = selected && findCapture(selected.candidate, "cave", "landscape");
  const selectedLink = selectedCapture ? await linkFor(repo, output, resolve(selected.dir, "candidate", selectedCapture.image)) : initial;
  const selectedLabel = selected ? `採用中の作業版：${selected.id}` : "採用中の作業版（開始時点を維持）";
  const latestLabel = latest ? `最新の試行：${latest.id}（${verdict(latest.decision, null, latest.receipt)}）` : "新しい試行画像は未記録";
  const audit = typeof policy.auditReport === "string" ? await linkFor(repo, output, resolve(repo, policy.auditReport)) : null;
  const paused = outerState?.status === "active" ? "" : `<p class=state><b>自動実行は停止中です。</b> 中断・失敗の記録を保全しています。再開はしていません。${audit ? ` <a href="${esc(audit)}">停止と悪化原因を見る</a>` : ""}</p>`;
  const imageCard = (label, href, alt) => `<article class="card"><b>${esc(label)}</b>${href ? `<a href="${esc(href)}"><img class="thumb" src="${esc(href)}" alt="${esc(alt)}" loading="lazy"></a>` : `<div class="missing">${esc(label)}: 未記録</div>`}</article>`;
  const status = policyStatus ? `次の試行番号: <b>${esc(policyStatus.artIntervalNumber)}回目</b> / 3回ごとの振り返り: <b>${esc(policyStatus.reviewDue ? "必要" : "不要")}</b> / 調査が必要: <b>${esc(policyStatus.researchRequired ? "はい" : "いいえ")}</b>` : "開始順序前または外側状態が未記録";
  return `<section><h2>固定目標と採用中の状態</h2>${paused}<p>方針 ID: <code>${esc(policy.policyId)}</code><br>固定目標: ${target ? `<a href="${esc(target)}">目標画像を開く</a>` : esc(policy.target.path)}<br>開始時点の記録: ${initialReport ? `<a href="${esc(initialReport)}">開始時点の比較を開く</a>` : esc(policy.initialReport)}<br>${status}</p><p>固定目標は比較用の元画像であり、実行時アセット・スコアではありません。不採用の試行画像は、採用中の作業版へ反映していません。初期の比較記録も保持しています。</p><div class="cards policy-cards">${imageCard("固定目標", target, "固定目標")}${imageCard(selectedLabel, selectedLink, "採用中の洞窟画像")}${imageCard(latestLabel, latestLink, latest ? `${latest.id} の試行画像：${verdict(latest.decision, null, latest.receipt)}` : "試行画像は未記録")}</div></section>`;
}
async function detail(item, { repo, output, state }) {
  const rows = [];
  for (const mapId of ["town", "forest", "cave"]) for (const orientation of ["landscape", "portrait"]) {
    const comparison = item.comparison?.cases?.find((c) => c.mapId === mapId && c.orientation === orientation);
    const base = findCapture(item.baseline, mapId, orientation), candidate = findCapture(item.candidate, mapId, orientation);
    const verified = comparison && comparison.beforeContentId === base?.contentId && comparison.afterContentId === candidate?.contentId;
    rows.push(`<article class="card"><h3>${esc(mapId)} / ${esc(orientation)}</h3><div class="pair"><div><b>baseline</b>${await image(item, item.baseline, "baseline", mapId, orientation, output, repo)}</div><div><b>candidate</b>${await image(item, item.candidate, "candidate", mapId, orientation, output, repo)}</div></div><p class="meta">content ID: ${esc(base?.contentId ?? "未記録")} → ${esc(candidate?.contentId ?? "未記録")}<br>score / delta: ${esc(verified ? `${comparison.before} → ${comparison.after} / ${comparison.delta}` : "未検証（capture ID と comparison が一致しない、または未記録）")}</p></article>`);
  }
  const evidence = await evidenceLinks(item.decision ?? { evidence: ["research.json", "plan.json", "handoff.json"].map((path) => ({ path: item.dir ? relative(repo, resolve(item.dir, path)).split(sep).join("/") : path })) }, output, repo);
  const events = item.events?.map((e) => e?.reason).filter(Boolean).at(-1);
  const basis = item.plan?.evaluationBasis ?? "未記録";
  const changed = item.baseline?.captures?.some((c) => item.candidate?.captures?.some((d) => c.mapId === d.mapId && c.orientation === d.orientation && c.contentId !== d.contentId)) ? "baseline と candidate は別 content ID（比較は basis 内に限定）" : "変更根拠は未記録または画像未作成";
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(item.id)} — 背景反復</title>${css}</head><body><main><p><a href="../index.html">← 反復一覧</a></p><h1>${esc(item.id)}</h1><p class="state">運用状態: <b>${esc(statusText(item, state))}</b> / 判定: <b>${esc(verdict(item.decision, state?.cycleId === item.id ? state : null, item.receipt))}</b></p><section><h2>問いと比較条件</h2><p>問い: ${esc(item.plan?.question ?? item.result?.summary ?? "未記録")}</p><p>basis: <code>${esc(basis)}</code></p><p><b>変更根拠の分離:</b> ${esc(changed)}</p></section><section><h2>6条件の baseline / candidate</h2><div class="cards detail-grid">${rows.join("")}</div></section><section><h2>判断と引継ぎ</h2><p>理由: ${esc(item.decision?.measurement?.rationale ?? item.result?.summary ?? "判定根拠は未記録")}</p><p>次: ${esc((state?.cycleId === item.id ? state?.nextAction : null) ?? item.decision?.nextAction ?? item.result?.nextAction ?? item.plan?.nextAction ?? "未記録")}</p><p>不確実性: ${esc(item.decision?.uncertainty ?? item.result?.hardBlocker ?? events ?? "未記録")}</p><p>証拠: ${evidence.length ? evidence.join(" / ") : "未記録"}</p></section></main></body></html>`;
}
export async function buildProgress(options = {}) {
  const repo = resolve(options.repoRoot ?? REPO), iterations = resolve(options.iterationsRoot ?? resolve(repo, "hd-2d/iterations")), results = resolve(options.resultsRoot ?? resolve(repo, "hd-2d/results")), continuous = resolve(options.continuousRoot ?? resolve(repo, ".local/hd2d-continuous")), output = resolve(options.outputRoot ?? iterations), reports = resolve(output, "reports"), lock = resolve(output, ".progress.lock");
  await mkdir(reports, { recursive: true });
  try { await mkdir(lock); } catch (error) {
    if (error?.code !== "EEXIST") throw error;
    const age = Date.now() - (await stat(lock)).mtimeMs;
    if (age < 10 * 60_000) { console.warn("hd2d:progress: another renderer is active; skipped derived output"); return { skipped: true, count: 0 }; }
    await rm(lock, { recursive: true, force: true }); await mkdir(lock);
  }
  try {
    const { state, outerState, policy, policyStatus, items } = await collect({ repo, iterations, results, continuous });
    for (const item of items) await atomic(resolve(reports, `${item.id}.html`), await detail(item, { repo, output: reports, state }));
    const cards = await Promise.all(items.map(async (item) => {
      const plannedMaps = Array.isArray(item.plan?.mapIds) ? [...new Set(item.plan.mapIds)].filter((map) => ["town", "forest", "cave"].includes(map)) : [];
      const mapIds = plannedMaps.length ? plannedMaps : ["town", "forest", "cave"];
      const thumbs = await Promise.all(mapIds.map(async (map) => `<div class="card"><b>${esc(map)}</b>${await image(item, item.candidate, "candidate", map, "landscape", output, repo)}</div>`));
      const reviewHref = typeof item.plan?.reviewPage === "string" ? await linkFor(repo, output, resolve(repo, item.plan.reviewPage)) : null;
      const href = reviewHref ?? `reports/${encodeURIComponent(item.id)}.html`;
      return `<tr><th><a href="${esc(href)}">${esc(item.id)}</a>${reviewHref ? "<br><span class=meta>制作比較を見る</span>" : ""}</th><td>${esc(statusText(item, state))}<br><b>${esc(verdict(item.decision, state?.cycleId === item.id ? state : null, item.receipt))}</b></td><td>${esc(item.plan?.question ?? item.result?.summary ?? "未記録")}</td><td><div class="cards">${thumbs.join("")}</div></td></tr>`;
    }));
    const last = state?.events?.at(-1);
    const page = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>HD-2D 背景反復の進捗</title>${css}</head><body><main><h1>HD-2D 背景反復の進捗</h1><p class="state">外側ランナー: <b>${esc(outerState?.status ?? "unknown")}</b> / 更新: ${esc(outerState?.updatedAt ?? "未記録")}<br>ブロッカー: ${esc(outerState?.reason ?? "なし")}<br>追跡中の美術サイクル: <b>${esc(state?.cycleId ?? "なし")} / ${esc(state?.status ?? "unknown")}</b></p>${await policyPanel({ policy, policyStatus, items, repo, output, outerState })}<p>判定は採用・不採用・保留・unknown を証拠どおりに表示します。画像欠損は成功として扱いません。異なる evaluation basis 間の優劣は比較しません。新しい順です。</p><section><h2>サイクル一覧</h2><p class="scroll-hint">表は横にスクロールできます。</p><div class="table-scroll"><table><thead><tr><th>cycle</th><th>状態 / 判定</th><th>問い・要約（basis は詳細）</th><th>候補（town / forest / cave）</th></tr></thead><tbody>${cards.join("") || "<tr><td colspan=4>記録なし</td></tr>"}</tbody></table></div></section></main></body></html>`;
    await atomic(resolve(output, "index.html"), page);
    return { count: items.length, output };
  } finally { await rm(lock, { recursive: true, force: true }); }
}
export async function regenerateProgress(options) { try { return await buildProgress(options); } catch (error) { console.warn(`hd2d:progress: ${error.message}`); return { error: error.message }; } }
if (import.meta.url === `file://${process.argv[1]}`) { const result = await buildProgress(); console.log(`Generated ${result.count} progress reports.`); }
