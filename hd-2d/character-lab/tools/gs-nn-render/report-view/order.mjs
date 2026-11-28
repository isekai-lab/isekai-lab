import { createHash, randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SECTION = /<section><h2>比較可能グループ<\/h2>[\s\S]*?<\/section>/g;
const TBODY = /<tbody>([\s\S]*?)<\/tbody>/;
const ROW = /<tr><th>((interval|cycle)-(\d+))<\/th>[\s\S]*?<\/tr>/g;
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

function rank(id, kind, number) {
  return { live: kind === "interval" ? 1 : 0, number: Number(number), id };
}
function descending(left, right) {
  return right.live - left.live || right.number - left.number || right.id.localeCompare(left.id);
}

export function orderReports(html) {
  const sections = [...html.matchAll(SECTION)];
  if (!sections.length) return html;
  const ordered = sections.map(({ 0: section }, originalIndex) => {
    const bodyMatch = section.match(TBODY);
    if (!bodyMatch) throw new Error("report group has no tbody");
    const rows = [...bodyMatch[1].matchAll(ROW)];
    if (!rows.length) throw new Error("report group has no recognized report rows");
    const residue = bodyMatch[1].replace(ROW, "");
    if (residue.trim()) throw new Error("report group contains unrecognized tbody content");
    const sortedRows = rows.map((match) => ({
      html: match[0],
      rank: rank(match[1], match[2], match[3]),
    })).sort((left, right) => descending(left.rank, right.rank));
    return {
      html: section.replace(TBODY, `<tbody>${sortedRows.map((row) => row.html).join("")}</tbody>`),
      rank: sortedRows[0].rank,
      originalIndex,
    };
  }).sort((left, right) => descending(left.rank, right.rank) || left.originalIndex - right.originalIndex);

  const first = sections[0].index;
  const last = sections.at(-1);
  // Renderers currently emit report sections contiguously. Refuse a broader rewrite if that changes.
  const between = html.slice(first, last.index + last[0].length).replace(SECTION, "");
  if (between.trim()) throw new Error("report groups are not contiguous");
  return html.slice(0, first) + ordered.map((item) => item.html).join("")
    + html.slice(last.index + last[0].length);
}

export async function sortReportFile(file, {
  retries = 8,
  beforeCompare = async () => {},
  uuid = randomUUID,
  pid = process.pid,
} = {}) {
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    const input = await readFile(file, "utf8");
    const output = orderReports(input);
    if (output === input) return { changed: false, attempts: attempt, hash: sha256(input) };
    await beforeCompare({ attempt, file, input, output });
    const current = await readFile(file, "utf8");
    if (sha256(current) !== sha256(input)) continue;
    const temp = resolve(dirname(file), `.${uuid()}.${pid}.report-order.tmp`);
    try {
      await writeFile(temp, output, { flag: "wx" });
      // The immediately preceding hash comparison prevents knowingly replacing newer input.
      await rename(temp, file);
    } finally {
      await rm(temp, { force: true });
    }
    return { changed: true, attempts: attempt, hash: sha256(output) };
  }
  throw new Error(`report changed during all ${retries} ordering attempts`);
}

const runningDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (runningDirectly) {
  const repoRoot = resolve(process.argv[2] || ".");
  const file = resolve(repoRoot, "hd-2d/character-lab/work/nn-render/index.html");
  console.log(JSON.stringify(await sortReportFile(file)));
}
