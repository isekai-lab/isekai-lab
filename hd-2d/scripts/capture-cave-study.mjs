import { createHash } from "node:crypto";
import { access, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const DEFAULT_URL = "http://127.0.0.1:4310/cave-study.html";
const PLAYWRIGHT = "/tmp/hd2d-playwright/node_modules/playwright-core";
const layouts = new Set(["alcove", "arch", "bend"]); const details = new Set(["blockout", "final"]);
const sha256 = async (path) => createHash("sha256").update(await readFile(path)).digest("hex");
const value = (args, flag, fallback) => { const i = args.indexOf(flag); if (i < 0) return fallback; if (!args[i + 1] || args[i + 1].startsWith("--")) throw new Error(`missing ${flag}`); return args[i + 1]; };
function options(args) {
  if (args.some((arg) => arg.startsWith("--") && !["--url", "--output", "--layout", "--detail"].includes(arg))) throw new Error("usage: capture-cave-study.mjs [--url URL] [--output DIR] [--layout alcove|arch|bend] [--detail blockout|final]");
  const layout = value(args, "--layout", "alcove"); const detail = value(args, "--detail", "final"); if (!layouts.has(layout) || !details.has(detail)) throw new Error("invalid --layout or --detail");
  return { url: value(args, "--url", DEFAULT_URL), output: resolve(value(args, "--output", ".local/cave-study-capture")), layout, detail };
}
export async function capture({ url = DEFAULT_URL, output = resolve(".local/cave-study-capture"), layout = "alcove", detail = "final" } = {}) {
  if (!layouts.has(layout) || !details.has(detail)) throw new Error("invalid layout/detail");
  await access(PLAYWRIGHT); const require = createRequire(import.meta.url); const { chromium } = require(PLAYWRIGHT);
  const pageUrl = new URL(url); pageUrl.searchParams.set("layout", layout); pageUrl.searchParams.set("detail", detail); pageUrl.searchParams.set("static", "1");
  const manifest = { schemaVersion: 1, executionStatus: "running", sourceHash: "unknown", htmlSha256: "unknown", url: pageUrl.href, layout, detail, static: true, mapId: "cave", browser: { channel: "chrome", headless: true, renderer: "SwiftShader" }, captures: [], blockedNetworkRequests: [], errors: [] };
  let context; let profile;
  try {
    const htmlPath = new URL(url).pathname.endsWith("cave-study.html") ? resolve(import.meta.dirname, "../dist/cave-study.html") : undefined;
    if (htmlPath) { manifest.htmlSha256 = await sha256(htmlPath); manifest.sourceHash = manifest.htmlSha256; }
    await mkdir(output, { recursive: true }); profile = await (await import("node:fs/promises")).mkdtemp(resolve(tmpdir(), "cave-study-"));
    context = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: true, viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-background-networking", "--no-first-run"] });
    await context.route("**/*", async (route) => { const requestUrl = route.request().url(); if (requestUrl.startsWith(pageUrl.origin) || requestUrl.startsWith("data:") || requestUrl.startsWith("blob:")) await route.continue(); else { manifest.blockedNetworkRequests.push(requestUrl); await route.abort(); } });
    const page = context.pages()[0] ?? await context.newPage(); page.on("pageerror", (error) => manifest.errors.push(`pageerror: ${error.message}`)); page.on("console", (message) => { if (message.type() === "error") manifest.errors.push(`console: ${message.text()}`); });
    for (const [name, width, height] of [["landscape", 1280, 720], ["portrait", 393, 852]]) {
      await page.setViewportSize({ width, height }); await page.goto(pageUrl.href, { waitUntil: "networkidle" });
      await page.waitForFunction(() => window.__caveStudyReady === true, undefined, { timeout: 30_000 });
      const metadata = await page.evaluate(() => window.__caveStudy); if (manifest.errors.length) throw new Error(manifest.errors.join(" | "));
      const file = `${layout}-${detail}-${name}.png`; const outputPath = resolve(output, file);
      await page.evaluate(() => { const reset = document.querySelector("#reset-view"); if (reset instanceof HTMLElement) reset.style.visibility = "hidden"; });
      try { await page.locator("#cave-study").screenshot({ path: outputPath }); }
      finally { await page.evaluate(() => { const reset = document.querySelector("#reset-view"); if (reset instanceof HTMLElement) reset.style.visibility = ""; }); }
      const image = await stat(outputPath); manifest.captures.push({ mapId: metadata.mapId, orientation: name, viewport: [width, height], image: file, bytes: image.size, pngSha256: await sha256(outputPath), framing: metadata.framing, camera: metadata.camera, source: metadata.source });
    }
    manifest.executionStatus = "success";
  } catch (error) { manifest.executionStatus = "error"; manifest.errors.push(error instanceof Error ? error.message : String(error)); }
  finally { manifest.finishedAt = new Date().toISOString(); await mkdir(output, { recursive: true }); await writeFile(resolve(output, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n"); await context?.close(); if (profile) await rm(profile, { recursive: true, force: true }); }
  if (manifest.executionStatus !== "success") throw new Error(manifest.errors.join(" | ")); return manifest;
}
if (import.meta.url === `file://${process.argv[1]}`) { const result = await capture(options(process.argv.slice(2))); console.log(JSON.stringify({ executionStatus: result.executionStatus, captures: result.captures.length })); }
