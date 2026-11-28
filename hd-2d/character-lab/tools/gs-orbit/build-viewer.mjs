import { build } from "esbuild";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";

const here = import.meta.dirname;
const usage = "usage: node build-viewer.mjs --ply <baseline.ply> --out-dir <dir> [--candidate <candidate.ply>] [--protocol <protocol.json>]";
const values = Object.create(null);
for (let i = 2; i < process.argv.length; i += 2) {
  const key = process.argv[i];
  if (!key?.startsWith("--") || !process.argv[i + 1]) throw new Error(usage);
  values[key.slice(2)] = process.argv[i + 1];
}
if (!values.ply || !values["out-dir"]) throw new Error(usage);
const defaultProtocol = {
  protocolVersion: "gs-spherical-evaluation-v1",
  coordinateSystem: "right-handed, Y-up, target origin; azimuth 0 camera +Z, azimuth 90 camera +X; positive elevation above",
  radius: 2.6, fovDegrees: 49.1,
  poses: [-60, -30, 0, 30, 60].flatMap((elevation) => Array.from({ length: 8 }, (_, index) => {
    const azimuth = index * 45;
    const source = elevation === 0 && [0, 90, 180, 270].includes(azimuth);
    return { id: `az${String(azimuth).padStart(3, "0")}_el${elevation >= 0 ? "+" : ""}${String(elevation).padStart(2, "0")}`, azimuth, elevation, role: source ? "source-reference" : (elevation === -30 && azimuth === 0 ? "new-reference-candidate" : "evaluation") };
  }))
};
// The reference-proposal slot is intentionally captured first; IDs, role metadata, and the 40-member set stay fixed.
defaultProtocol.poses = [defaultProtocol.poses.find((pose) => pose.id === "az000_el-30"), ...defaultProtocol.poses.filter((pose) => pose.id !== "az000_el-30")];
const outDir = resolve(values["out-dir"]);
for (const name of ["viewer.html", "protocol.json", "build-receipt.json"]) {
  if (await stat(resolve(outDir, name)).then(() => true).catch(() => false)) throw new Error(`Choose a fresh output directory; ${name} already exists`);
}
const protocol = values.protocol ? JSON.parse(await readFile(resolve(values.protocol), "utf8")) : defaultProtocol;
if (!Array.isArray(protocol.poses) || protocol.poses.length !== 40) throw new Error("Protocol must contain exactly 40 fixed poses");
const input = async (path, label) => {
  const data = await readFile(resolve(path));
  const headerEnd = data.indexOf("end_header");
  const header = data.subarray(0, headerEnd).toString();
  if (headerEnd < 0 || !header.startsWith("ply\nformat binary_little_endian")) throw new Error(`${path}: expected binary little-endian PLY`);
  for (const field of ["f_dc_0", "opacity", "scale_0", "rot_0"]) if (!header.includes(`property float ${field}`)) throw new Error(`${path}: missing ${field}`);
  const vertices = Number(header.match(/element vertex (\d+)/)?.[1]);
  if (!Number.isInteger(vertices)) throw new Error(`${path}: missing vertex count`);
  return { label, ply: data.toString("base64"), vertices, sha256: createHash("sha256").update(data).digest("hex"), bytes: data.byteLength, sourceName: basename(path) };
};
const baseline = await input(values.ply, "baseline");
const candidate = values.candidate ? await input(values.candidate, "candidate") : undefined;
const bundle = await build({ entryPoints: [resolve(here, "viewer.ts")], bundle: true, write: false, format: "iife", platform: "browser", target: "es2022", minify: true, legalComments: "inline" });
const optionalDataImage = async (path) => path ? `data:image/png;base64,${(await readFile(resolve(path))).toString("base64")}` : null;
const original = await optionalDataImage(values.original);
const targets = await optionalDataImage(values.targets);
const engineLicense = await readFile(resolve(here, "../../../../node_modules/@babylonjs/core/license.md"), "utf8");
const buttons = protocol.poses.map((pose) => `<button data-pose="${pose.id}" title="${pose.role}">${pose.id}</button>`).join("");
const safeBundle = bundle.outputFiles[0].text.replaceAll("</script", "<\\/script");
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; worker-src blob:; connect-src 'none'"><title>GS fixed spherical evaluation</title><style>
*{box-sizing:border-box}body{margin:0;background:#1e242d;color:#f4f0e9;font:14px/1.45 system-ui,sans-serif}header{padding:12px 16px}h1{font-size:19px;margin:0}p{margin:4px 0}.layout{display:grid;grid-template-columns:minmax(0,1fr) 280px;gap:12px;padding:0 12px 12px}.stage{position:relative;height:calc(100vh - 244px);min-height:360px}canvas{width:100%;height:100%;display:block;border-radius:8px;touch-action:none;background:#d6d1c5}#status{position:absolute;top:8px;left:8px;padding:4px 7px;border-radius:4px;background:#1e242ddd;font-size:12px}.controls{display:flex;gap:6px;flex-wrap:wrap;padding:7px 0}.controls button{font:12px inherit;padding:5px 7px}.fixed{max-height:100px;overflow:auto}.ranges{display:grid;grid-template-columns:auto 1fr;gap:4px 8px;align-items:center}.ranges input{width:100%}button{border:1px solid #718095;border-radius:5px;background:#394455;color:#fff;cursor:pointer}button.active{background:#16685f}aside figure{margin:0 0 10px}aside img{width:100%;max-height:260px;object-fit:contain;background:#ddd7cb;border-radius:7px}small{color:#bcc6d2;overflow-wrap:anywhere}main,aside{min-width:0}aside>small{grid-column:1/-1}@media(max-width:700px){.layout{grid-template-columns:1fr}.stage{height:55vh;min-height:340px}aside{display:grid;grid-template-columns:1fr 1fr;gap:9px}aside img{max-height:180px}.fixed{max-height:94px}}
</style><header><h1>GS fixed spherical evaluation</h1><p>Interactive Babylon Gaussian-splat viewer. Fixed captures use 40 protocol poses; manual orbit is for inspection only.</p><small>RHS / Y-up / target (0,0,0); 0° camera +Z, 90° +X. No claim of art adoption or animation.</small></header><div class="layout"><main><div class="controls"><button class="active" data-variant="baseline">Baseline</button>${candidate ? '<button data-variant="candidate">Candidate</button>' : ""}<button data-pose="az000_el-30">Below −30°</button><button data-pose="az000_el+30">Above +30°</button><button data-pose="az000_el+00">Standard 0°</button></div><div class="stage"><canvas id="canvas"></canvas><div id="status">Loading Babylon renderer…</div></div><div class="ranges"><label for="azimuth">Azimuth</label><input id="azimuth" type="range" min="0" max="359" value="0"><label for="elevation">Elevation</label><input id="elevation" type="range" min="-80" max="80" value="0"></div><div id="readout"></div><div class="controls fixed">${buttons}</div></main><aside>${original ? `<figure><img src="${original}" alt="Original art"><figcaption>Original art: identity/style authority, not pixel-aligned loss target.</figcaption></figure>` : ""}${targets ? `<figure><img src="${targets}" alt="Four-view target sheet"><figcaption>Source horizontal references: azimuth 0/90/180/270 at elevation 0.</figcaption></figure>` : ""}<small>Baseline: ${baseline.sourceName}, ${baseline.vertices.toLocaleString()} splats, SHA-256 ${baseline.sha256}${candidate ? `<br>Candidate: ${candidate.sourceName}, ${candidate.vertices.toLocaleString()} splats, SHA-256 ${candidate.sha256}` : ""}</small></aside></div><script>window.__gsOrbitInputs=${JSON.stringify({ baseline, ...(candidate ? { candidate } : {}) })};window.__gsOrbitProtocol=${JSON.stringify(protocol)};</script><script>${safeBundle}</script></html>`;
await mkdir(outDir, { recursive: true });
const withNotices = html.replace("</html>", `<template id="third-party-notices">Babylon.js — Apache-2.0\n${engineLicense}</template></html>`);
await writeFile(resolve(outDir, "viewer.html"), withNotices);
await writeFile(resolve(outDir, "protocol.json"), JSON.stringify(protocol, null, 2) + "\n");
await writeFile(resolve(outDir, "build-receipt.json"), JSON.stringify({ tool: "gs-orbit", viewer: "viewer.html", baseline: { ...baseline, ply: undefined }, candidate: candidate && { ...candidate, ply: undefined }, protocol: "protocol.json", viewerSha256: createHash("sha256").update(withNotices).digest("hex") }, null, 2) + "\n");
console.log(JSON.stringify({ outDir, poses: protocol.poses.length, baseline: { vertices: baseline.vertices, sha256: baseline.sha256 }, candidate: Boolean(candidate) }));
