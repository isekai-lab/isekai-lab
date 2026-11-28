import { ArcRotateCamera, Color3, DirectionalLight, Engine, HemisphericLight, MeshBuilder, Scene, ShadowGenerator, StandardMaterial, Vector3 } from "@babylonjs/core";
import type { AppearanceId, CharacterAdapterFactory, ClipId, TrackId } from "./contracts.ts";
import { APPEARANCE_PRESETS, CHARACTER_SOURCE, MOTION_CLIPS } from "./seed.ts";
import { orthographicHalfSpan, PRESENTATION_PRESET } from "./presets.ts";
import { createSharedFixtureAdapter } from "./shared-adapter.ts";
import { createHeroV2Adapter, HERO_V2_ID } from "./hero-v2.ts";
import { HERO_V2_PRESENTATION } from "./hero-v2-presentation.ts";

export interface ShellOptions { readonly route?: TrackId; readonly adapterFactory?: CharacterAdapterFactory; }

export async function bootCharacterShell(options: ShellOptions = {}): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>("#character-canvas");
  const controls = document.querySelector<HTMLElement>("#controls");
  if (!canvas || !controls) throw new Error("character shell markup is missing");
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const sharedPage = !options.route && !options.adapterFactory;
  const requestedModel = new URLSearchParams(location.search).get("sharedModel");
  const sharedModel: "v1" | "v2" = requestedModel === "v1" ? "v1" : "v2";
  const cameraPreset = sharedPage ? HERO_V2_PRESENTATION.camera : PRESENTATION_PRESET.camera;
  const clear = sharedPage ? HERO_V2_PRESENTATION.clearColor : [0.055, 0.072, 0.11, 1] as const;
  scene.clearColor.set(clear[0], clear[1], clear[2], clear[3]);
  const camera = new ArcRotateCamera("host-camera", cameraPreset.alphaRadians, cameraPreset.betaRadians, cameraPreset.radius, new Vector3(cameraPreset.target.x, cameraPreset.target.y, cameraPreset.target.z), scene);
  camera.mode = ArcRotateCamera.ORTHOGRAPHIC_CAMERA;
  camera.lowerAlphaLimit = camera.upperAlphaLimit = cameraPreset.alphaRadians;
  camera.lowerBetaLimit = camera.upperBetaLimit = cameraPreset.betaRadians;
  camera.lowerRadiusLimit = camera.upperRadiusLimit = cameraPreset.radius;
  camera.attachControl(canvas, true);
  const dayPreset = sharedPage ? HERO_V2_PRESENTATION.key : PRESENTATION_PRESET.dayLight;
  const light = new DirectionalLight("host-day", new Vector3(dayPreset.direction.x, dayPreset.direction.y, dayPreset.direction.z), scene);
  light.position = new Vector3(2, 4, -2);
  light.intensity = dayPreset.intensity;
  const fill = new HemisphericLight("host-fill", new Vector3(0, 1, 0), scene); fill.intensity = sharedPage ? HERO_V2_PRESENTATION.fillIntensity : 0.45;
  const shadows = new ShadowGenerator(512, light); shadows.useBlurExponentialShadowMap = true;
  const floor = MeshBuilder.CreateGround("host-floor", { width: 4, height: 4 }, scene);
  const pillar = MeshBuilder.CreateBox("host-occlusion-pillar", { width: 0.33, height: 1.15, depth: 0.33 }, scene);
  pillar.position.set(-0.44, 0.575, 0.2); pillar.receiveShadows = true;
  if (sharedPage) {
    const floorMaterial = new StandardMaterial("shared-stage-floor", scene);
    floorMaterial.diffuseColor = Color3.FromArray(HERO_V2_PRESENTATION.floorColor);
    floorMaterial.specularColor.set(0.015, 0.015, 0.015);
    const pillarMaterial = new StandardMaterial("shared-stage-pillar", scene);
    pillarMaterial.diffuseColor = Color3.FromArray(HERO_V2_PRESENTATION.pillarColor);
    pillarMaterial.specularColor.set(0.015, 0.015, 0.015);
    floor.material = floorMaterial; pillar.material = pillarMaterial;
  } else {
    const floorMaterial = floor.material = pillar.material = null;
    void floorMaterial;
  }
  floor.receiveShadows = true;
  const routeLabel = options.route ? options.route : "shared";
  const adapter = options.adapterFactory
    ? await options.adapterFactory.create({ scene, source: CHARACTER_SOURCE, appearances: APPEARANCE_PRESETS })
    : sharedModel === "v1"
      ? await createSharedFixtureAdapter({ scene, source: CHARACTER_SOURCE, appearances: APPEARANCE_PRESETS })
      : await createHeroV2Adapter({ scene, source: CHARACTER_SOURCE, appearances: APPEARANCE_PRESETS });
  adapter.shadowCasters.forEach((mesh) => shadows.addShadowCaster(mesh));
  let clipId: ClipId = "idle";
  let appearance: AppearanceId = "variant-a";
  let heading = 0;
  let seconds = 0;
  let playing = true;
  let diagnosticZoom = false;
  const unavailable = ["parts-2d", "realtime-3d", "prerender-2d"].filter((id) => id !== options.route);
  controls.innerHTML = `<p><strong>方式: ${routeLabel}</strong></p><p class="technical">${sharedPage && sharedModel === "v2" ? "ローポリの比較実験です。元絵の魅力を保つ共通原型としては不採用です。" : "共通素体の技術確認用表示です。品質比較や方式の順位付けはしません。"}</p>
    ${sharedPage ? `<label>共通モデル <select id="model"><option value="reference">元絵・美術基準（静止画）</option><option value="v2"${sharedModel === "v2" ? " selected" : ""}>Hero v2 · ローポリ実験（不採用）</option><option value="v1"${sharedModel === "v1" ? " selected" : ""}>v1 · 旧技術素体</option></select></label>` : ""}
    <label>動作 <select id="clip">${MOTION_CLIPS.map((clip) => `<option value="${clip.id}">${clip.label}</option>`).join("")}</select></label>
    <label>時刻 <input id="time" type="range" min="0" max="2" step="0.01" value="0"></label>
    <button id="play" type="button">一時停止</button>
    <label>向き <input id="heading" type="range" min="0" max="6.283185307" step="0.01" value="0"></label>
    <label>外観 <select id="appearance">${APPEARANCE_PRESETS.map((preset) => `<option value="${preset.id}">${preset.label}</option>`).join("")}</select></label>
    <label><input id="light" type="checkbox">変更光源の診断</label>
    <label><input id="zoom" type="checkbox">2倍の診断ズーム</label>
    <label>遮蔽 <select id="occlusion"><option value="clear">なし</option><option value="front">柱を手前</option><option value="behind">柱を奥</option></select></label>
    <p>このページで読み込まない方式: ${unavailable.join(", ") || "なし"}。</p>`;
  const byId = <T extends HTMLElement>(id: string) => {
    const element = controls.querySelector<T>(`#${id}`); if (!element) throw new Error(`missing control ${id}`); return element;
  };
  const clipInput = byId<HTMLSelectElement>("clip"); const timeInput = byId<HTMLInputElement>("time");
  if (sharedPage) byId<HTMLSelectElement>("model").onchange = (event) => { const url = new URL(location.href); url.searchParams.set("sharedModel", (event.target as HTMLSelectElement).value); location.assign(url); };
  byId<HTMLButtonElement>("play").onclick = () => { playing = !playing; byId<HTMLButtonElement>("play").textContent = playing ? "一時停止" : "再生"; };
  clipInput.onchange = () => { clipId = clipInput.value as ClipId; timeInput.max = String(MOTION_CLIPS.find((clip) => clip.id === clipId)?.durationSeconds ?? 2); seconds = 0; timeInput.value = "0"; };
  timeInput.oninput = () => { seconds = Number(timeInput.value); playing = false; byId<HTMLButtonElement>("play").textContent = "再生"; };
  byId<HTMLInputElement>("heading").oninput = (event) => { heading = Number((event.target as HTMLInputElement).value); };
  byId<HTMLSelectElement>("appearance").onchange = (event) => { appearance = (event.target as HTMLSelectElement).value as AppearanceId; adapter.setAppearance(appearance); };
  byId<HTMLInputElement>("light").onchange = (event) => { const changed = (event.target as HTMLInputElement).checked; const preset = sharedPage ? (changed ? HERO_V2_PRESENTATION.changedKey : HERO_V2_PRESENTATION.key) : (changed ? PRESENTATION_PRESET.changedLight : PRESENTATION_PRESET.dayLight); light.direction.set(preset.direction.x, preset.direction.y, preset.direction.z); light.intensity = preset.intensity; };
  byId<HTMLInputElement>("zoom").onchange = (event) => { diagnosticZoom = (event.target as HTMLInputElement).checked; };
  const setOcclusion = (value: "clear" | "front" | "behind") => { const position = (sharedPage ? HERO_V2_PRESENTATION : PRESENTATION_PRESET).occlusion[value]; pillar.position.x = position.x; pillar.position.z = position.z; };
  byId<HTMLSelectElement>("occlusion").onchange = (event) => setOcclusion((event.target as HTMLSelectElement).value as "clear" | "front" | "behind");
  setOcclusion("clear");
  const renderFrame = () => {
    const aspect = engine.getRenderWidth() / Math.max(1, engine.getRenderHeight());
    const span = orthographicHalfSpan(canvas.clientHeight || engine.getRenderHeight(), diagnosticZoom); camera.orthoLeft = -span * aspect; camera.orthoRight = span * aspect; camera.orthoTop = span; camera.orthoBottom = -span;
    if (playing) { seconds += engine.getDeltaTime() / 1000; const clip = MOTION_CLIPS.find((item) => item.id === clipId); if (clip && !clip.loop && seconds >= clip.durationSeconds) { seconds = clip.durationSeconds; playing = false; byId<HTMLButtonElement>("play").textContent = "再生"; } timeInput.value = String(clip?.loop ? seconds % Number(timeInput.max) : seconds); }
    adapter.setFrame({ position: { x: 0, y: 0, z: 0 }, heading, clipId, clipTimeSeconds: seconds });
    scene.render();
  };
  await scene.whenReadyAsync();
  renderFrame();
  engine.runRenderLoop(renderFrame);
  const sourceId = sharedPage && sharedModel === "v2" ? HERO_V2_ID : CHARACTER_SOURCE.id;
  const heroDiagnostics = () => (adapter.root.metadata as { heroV2?: { diagnostics?: () => unknown } } | null)?.heroV2?.diagnostics?.() ?? null;
  Object.assign(window, { __characterLab: {
    ready: true,
    snapshot: () => ({ route: routeLabel, clipId, seconds, heading, appearance, playing, sourceId, modelVersion: sharedPage ? sharedModel : null, heroDiagnostics: heroDiagnostics() }),
    setTime: (value: number) => { seconds = value; timeInput.value = String(value); playing = false; byId<HTMLButtonElement>("play").textContent = "再生"; },
    setClip: (value: ClipId) => { clipInput.value = value; clipInput.dispatchEvent(new Event("change")); },
    setHeading: (value: number) => { heading = value; byId<HTMLInputElement>("heading").value = String(value); },
    setAppearance: (value: AppearanceId) => { appearance = value; adapter.setAppearance(value); byId<HTMLSelectElement>("appearance").value = value; },
    setOcclusion,
    dispose: () => { adapter.dispose(); scene.dispose(); engine.dispose(); },
  } });
  window.addEventListener("resize", () => engine.resize());
  window.addEventListener("pagehide", () => { adapter.dispose(); scene.dispose(); engine.dispose(); }, { once: true });
}
