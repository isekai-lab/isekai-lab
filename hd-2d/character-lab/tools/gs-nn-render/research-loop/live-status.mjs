import { spawnSync } from "node:child_process";
import { open, lstat, readFile, readdir } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";

export const MAX_TAIL_BYTES = 64 * 1024;
const CYCLES = "hd-2d/character-lab/work/nn-render/research/cycles";
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const maybeJson = async (file) => {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (error) {
    if (error?.code === "ENOENT" || error instanceof SyntaxError) return null;
    throw error;
  }
};
const iso = (value) => value instanceof Date ? value.toISOString() : new Date(value).toISOString();
const publicText = (value, repoRoot) => String(value ?? "")
  .replaceAll(repoRoot, "[repository]")
  .replace(/\/Users\/[^/\s]+/g, "[user]")
  .replace(/\/(?:private\/)?(?:var|tmp)\/[^\s"']+/g, "[temporary-path]");

export async function tailText(file, maxBytes = MAX_TAIL_BYTES, injected = {}) {
  const fileOpen = injected.open || open;
  const handle = await fileOpen(file, "r");
  try {
    const info = await handle.stat();
    const bytes = Math.min(info.size, maxBytes);
    const buffer = Buffer.alloc(bytes);
    if (bytes) await handle.read(buffer, 0, bytes, info.size - bytes);
    return { text: buffer.toString("utf8"), bytesRead: bytes, truncated: info.size > bytes, size: info.size };
  } finally { await handle.close(); }
}

function defaultProcessIdentity(pid, expectedFingerprint) {
  if (!Number.isInteger(pid) || typeof expectedFingerprint !== "string") return "unknown";
  const result = spawnSync("ps", ["-p", String(pid), "-o", "lstart="], { encoding: "utf8" });
  if (result.error || typeof result.status !== "number") return "unknown";
  const actual = result.stdout?.trim();
  if (result.status !== 0 || !actual) return result.status === 1 ? "dead" : "unknown";
  return actual === expectedFingerprint ? "alive" : "dead";
}

function repoPath(repoRoot, file) {
  const rel = relative(repoRoot, file);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`)) return null;
  return rel.split(sep).join("/");
}
async function safeRegular(repoRoot, file) {
  const rel = repoPath(repoRoot, file);
  if (!rel) return false;
  let cursor = repoRoot;
  for (const part of rel.split("/")) {
    cursor = resolve(cursor, part);
    const info = await lstat(cursor).catch(() => null);
    if (!info || info.isSymbolicLink()) return false;
  }
  return (await lstat(file)).isFile();
}

function firstFinite(record, names) {
  for (const name of names) {
    const value = record?.[name];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return null;
}
function progressRecord(text) {
  const lines = text.split(/\r?\n/);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim();
    if (!line.startsWith("{")) continue;
    try {
      const record = JSON.parse(line);
      const step = firstFinite(record, ["step", "updates", "completed_steps", "completedSteps"]);
      if (step !== null) return {
        step,
        elapsedSeconds: firstFinite(record, ["elapsed_seconds", "elapsedSeconds", "elapsed"]),
        loss: firstFinite(record, ["loss", "train_loss", "trainLoss", "total_loss", "totalLoss"]),
      };
    } catch { /* a partial last line is expected while a trainer is writing */ }
  }
  return null;
}
function lastAgentMessage(text) {
  const lines = text.split(/\r?\n/);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim();
    if (!line.startsWith("{")) continue;
    try {
      const event = JSON.parse(line);
      const item = event.item;
      if (item?.type === "agent_message" && typeof item.text === "string") return item.text;
      if (event.type === "agent_message" && typeof event.text === "string") return event.text;
      if (typeof event.message === "string") return event.message;
    } catch { /* ignore malformed or partial event lines */ }
  }
  return null;
}
function totalFrom(value) {
  if (!object(value)) return null;
  const direct = firstFinite(value, ["maxUpdates", "max_updates", "maxSteps", "max_steps", "steps", "updates"]);
  if (direct !== null && direct >= 0) return direct;
  for (const key of ["budget", "fixedConditions", "training", "config"]) {
    const nested = totalFrom(value[key]);
    if (nested !== null) return nested;
  }
  return null;
}

async function newestTrainLog(cycleDir) {
  const logs = resolve(cycleDir, "logs");
  const entries = await readdir(logs, { withFileTypes: true }).catch((error) => error?.code === "ENOENT" ? [] : Promise.reject(error));
  const candidates = [];
  for (const entry of entries.slice(0, 512)) {
    if (!entry.isFile() || !/train.*\.log$|.*train\.log$/i.test(entry.name)) continue;
    const file = resolve(logs, entry.name), info = await lstat(file);
    candidates.push({ file, info });
  }
  return candidates.sort((left, right) => right.info.mtimeMs - left.info.mtimeMs)[0] || null;
}
async function newestConfig(cycleDir, maxEntries = 256, maxDepth = 4) {
  const found = [];
  let visited = 0;
  async function walk(directory, depth) {
    if (depth > maxDepth || visited >= maxEntries) return;
    const entries = await readdir(directory, { withFileTypes: true }).catch((error) => error?.code === "ENOENT" ? [] : Promise.reject(error));
    for (const entry of entries) {
      if (visited >= maxEntries) break;
      visited += 1;
      const file = resolve(directory, entry.name);
      if (entry.isDirectory()) await walk(file, depth + 1);
      else if (entry.isFile() && entry.name === "config.json") found.push({ file, info: await lstat(file) });
    }
  }
  await walk(cycleDir, 0);
  return found.sort((left, right) => right.info.mtimeMs - left.info.mtimeMs)[0] || null;
}

function stageFor(state, receipt, progress, total) {
  if (["waiting", "failed", "stopped"].includes(state?.status)) return state.status;
  if (receipt?.status === "completed") return "completed";
  if (state?.status === "active" && receipt?.status === "launched") {
    if (!progress) return "preparing";
    return total !== null && progress.step >= total ? "training-log-complete" : "processing-with-training-log";
  }
  return receipt?.status || state?.status || "not-started";
}

export async function collectLiveStatus({ repoRoot, opsRoot, staleAfterMs = 10 * 60_000 }, injected = {}) {
  const now = injected.now ? injected.now() : new Date();
  const processIdentity = injected.processIdentity || defaultProcessIdentity;
  const readTail = injected.tailText || tailText;
  const state = await maybeJson(resolve(opsRoot, "state.json"));
  const owner = await maybeJson(resolve(opsRoot, "owner.lock/owner.json"));
  const recordedIntervalId = state?.currentIntervalId || null;
  const intervalId = typeof recordedIntervalId === "string" && /^interval-\d{6}$/.test(recordedIntervalId) ? recordedIntervalId : null;
  const receipt = intervalId ? await maybeJson(resolve(opsRoot, "intervals", intervalId, "receipt.json")) : null;
  const cycleDir = intervalId ? resolve(repoRoot, CYCLES, intervalId) : null;
  const planFile = cycleDir ? resolve(cycleDir, "plan.json") : null;
  const plan = planFile ? await maybeJson(planFile) : null;
  const trainLog = cycleDir ? await newestTrainLog(cycleDir) : null;
  let progress = null, stepUpdatedAt = null, trainLogPath = null, trainTail = null;
  if (trainLog) {
    trainTail = await readTail(trainLog.file, MAX_TAIL_BYTES);
    progress = progressRecord(trainTail.text);
    stepUpdatedAt = iso(trainLog.info.mtimeMs);
    trainLogPath = repoPath(repoRoot, trainLog.file);
  }
  const eventFile = intervalId ? resolve(opsRoot, "intervals", intervalId, "events.jsonl") : null;
  const eventInfo = eventFile ? await lstat(eventFile).catch(() => null) : null;
  let lastRecordedMessage = null;
  if (eventInfo?.isFile()) lastRecordedMessage = lastAgentMessage((await readTail(eventFile, MAX_TAIL_BYTES)).text);
  const eventUpdatedAt = eventInfo?.isFile() ? iso(eventInfo.mtimeMs) : null;
  const activityTimes = [stepUpdatedAt, eventUpdatedAt].filter(Boolean).map(Date.parse);
  const lastActivityAt = activityTimes.length ? iso(Math.max(...activityTimes)) : null;
  const startupOrigin = receipt?.startedAt || state?.updatedAt || null;
  const stale = lastActivityAt
    ? now.getTime() - Date.parse(lastActivityAt) > staleAfterMs
    : state?.status === "active" && startupOrigin
      ? now.getTime() - Date.parse(startupOrigin) > staleAfterMs
      : false;
  const runnerProcess = owner ? processIdentity(owner.pid, owner.startFingerprint) : "unknown";
  const childProcess = receipt?.child ? processIdentity(receipt.child.pid, receipt.child.startFingerprint) : "unknown";
  const warnings = [];
  if (recordedIntervalId && !intervalId) warnings.push("記録された区間IDが不正なため、区間ファイルを参照していません。");
  if (state?.status === "active" && runnerProcess !== "alive") warnings.push(`記録上はactiveですが、runnerプロセスは${runnerProcess}です。`);
  if (receipt?.status === "launched" && childProcess !== "alive") warnings.push(`子処理はlaunchedですが、記録PIDは${childProcess}です。`);
  if (stale) warnings.push("最終活動から時間が空いています。経過時間だけでは停止と判定しません。");
  let total = totalFrom(plan);
  if (total === null && cycleDir) {
    const config = await newestConfig(cycleDir);
    if (config) total = totalFrom(await maybeJson(config.file));
  }
  const reportPath = receipt?.result?.reportPath || (cycleDir && await safeRegular(repoRoot, resolve(cycleDir, "index.html")) ? `${CYCLES}/${intervalId}/index.html` : null);
  return {
    schemaVersion: 1,
    snapshotAt: iso(now),
    recordedState: state?.status || "not-started",
    stage: stageFor(state, receipt, progress, total),
    intervalId,
    receiptStatus: receipt?.status || null,
    runnerProcess,
    childProcess,
    progress: progress ? {
      step: progress.step,
      total,
      elapsedSeconds: progress.elapsedSeconds,
      lossDiagnostic: progress.loss,
      stepUpdatedAt,
      trainLogPath,
      tailBytesRead: trainTail.bytesRead,
      tailTruncated: trainTail.truncated,
    } : null,
    lastActivityAt,
    eventUpdatedAt,
    lastRecordedMessage: lastRecordedMessage ? publicText(lastRecordedMessage, repoRoot).slice(0, 2_000) : null,
    reason: publicText(state?.reason || receipt?.prelaunchError || receipt?.validationError || receipt?.result?.hardBlocker || "", repoRoot) || null,
    nextAction: publicText(state?.nextAction || receipt?.result?.nextAction || "", repoRoot) || null,
    planPath: plan && planFile && await safeRegular(repoRoot, planFile) ? repoPath(repoRoot, planFile) : null,
    reportPath,
    staleActivity: stale,
    warnings,
  };
}

const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
export function renderLiveStatusPanel(snapshot, { linkForPath = (path) => path } = {}) {
  if (!snapshot) return "";
  const progress = snapshot.progress;
  const step = progress ? `${progress.step}${progress.total === null ? "" : ` / ${progress.total}`}` : "未取得";
  const links = [[snapshot.planPath, "現区間plan"], [snapshot.reportPath, "現区間report"]]
    .filter(([path]) => path).map(([path, label]) => `<a href="${escapeHtml(linkForPath(path))}">${label}</a>`).join(" / ");
  return `<section class="live-progress" aria-labelledby="live-progress-title">
<h2 id="live-progress-title">現在の処理</h2>
<p><strong>${escapeHtml(snapshot.intervalId || "区間なし")}</strong> / 段階: ${escapeHtml(snapshot.stage)} / 記録状態: ${escapeHtml(snapshot.recordedState)}</p>
<dl><dt>学習step</dt><dd>${escapeHtml(step)}</dd><dt>学習ログ更新</dt><dd><time datetime="${escapeHtml(progress?.stepUpdatedAt || "")}">${escapeHtml(progress?.stepUpdatedAt || "未取得")}</time></dd><dt>runner / child</dt><dd>${escapeHtml(snapshot.runnerProcess)} / ${escapeHtml(snapshot.childProcess)}</dd><dt>最終活動</dt><dd><time datetime="${escapeHtml(snapshot.lastActivityAt || "")}">${escapeHtml(snapshot.lastActivityAt || "未取得")}</time></dd></dl>
${progress ? `<p>学習診断: elapsed=${escapeHtml(progress.elapsedSeconds ?? "未取得")}秒 / loss=${escapeHtml(progress.lossDiagnostic ?? "未取得")}。これは学習中の診断値で、美術品質や採用判断ではありません。</p>` : ""}
${snapshot.lastRecordedMessage ? `<p>直近メッセージ: ${escapeHtml(snapshot.lastRecordedMessage)}</p>` : ""}
${snapshot.reason ? `<p>理由: ${escapeHtml(snapshot.reason)}</p>` : ""}
${snapshot.nextAction ? `<p>次: ${escapeHtml(snapshot.nextAction)}</p>` : ""}
${snapshot.warnings?.length ? `<ul class="warning">${snapshot.warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join("")}</ul>` : ""}
${links ? `<p>${links}</p>` : ""}
<p><strong>一覧生成(snapshot): <time datetime="${escapeHtml(snapshot.snapshotAt)}">${escapeHtml(snapshot.snapshotAt)}</time></strong> / 最新活動: <time datetime="${escapeHtml(snapshot.lastActivityAt || "")}">${escapeHtml(snapshot.lastActivityAt || "未取得")}</time></p>
<p><button type="button" id="live-refresh-now">今すぐ更新</button> <label><input type="checkbox" id="live-auto-refresh" checked> 30秒ごとに自動更新</label></p>
<script>(()=>{const key='nn-live-auto-refresh',offHash='nn-live-refresh-off',toggle=document.getElementById('live-auto-refresh'),button=document.getElementById('live-refresh-now');let enabled=!location.hash.includes(offHash),storage=false;try{const saved=sessionStorage.getItem(key);storage=true;if(saved!==null)enabled=saved==='1'}catch{}toggle.checked=enabled;let timer=null;const schedule=()=>{if(timer)clearTimeout(timer);timer=toggle.checked?setTimeout(()=>location.reload(),30000):null};toggle.addEventListener('change',()=>{if(storage){try{sessionStorage.setItem(key,toggle.checked?'1':'0')}catch{storage=false}}if(!storage){try{location.hash=toggle.checked?'':offHash}catch{}}schedule()});button.addEventListener('click',()=>location.reload());schedule()})()</script>
</section>`;
}

/** Run one child while bounded progress ticks execute serially and never fail the child. */
export async function withHeartbeat(work, tick, {
  intervalMs = 30_000,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  onTickError = () => {},
} = {}) {
  let stopped = false, busy = false, inFlight = Promise.resolve();
  const runTick = () => {
    if (stopped || busy) return inFlight;
    busy = true;
    inFlight = Promise.resolve().then(tick).catch(async (error) => {
      try { await onTickError(error); } catch { /* reporting failure cannot fail science work */ }
    }).finally(() => { busy = false; });
    return inFlight;
  };
  const timer = setIntervalFn(() => { void runTick(); }, intervalMs);
  try { return await work(); }
  finally {
    stopped = true;
    clearIntervalFn(timer);
    await inFlight;
  }
}
