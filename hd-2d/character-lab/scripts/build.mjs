import { build } from "esbuild";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const source = resolve(root, "src");
const dist = resolve(root, "dist");
const lock = resolve(root, ".build.lock");
const trackIds = ["parts-2d", "realtime-3d", "prerender-2d"];
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== "--track" || !["shared", "all", ...trackIds].includes(args[1])) throw new Error("usage: build.mjs --track shared|parts-2d|realtime-3d|prerender-2d|all");
const requested = args[1];
const hasAdapter = async (id) => stat(resolve(source, "tracks", id, "adapter.ts")).then(() => true).catch(() => false);
const available = [];
for (const id of trackIds) if (await hasAdapter(id)) available.push(id);
if (requested !== "all" && requested !== "shared" && !available.includes(requested)) throw new Error(`requested track '${requested}' has no adapter at src/tracks/${requested}/adapter.ts`);
const targets = requested === "all" ? ["shared", ...available] : [requested];
let ownsLock = false;
const stage = resolve(root, `.stage-${process.pid}-${Date.now()}`);
try {
  await mkdir(lock); ownsLock = true;
  await mkdir(stage);
  const template = await readFile(resolve(root, "template.html"), "utf8");
  const license = await readFile(resolve(root, "../../node_modules/@babylonjs/core/license.md"), "utf8");
  for (const target of targets) {
    const contents = target === "shared"
      ? 'import "./entry-shared.ts";'
      : `import { bootCharacterShell } from "./main.ts"; import { adapterFactory } from "./tracks/${target}/adapter.ts"; if (adapterFactory.id !== "${target}") throw new Error("adapterFactory.id must match selected route"); void bootCharacterShell({ route: adapterFactory.id, adapterFactory });`;
    const result = await build({ stdin: { contents, resolveDir: source, sourcefile: `character-${target}.ts`, loader: "ts" }, bundle: true, format: "iife", platform: "browser", target: "es2022", minify: true, write: false, legalComments: "inline", loader: { ".png": "dataurl", ".jpg": "dataurl", ".jpeg": "dataurl", ".webp": "dataurl", ".json": "json", ".glb": "binary" } });
    const bundle = result.outputFiles[0].text.replace(/<\/script/gi, (match) => `<\\/${match.slice(2)}`);
    const buildId = createHash("sha256").update(bundle).digest("hex").slice(0, 16);
    const notice = `<template id="third-party-notices" data-build-id="${buildId}">Babylon.js 9.37.2 — Apache-2.0\n${license}</template>`;
    await writeFile(resolve(stage, `character-${target}.html`), template.replace("/* BUNDLE */", () => bundle).replace("</body>", () => `${notice}</body>`));
  }
  await mkdir(dist, { recursive: true });
  for (const target of targets) await rename(resolve(stage, `character-${target}.html`), resolve(dist, `character-${target}.html`));
  console.log(`built character routes: ${targets.join(", ")}`);
} finally {
  await rm(stage, { recursive: true, force: true });
  if (ownsLock) await rm(lock, { recursive: true, force: true });
}
