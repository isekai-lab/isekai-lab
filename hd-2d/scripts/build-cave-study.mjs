import { build } from "esbuild";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dist = resolve(root, "dist");
const license = await readFile(resolve(root, "../node_modules/@babylonjs/core/license.md"), "utf8");
const result = await build({ entryPoints: [resolve(root, "src/cave-study/entry.ts")], bundle: true, format: "iife", platform: "browser", target: "es2022", minify: true, legalComments: "inline", loader: { ".png": "dataurl" }, write: false });
const bundle = result.outputFiles[0].text.replace(/<\/script/gi, (match) => `<\\/${match.slice(2)}`);
const buildId = createHash("sha256").update(bundle).digest("hex").slice(0, 16);
const html = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src data: blob:"><title>藍晶の渡り場</title><style>:root{background:#071019;color:#dcecf0;font-family:system-ui,sans-serif}*{box-sizing:border-box}body{margin:0;overflow:hidden}canvas{display:block;width:100vw;height:100dvh;touch-action:none}button{position:fixed;right:12px;bottom:12px;color:#dcecf0;background:#10232bd9;border:1px solid #668993;border-radius:7px;padding:7px 10px;font:12px system-ui;cursor:pointer}</style></head><body><canvas id="cave-study" aria-label="藍晶の渡り場"></canvas><button id="reset-view" type="button">視点を戻す</button><template id="third-party-notices" data-build-id="${buildId}">Babylon.js 9.37.2 — Apache-2.0\n${license}</template><script>${bundle}</script></body></html>`;
await mkdir(dist, { recursive: true }); await writeFile(resolve(dist, "cave-study.html"), html);
console.log(`cave-study.html · standalone · ${buildId}`);
