/* Offline-only baker. Runtime imports the generated data URLs and never imports this helper. */
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const track = resolve(import.meta.dirname);
const lab = resolve(track, "../../..");
const raw = resolve(lab, "work/prerender-2d/cycle-001/raw");
const tempHtml = resolve(raw, "offline-baker.html");
const resultPath = resolve(raw, "bake-result.json");
const output = resolve(track, "baked-frames.ts");
const WIDTH = 128; const HEIGHT = 160; const FPS = 12;
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const manifest = JSON.parse(await readFile(resolve(lab, "protocols/shared-inputs-v1.json"), "utf8"));
for (const item of manifest.files) {
  const actual = sha256(await readFile(resolve(lab, item.path)));
  if (actual !== item.sha256) throw new Error(`shared input drift: ${item.path}`);
}
const sourceHash = sha256(await readFile(resolve(lab, "src/seed.ts")));
const entry = `
import { ArcRotateCamera, DirectionalLight, Engine, HemisphericLight, Scene, Vector3 } from "@babylonjs/core";
import { createSeed3D, applySeedPose, MOTION_CLIPS, samplePose } from "./seed.ts";
import { orthographicHalfSpan, PRESENTATION_PRESET } from "./presets.ts";
const headings = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
window.__prerenderBake = async () => {
  const canvas = document.querySelector("canvas"); const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
  const scene = new Scene(engine); scene.useRightHandedSystem = true; scene.clearColor.set(0, 0, 0, 0);
  const camera = new ArcRotateCamera("bake-camera", PRESENTATION_PRESET.camera.alphaRadians, PRESENTATION_PRESET.camera.betaRadians, PRESENTATION_PRESET.camera.radius, new Vector3(0, .5, 0), scene);
  scene.activeCamera=camera;
  camera.mode = ArcRotateCamera.ORTHOGRAPHIC_CAMERA; const span = orthographicHalfSpan(${HEIGHT},false); camera.orthoLeft=-span*(${WIDTH}/${HEIGHT}); camera.orthoRight=span*(${WIDTH}/${HEIGHT}); camera.orthoTop=span; camera.orthoBottom=-span;
  const directional = new DirectionalLight("bake-day", new Vector3(PRESENTATION_PRESET.dayLight.direction.x, PRESENTATION_PRESET.dayLight.direction.y, PRESENTATION_PRESET.dayLight.direction.z), scene); directional.position.set(2,4,-2); directional.intensity=PRESENTATION_PRESET.dayLight.intensity;
  const fill = new HemisphericLight("bake-fill", new Vector3(0,1,0), scene); fill.intensity=.45;
  const seed = createSeed3D(scene); await scene.whenReadyAsync(); scene.render(); await new Promise(requestAnimationFrame); const frames = {}; const clips = {};
  for (const clip of MOTION_CLIPS) { const count = clip.loop ? Math.round(clip.durationSeconds*${FPS}) : Math.round(clip.durationSeconds*${FPS})+1; clips[clip.id]={frameCount:count};
    for (let h=0; h<headings.length; h++) for (const appearance of ["variant-a","variant-b"]) for (let f=0; f<count; f++) {
      const time=f/${FPS}; seed.applyAppearance(appearance); applySeedPose(seed, samplePose(clip.id,time)); seed.root.rotation.y=headings[h]; scene.render();
      const scratch=document.createElement("canvas"); scratch.width=${WIDTH}; scratch.height=${HEIGHT}; const context=scratch.getContext("2d",{willReadFrequently:true}); context.drawImage(canvas,0,0); const pixels=context.getImageData(0,0,${WIDTH},${HEIGHT}).data; let minX=${WIDTH},minY=${HEIGHT},maxX=-1,maxY=-1;
      for(let y=0;y<${HEIGHT};y++) for(let x=0;x<${WIDTH};x++) if(pixels[(y*${WIDTH}+x)*4+3]>0){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}
      if(maxX<0) throw new Error("blank bake frame: "+appearance+"/"+clip.id+"/"+h+"/"+f);
      frames[appearance+"/"+clip.id+"/"+h+"/"+f]={data:canvas.toDataURL("image/png"),sourceHash:"${sourceHash}",clip:clip.id,sampleTimeSeconds:time,headingRadians:headings[h],appearance,trimBoundsPx:[minX,minY,maxX+1,maxY+1],feetAnchorPx:[${WIDTH}/2,${HEIGHT}/2+.5*Math.sin(PRESENTATION_PRESET.camera.betaRadians)*${HEIGHT}/(2*span)]};
    }
  }
  seed.dispose(); scene.dispose(); engine.dispose(); return {frames,clips,width:${WIDTH},height:${HEIGHT},fps:${FPS},sourceId:"humanoid-seed-v1",canonicalLight:{directionalPosition:[2,4,-2],hemisphericIntensity:.45}};
};`;
await mkdir(raw, { recursive: true });
const bundle = await build({ stdin: { contents: entry, resolveDir: lab + "/src", sourcefile: "prerender-bake.ts", loader: "ts" }, bundle: true, format: "iife", platform: "browser", target: "es2022", write: false, minify: true });
await writeFile(tempHtml, `<!doctype html><canvas width="${WIDTH}" height="${HEIGHT}"></canvas><script>${bundle.outputFiles[0].text}</script>`);
const py = `import asyncio,json,sys
from pathlib import Path
from playwright.async_api import async_playwright
async def main():
 p=await async_playwright().start()
 candidates=sorted((Path.home()/"Library/Caches/ms-playwright").glob("chromium_headless_shell-*/chrome-headless-shell-mac-arm64/chrome-headless-shell"))
 browser=await p.chromium.launch(executable_path=str(candidates[-1]),headless=True,args=["--disable-background-networking","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"])
 page=await browser.new_page(viewport={"width":128,"height":160},device_scale_factor=1)
 await page.goto(Path(sys.argv[1]).as_uri(),wait_until="load")
 result=await page.evaluate("window.__prerenderBake()")
 Path(sys.argv[2]).write_text(json.dumps(result))
 await browser.close(); await p.stop()
asyncio.run(main())`;
const bakeStarted = performance.now();
const run = spawnSync("python3", ["-c", py, tempHtml, resultPath], { encoding: "utf8", timeout: 120000 });
const preparationWallSeconds = (performance.now() - bakeStarted) / 1000;
if (run.status !== 0) throw new Error(`offline bake failed: ${run.stderr || run.stdout}`);
const baked = JSON.parse(await readFile(resultPath, "utf8"));
const span = HEIGHT / (96 * 2);
const frameMeta = Object.fromEntries(Object.entries(baked.frames).map(([key, frame]) => [key, { ...frame, worldWidth: 2 * span * WIDTH / HEIGHT, worldHeight: 2 * span, anchorX: 0, anchorY: .5 - span }]));
const urls = Object.fromEntries(Object.entries(baked.frames).map(([key, frame]) => [key, frame.data]));
const metadata = { sourceId: baked.sourceId, sourceHash, clips: baked.clips, width: baked.width, height: baked.height, fps: baked.fps, canonicalLight: baked.canonicalLight, frames: frameMeta };
await writeFile(output, `// Generated by bake.mjs; do not hand-edit.\nexport const BAKED_FRAMES: Readonly<Record<string, string>> = ${JSON.stringify(urls)};\nexport const BAKE_METADATA = ${JSON.stringify(metadata)} as const;\n`);
await writeFile(resolve(raw, "bake-receipt.json"), JSON.stringify({ frameCount: Object.keys(baked.frames).length, width: WIDTH, height: HEIGHT, fps: FPS, sourceId: baked.sourceId, sourceHash, sharedManifestEntriesVerified: manifest.files.length, preparationWallSeconds, decodedTextureBytesAllVariants: Object.keys(baked.frames).length * WIDTH * HEIGHT * 4, decodedTextureFormula: "frameCount * width * height * 4 RGBA bytes", canonicalLight: baked.canonicalLight }, null, 2) + "\n");
await rm(tempHtml, { force: true });
console.log(`baked ${Object.keys(baked.frames).length} transparent frames at ${WIDTH}x${HEIGHT}`);
