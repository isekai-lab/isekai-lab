import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, relative, resolve, sep } from "node:path";
import { collectLiveStatus, renderLiveStatusPanel } from "./live-status.mjs";

const esc = (value) => String(value ?? "未記録").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const readJson = async (file) => JSON.parse(await readFile(file, "utf8"));
const maybeJson = async (file) => readJson(file).catch((error) => {
  if (error?.code === "ENOENT") return null;
  throw error;
});
const defaultDeps = {
  pid: process.pid, uuid: randomUUID,
  alive(pid) { try { process.kill(pid, 0); return true; } catch (error) { return error?.code === "EPERM"; } },
  fingerprint(pid) {
    const result = spawnSync("ps", ["-p", String(pid), "-o", "lstart="], { encoding: "utf8" });
    return result.status === 0 && result.stdout.trim() ? result.stdout.trim() : null;
  },
};
async function safeFile(root, file) {
  const rel = relative(root, file);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`)) return false;
  let cursor = root;
  for (const part of rel.split(sep)) {
    cursor = resolve(cursor, part);
    const info = await lstat(cursor).catch(() => null);
    if (!info || info.isSymbolicLink()) return false;
  }
  return (await lstat(file)).isFile();
}
const href = (from, to) => relative(from, to).split(sep).map(encodeURIComponent).join("/");
const publicText = (value, repoRoot) => String(value ?? "未記録").replaceAll(repoRoot, "[repository]").replace(/\/Users\/[^/\s]+/g, "[user]");
async function acquire(lock, deps) {
  try { await mkdir(lock); } catch (error) {
    if (error?.code !== "EEXIST") throw error;
    const old = await maybeJson(resolve(lock, "owner.json")).catch(() => null);
    if (!old) throw new Error("offline index owner metadata is still publishing; retry index rebuild");
    const actual = old?.pid && deps.alive(old.pid) ? deps.fingerprint(old.pid) : null;
    if (old && deps.alive(old.pid) && (actual === null || actual === old.startFingerprint)) throw new Error("offline index rebuild already has a live owner");
    const claim = `${lock}.recovery`;
    try { await mkdir(claim); } catch (claimError) {
      if (claimError?.code === "EEXIST") throw new Error("offline index stale-lock recovery is already claimed");
      throw claimError;
    }
    try {
      const current = await maybeJson(resolve(lock, "owner.json")).catch(() => null);
      if (!current || current.token !== old.token || current.pid !== old.pid) throw new Error("offline index owner changed during recovery");
      const stale = `${lock}.stale-${deps.uuid()}`;
      await rename(lock, stale); await rm(stale, { recursive: true, force: true });
    } finally { await rm(claim, { recursive: true, force: true }); }
    await mkdir(lock);
  }
  const startFingerprint = deps.fingerprint(deps.pid);
  if (!startFingerprint) { await rm(lock, { recursive: true, force: true }); throw new Error("cannot fingerprint index owner"); }
  const token = deps.uuid();
  await writeFile(resolve(lock, "owner.json"), `${JSON.stringify({ pid: deps.pid, startFingerprint, token })}\n`);
  return token;
}
function metricSignature(evaluation) {
  return (evaluation?.metrics || []).map((metric) => `${metric.name}:${metric.unit}:${metric.direction}`).sort().join("|") || "qualitative-only";
}
function groupKey(row) {
  return `${row.basisId}\u0000${row.trainingSetId}\u0000${row.metricSignature}`;
}
function metricSummary(metrics) {
  if (!metrics?.length) return "定性的評価のみ";
  return metrics.map((metric) => `${metric.name}: ${metric.value === null ? "欠測" : metric.value} ${metric.unit} (${metric.direction})`).join(" / ");
}
function bestSummary(rows) {
  const metrics = new Map();
  for (const row of rows) for (const metric of row.evaluation?.metrics || []) {
    if (metric.value === null || typeof metric.value !== "number") continue;
    const key = `${metric.name}\u0000${metric.unit}\u0000${metric.direction}`, prior = metrics.get(key);
    if (!prior || (metric.direction === "min" ? metric.value < prior.value : metric.value > prior.value)) metrics.set(key, { ...metric, id: row.id });
  }
  if (!metrics.size) return "数値bestなし（定性的評価は順位化しません）";
  return [...metrics.values()].map((metric) => `${esc(metric.name)}: <strong>${esc(metric.value)}</strong> ${esc(metric.unit)} (${esc(metric.direction)}, ${esc(metric.id)})`).join(" / ");
}
async function linksFor(row, repoRoot, out) {
  const images = [];
  for (const path of row.images || []) {
    const file = resolve(repoRoot, path);
    if (await safeFile(repoRoot, file)) images.push(`<a href="${esc(href(out, file))}"><img loading="lazy" src="${esc(href(out, file))}" alt="${esc(row.id)} の実画像"></a>`);
  }
  const evidence = [];
  for (const path of row.references || []) {
    const file = resolve(repoRoot, path);
    if (await safeFile(repoRoot, file)) evidence.push(`<a href="${esc(href(out, file))}">${esc(basename(path))}</a>`);
  }
  return { images: images.join("") || "画像なし", evidence: evidence.join(" / ") || "証拠リンクなし" };
}
export async function rebuildProgress({ repoRoot, opsRoot, deps: injected = {} }) {
  const deps = { ...defaultDeps, ...injected };
  const out = resolve(repoRoot, "hd-2d/character-lab/work/nn-render");
  const research = resolve(out, "research"), lock = resolve(opsRoot, "progress-index.lock");
  await mkdir(out, { recursive: true }); await mkdir(opsRoot, { recursive: true });
  const token = await acquire(lock, deps);
  try {
    const rows = [], state = await maybeJson(resolve(opsRoot, "state.json"));
    const live = await collectLiveStatus({ repoRoot, opsRoot }, { now: deps.now });
    const seeds = await maybeJson(resolve(research, "seed-records.json")) || [];
    for (const seed of seeds) rows.push({
      id: seed.id, ordinal: 0, seed: true, status: "履歴seed（cadence外）", researchOutcome: "historical",
      adoption: seed.adoption || "unknown", basisId: seed.basisId || "unknown", trainingSetId: seed.trainingSetId || "legacy",
      metricSignature: "qualitative-only", evaluation: null, images: seed.images || [],
      references: [seed.reportPath, seed.evaluationPath].filter(Boolean), summary: seed.summary,
    });
    const entries = await readdir(resolve(opsRoot, "intervals"), { withFileTypes: true }).catch((error) => error?.code === "ENOENT" ? [] : Promise.reject(error));
    for (const entry of entries.filter((item) => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
      const receipt = await maybeJson(resolve(opsRoot, "intervals", entry.name, "receipt.json"));
      const result = receipt?.result, evaluation = receipt?.evaluation || result?.evaluation
        || (result?.evaluationPath ? await maybeJson(resolve(repoRoot, result.evaluationPath)).catch(() => null) : null);
      const pinned = [`hd-2d/character-lab/work/nn-render/research/cycles/${entry.name}/plan.json`, `hd-2d/character-lab/work/nn-render/research/cycles/${entry.name}/evaluation.json`, `hd-2d/character-lab/work/nn-render/research/cycles/${entry.name}/loop-review.json`, `hd-2d/character-lab/work/nn-render/research/cycles/${entry.name}/index.html`];
      const references = [result?.reportPath, result?.planPath, result?.evaluationPath, result?.reviewPath, ...(result ? [] : pinned)].filter(Boolean);
      rows.push({
        id: entry.name, ordinal: receipt?.completedOrdinal || Number.MAX_SAFE_INTEGER, seed: false,
        status: receipt?.status || "receipt不明", researchOutcome: result?.researchOutcome || "unknown",
        adoption: evaluation?.adoption || "unknown", basisId: evaluation?.basisId || "unknown",
        trainingSetId: evaluation?.trainingSetId || "unknown", metricSignature: metricSignature(evaluation),
        evaluation, images: evaluation?.images || [], references, summary: result?.summary || receipt?.prelaunchError || receipt?.validationError || receipt?.execution?.error || "結果未確定",
        startedAt: receipt?.startedAt, finishedAt: receipt?.finishedAt,
        cadence: receipt?.completedOrdinal ? `#${receipt.completedOrdinal} / reviewDue=${result?.review?.reviewDue ?? receipt?.context?.reviewDue ?? "?"} / stagnation=${result?.review?.stagnation ?? "未確定"} / researchRequired=${result?.researchRequired ?? "未確定"}` : "cadence外/未確定",
        reason: receipt?.prelaunchError || receipt?.validationError || receipt?.execution?.error || result?.hardBlocker || "",
      });
    }
    const groups = new Map();
    for (const row of rows) { const key = groupKey(row); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(row); }
    const sections = [];
    const orderedGroups = [...groups.values()];
    for (const groupRows of orderedGroups) groupRows.sort((a, b) => Number(a.seed) - Number(b.seed) || b.id.localeCompare(a.id));
    orderedGroups.sort((a, b) => Number(a[0].seed) - Number(b[0].seed) || b[0].id.localeCompare(a[0].id));
    for (const groupRows of orderedGroups) {
      const latest = groupRows[0], body = [];
      for (const row of groupRows) {
        const links = await linksFor(row, repoRoot, out);
        body.push(`<tr><th>${esc(row.id)}</th><td>${esc(row.status)}<br>${esc(row.cadence || "履歴seed")}</td><td>${esc(row.researchOutcome)} / ${esc(row.adoption)}</td><td>${esc(metricSummary(row.evaluation?.metrics))}</td><td>${links.images}</td><td>${links.evidence}${!row.evaluation && !row.seed ? "<br><em>未検証の固定候補リンク</em>" : ""}</td><td>${esc(publicText(row.summary, repoRoot))}${row.reason ? `<br><strong>理由:</strong> ${esc(publicText(row.reason, repoRoot))}` : ""}<br><time datetime="${esc(row.finishedAt || row.startedAt || "")}">${esc(row.finishedAt || row.startedAt || "時刻未記録")}</time></td></tr>`);
      }
      sections.push(`<section><h2>比較可能グループ</h2><p>basis: <code>${esc(latest.basisId)}</code> / training set: <code>${esc(latest.trainingSetId)}</code> / 指標定義: <code>${esc(latest.metricSignature)}</code></p><p>最新: <strong>${esc(latest.id)}</strong> / comparable numeric best: ${bestSummary(groupRows)}</p><div class="scroll"><table><thead><tr><th>cycle</th><th>運用</th><th>研究 / 採否</th><th>測定</th><th>実画像</th><th>証拠</th><th>要約 / 時刻</th></tr></thead><tbody>${body.join("")}</tbody></table></div></section>`);
    }
    const livePanel = renderLiveStatusPanel(live, { linkForPath: (path) => href(out, resolve(repoRoot, path)) });
    const page = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NN renderer 研究進捗</title>
<style>body{font:15px system-ui;margin:clamp(12px,3vw,32px);color:#222;line-height:1.55}code{overflow-wrap:anywhere}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;min-width:900px;margin-bottom:2rem}td,th{padding:.55rem;border:1px solid #aaa;text-align:left;vertical-align:top}img{width:min(180px,40vw);max-height:140px;object-fit:contain;background:#eee}a{margin-right:.45rem}section{border-top:2px solid #555;margin-top:2rem}.live-progress{border:2px solid #486;padding:1rem;background:#f4fffb}.live-progress dl{display:grid;grid-template-columns:max-content 1fr;gap:.25rem 1rem}.live-progress dt{font-weight:700}.live-progress dd{margin:0}.warning{color:#8a3000;font-weight:700}</style></head><body>
<h1>NN renderer 研究進捗</h1><p>運用状態: <strong>${esc(state?.status || "not-started")}</strong> / 品質・採否: 各行を参照。両者は別の判定です。</p>
${state?.indexWarning ? `<p class="warning">${esc(publicText(state.indexWarning, repoRoot))}</p>` : ""}
<p>次: ${esc(publicText(state?.nextAction, repoRoot))} / 制御状態の記録（開始・終了時）: <time datetime="${esc(state?.updatedAt || "")}">${esc(state?.updatedAt || "未記録")}</time></p>
${livePanel}
<p>basis・training set・指標名/単位/方向が一致する範囲だけを比較します。欠測(null)を0として扱いません。数値bestは美術bestや採用を意味しません。</p>
${sections.join("") || "<p>記録なし</p>"}
<script>for(const el of document.querySelectorAll('time[datetime]')){const d=new Date(el.dateTime);if(!Number.isNaN(d.valueOf()))el.textContent=new Intl.DateTimeFormat('ja-JP',{dateStyle:'medium',timeStyle:'medium',timeZone:'Asia/Tokyo'}).format(d)}</script>
</body></html>`;
    const target = resolve(out, "index.html"), temp = `${target}.${deps.pid}.${deps.uuid()}.tmp`;
    await writeFile(temp, page); await rename(temp, target);
    return { count: rows.length, groups: groups.size, path: "hd-2d/character-lab/work/nn-render/index.html" };
  } finally {
    const owner = await maybeJson(resolve(lock, "owner.json")).catch(() => null);
    if (owner?.token === token) await rm(lock, { recursive: true, force: true });
  }
}
