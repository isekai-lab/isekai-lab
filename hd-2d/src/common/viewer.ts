import {
    ArcRotateCamera,
    Camera,
    Color3,
    Color4,
    CreateScreenshotUsingRenderTargetAsync,
    DefaultRenderingPipeline,
    DirectionalLight,
    Engine,
    HemisphericLight,
    Material,
    Mesh,
    MeshBuilder,
    Plane,
    Scene,
    SceneInstrumentation,
    ShadowGenerator,
    StandardMaterial,
    Texture,
    TransformNode,
    Vector3,
} from "@babylonjs/core";
import { defaultSettings, type MapId, type ViewerSettings } from "../contracts/index.ts";
import { maps } from "../maps/definitions.ts";
import { createWorld, type WorldHandle } from "../maps/world.ts";
import type { CaveImageAssets } from "../maps/materials.ts";
import { applyCaveSurfaceMaterials } from "../maps/cave-surface-materials.ts";
import { applyCaveSurfaceStudy, type CaveNormalMapCoverage, type CaveSurfaceStudyMode } from "../maps/cave-normal-study.ts";
import type { CaveFloorReliefCoverage, CaveFloorStudyMode } from "../maps/cave-floor-relief.ts";
import type { CaveRockColorCoverage, CaveRockStudyMode } from "../maps/cave-rock-colors.ts";
import { applyCaveCraftStudy, type CaveCraftCoverage, type CaveWoodAgingCoverage, type CaveWoodStudyMode } from "../maps/cave-crafted-parts.ts";
import caveFloorAlbedoUrl from "../cave-study/assets/cave-floor-albedo-v1.png";
import slateAlbedoUrl from "../cave-study/assets/slate-albedo-v1.png";
import wornStepStoneAlbedoUrl from "../cave-study/assets/worn-step-stone-albedo-v1.png";
import caveGeologyFloorUrl from "../maps/assets/cave-ground-albedo-v1.png";
import caveGeologyCliffUrl from "../maps/assets/cave-limestone-albedo-v1.png";
import caveScaleTravelerUrl from "../maps/assets/cave-scale-traveler-v1.png";
import rockFaceDiffuseUrl from "../maps/assets/polyhaven-rock-face-01/textures/rock_face_01_diff_1k.jpg";
import rockFaceNormalUrl from "../maps/assets/polyhaven-rock-face-01/textures/rock_face_01_nor_gl_1k.jpg";
import boulderDiffuseUrl from "../maps/assets/polyhaven-boulder-01/textures/boulder_01_diff_1k.jpg";
import caveAgedWoodUrl from "../maps/assets/cave-aged-wood/wood-aged-v1.png";
import { createCharacterFixture } from "../characters/visual.ts";
import { createCharacterController } from "../characters/controller.ts";
import { createWalkCourseWorld } from "../fixtures/walk-course-visual.ts";
import { abortBenchmark, beginBenchmark, benchmarkPercentiles, BENCHMARK_PRESET_VERSION, BENCHMARK_SCHEMA_VERSION, captureBenchmark, markBenchmarkReady, type BenchmarkState } from "./benchmark.ts";
import { benchmarkPreset, normalizeSettings } from "./settings.ts";
import { guardCaveMaterialBinding, type CaveGeometryInvariantProof } from "./cave-geometry-invariant.ts";
type Page = "index" | "maps" | "characters";
const caveImageAssets = {
    floor: caveFloorAlbedoUrl,
    slate: slateAlbedoUrl,
    steps: wornStepStoneAlbedoUrl,
    geologyFloor: caveGeologyFloorUrl,
    geologyCliff: caveGeologyCliffUrl,
    rockFaceDiffuse: rockFaceDiffuseUrl,
    rockFaceNormal: rockFaceNormalUrl,
    boulderDiffuse: boulderDiffuseUrl,
} satisfies CaveImageAssets;
const byId = <T extends HTMLElement>(name: string): T => document.getElementById(name) as T;
const caveUnlitStatus = "準備完了 · 洞窟（素材と形のみ）";
const caveStudyStatus: Readonly<Record<CaveSurfaceStudyMode, string>> = {
    clay: "準備完了 · 洞窟表面比較（clay: 固定標準光）",
    lit: "準備完了 · 洞窟表面比較（lit: 現行テクスチャ＋固定標準光）",
    normal: "準備完了 · 洞窟表面比較（normal: Rock Face 法線＋固定標準光）",
};
const caveStudyLighting = Object.freeze({
    direction: [-.48, -1, .3] as const,
    directionalIntensity: 1.65,
    directionalColor: "#fff0cc",
    hemisphericIntensity: .18,
    hemisphericColor: "#b7d0d0",
    hemisphericGroundColor: "#40535a",
});

export function applyCaveUnlitMaterials(world: WorldHandle): () => void {
    const guarded = guardCaveMaterialBinding(world.root, () => applyCaveSurfaceMaterials(world));
    const disposeSurfaceMaterials = guarded.value;
    const metadata = world.root.metadata && typeof world.root.metadata === "object" ? world.root.metadata : {};
    world.root.metadata = { ...metadata, caveGeometryInvariant: guarded.proof };
    // Keep the authored diffuse/albedo UV and alpha source intact, exactly once.
    // Normal/AO/lightmap/specular/reflection contributions are excluded here.
    const materials = new Set<Material>();
    for (const mesh of world.root.getChildMeshes(false)) {
        mesh.receiveShadows = false;
        if (mesh.material)
            materials.add(mesh.material);
    }
    for (const material of materials) {
        if (!(material instanceof StandardMaterial))
            continue;
        material.disableLighting = true;
        material.emissiveTexture = null;
        material.emissiveColor = material.diffuseColor.clone();
        material.useEmissiveAsIllumination = false;
        material.linkEmissiveWithDiffuse = false;
        material.ambientColor = Color3.Black();
        material.ambientTexture = null;
        material.lightmapTexture = null;
        material.bumpTexture = null;
        material.reflectionTexture = null;
        material.specularColor = Color3.Black();
        material.specularPower = 0;
    }
    return disposeSurfaceMaterials;
}
function applyCaveScaleTraveler(scene: Scene, root: TransformNode): () => void {
    // The standard map only needs an actor-relative scale cue. Keep the walk
    // controller/root and replace its yellow proxy meshes with one paper-like
    // alpha-tested plane; this does not touch the character comparison systems.
    for (const mesh of root.getChildMeshes(false))
        mesh.setEnabled(false);
    const texture = new Texture(caveScaleTravelerUrl, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
    texture.name = "cave-scale-traveler-crop";
    texture.uOffset = 387 / 1254;
    texture.uScale = 480 / 1254;
    texture.vOffset = (1254 - 1086) / 1254;
    texture.vScale = 925 / 1254;
    texture.hasAlpha = true;
    const material = new StandardMaterial("cave-scale-traveler-material", scene);
    material.diffuseTexture = texture;
    material.useAlphaFromDiffuseTexture = true;
    material.transparencyMode = Material.MATERIAL_ALPHATEST;
    material.alphaCutOff = .2;
    material.diffuseColor = Color3.FromHexString("#5d5751");
    material.emissiveTexture = texture;
    material.emissiveColor = Color3.FromHexString("#968c82");
    material.specularColor = Color3.Black();
    material.ambientColor = Color3.FromHexString("#777067");
    material.backFaceCulling = false;
    const plane = MeshBuilder.CreatePlane("cave-scale-traveler", { width: .56, height: 1.08 }, scene);
    plane.parent = root;
    plane.position.y = .54;
    plane.billboardMode = Mesh.BILLBOARDMODE_Y;
    plane.material = material;
    plane.isPickable = false;
    return () => material.dispose(true, true);
}
function initialMapId(page: Page): MapId {
    if (page === "characters")
        return defaultSettings.mapId;
    const requested = new URLSearchParams(location.search).get("map");
    return requested === "town" || requested === "forest" || requested === "cave" ? requested : defaultSettings.mapId;
}
function caveSurfaceStudy(page: Page, mapId: MapId): CaveSurfaceStudyMode | undefined {
    if (page === "characters" || mapId !== "cave") return undefined;
    const requested = new URLSearchParams(location.search).get("surfaceStudy");
    return requested === "clay" || requested === "lit" || requested === "normal" ? requested : undefined;
}
function caveFloorStudy(page: Page, mapId: MapId): CaveFloorStudyMode | undefined {
    // Floor comparison is deliberately nested under the fixed-lit cave stage;
    // all raw, unlit, clay, and legacy normal diagnostics remain unchanged.
    if (caveSurfaceStudy(page, mapId) !== "lit") return undefined;
    const requested = new URLSearchParams(location.search).get("floorStudy");
    return requested === "color" || requested === "normal" || requested === "parallax" || requested === "palette" ? requested : undefined;
}
function caveRockStudy(page: Page, mapId: MapId): CaveRockStudyMode | undefined {
    if (caveSurfaceStudy(page, mapId) !== "lit" || caveFloorStudy(page, mapId) !== "palette") return undefined;
    return new URLSearchParams(location.search).get("rockStudy") === "palette" ? "palette" : undefined;
}
function caveCraftStudy(page: Page, mapId: MapId): "worn" | undefined {
    if (caveSurfaceStudy(page, mapId) !== "lit" || caveFloorStudy(page, mapId) !== "palette" || caveRockStudy(page, mapId) !== "palette") return undefined;
    return new URLSearchParams(location.search).get("craftStudy") === "worn" ? "worn" : undefined;
}
function caveWoodStudy(page: Page, mapId: MapId): CaveWoodStudyMode | undefined {
    if (caveCraftStudy(page, mapId) !== "worn") return undefined;
    return new URLSearchParams(location.search).get("woodStudy") === "aged" ? "aged" : undefined;
}
function caveStatus(page: Page, mapId: MapId): string {
    const study = caveSurfaceStudy(page, mapId);
    const floor = caveFloorStudy(page, mapId);
    const rock = caveRockStudy(page, mapId);
    const craft = caveCraftStudy(page, mapId);
    const wood = caveWoodStudy(page, mapId);
    return study ? `${caveStudyStatus[study]}${study === "lit" ? ` · floor: ${floor ?? "off"}${rock ? ` · rock: ${rock}` : ""}${craft ? ` · craft: ${craft}` : ""}${wood ? ` · wood: ${wood}` : ""}` : ""}` : caveUnlitStatus;
}
function download(blob: Blob, name: string): void { const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click(); URL.revokeObjectURL(url); }
function downloadUrl(url: string, name: string): void {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.click();
}
export function startViewer(page: Page): void {
    const canvas = byId<HTMLCanvasElement>("world");
    const status = byId<HTMLOutputElement>("status");
    const live = byId<HTMLOutputElement>("live-fps");
    const summary = byId<HTMLOutputElement>("benchmark-summary");
    const controls = byId<HTMLElement>("controls");
    let settings: ViewerSettings = { ...defaultSettings, mapId: initialMapId(page) };
    let engine: Engine;
    let scene: Scene;
    let world: WorldHandle;
    let camera: ArcRotateCamera;
    let sun: DirectionalLight;
    let sky: HemisphericLight;
    let pipeline: DefaultRenderingPipeline;
    let shadows: ShadowGenerator | undefined;
    let instrumentation: SceneInstrumentation;
    let actor: ReturnType<typeof createCharacterFixture> | undefined;
    let disposeCaveActorVisual: (() => void) | undefined;
    let disposeCaveSurfaceMaterials: (() => void) | undefined;
    let caveNormalMapCoverage: CaveNormalMapCoverage | undefined;
    let caveFloorRelief: CaveFloorReliefCoverage | undefined;
    let caveRockColorCoverage: CaveRockColorCoverage | undefined;
    let disposeCaveCraft: (() => void) | undefined;
    let caveCraftCoverage: CaveCraftCoverage | undefined;
    let caveWoodAgingCoverage: CaveWoodAgingCoverage | undefined;
    let controller: ReturnType<typeof createCharacterController> | undefined;
    let benchmark: BenchmarkState | undefined;
    let report: Record<string, unknown> | undefined;
    let animationSeconds = 0;
    let previous = performance.now();
    let fpsAt = previous;
    let fpsFrames = 0;
    const keys = new Set<string>();
    let pointerTarget: Readonly<{ x: number; z: number }> | undefined;
    const setStatus = (message: string, bad = false) => {
        status.textContent = message;
        status.dataset.bad = String(bad);
    };
    const conditionKey = () => JSON.stringify({
        settings,
        page,
        css: [canvas.clientWidth, canvas.clientHeight],
        render: [engine?.getRenderWidth(), engine?.getRenderHeight()],
        hidden: document.hidden,
    });
    const cancelBenchmark = (reason: string) => {
        if (benchmark && !["complete", "aborted"].includes(benchmark.phase)) {
            abortBenchmark(benchmark, reason);
            summary.textContent = `計測中止: ${reason}`;
        }
        if (report) {
            report = undefined;
            byId<HTMLButtonElement>("export-report").disabled = true;
            summary.textContent = `未計測 · 条件変更: ${reason}`;
        }
        // A completed capture must not regenerate a cleared report on the next frame.
        benchmark = undefined;
    };
    const syncUi = () => {
        document.querySelectorAll<HTMLButtonElement>("[data-map]").forEach((button) => {
            const active = button.dataset.map === settings.mapId;
            button.classList.toggle("active", active);
            button.setAttribute("aria-pressed", String(active));
        });
        for (const key of ["dusk", "lightweight", "shadows", "effects", "paused"] as const) {
            const input = document.querySelector<HTMLInputElement>(`[data-setting="${key}"]`);
            if (!input)
                continue;
            const disabledForCave = page !== "characters" && settings.mapId === "cave" && ["dusk", "shadows", "effects"].includes(key);
            input.disabled = disabledForCave;
            input.checked = disabledForCave ? false : settings[key];
            input.closest("label")?.toggleAttribute("data-cave-unlit-disabled", disabledForCave);
        }
        byId<HTMLInputElement>("zoom").value = String(settings.zoom);
        byId<HTMLInputElement>("yaw").value = String(settings.yaw);
    };
    const applyCamera = () => {
        const aspect = Math.max(1, engine.getRenderWidth()) / Math.max(1, engine.getRenderHeight());
        const environment = page === "characters" ? undefined : maps[settings.mapId].environment;
        const cavePortrait = environment?.palette === "cave" && aspect < 1;
        const caveLandscape = environment?.palette === "cave" && aspect >= 1;
        const desiredHalfHeight = (environment?.orthoHalfHeight ?? 10) / settings.zoom;
        const portraitWidth = ((cavePortrait ? 4.8 : environment?.portraitHalfWidth) ?? world.bounds) / settings.zoom;
        // The cave composition deliberately crops its size-14 simulation bounds.
        // Other maps keep the legacy bounds clamp unchanged.
        const halfWidth = aspect < 1
            ? portraitWidth
            : caveLandscape
                ? desiredHalfHeight * aspect
                : Math.max(world.bounds / settings.zoom, desiredHalfHeight * aspect);
        // Portrait turns the cave route into a vertical journey: bridge → warm stair → raised threshold.
        // This keeps both ends in frame without widening into another empty stage band.
        camera.alpha = (cavePortrait ? -.72 : environment?.cameraYaw ?? -Math.PI / 4) + settings.yaw;
        camera.beta = environment?.cameraBeta ?? 1.02;
        camera.radius = 30;
        camera.setTarget(cavePortrait ? new Vector3(-.4, 1.2, 1.35) : world.target);
        camera.orthoLeft = -halfWidth;
        camera.orthoRight = halfWidth;
        camera.orthoTop = halfWidth / aspect;
        camera.orthoBottom = -halfWidth / aspect;
    };
    const applyRendering = () => {
        const environment = page === "characters" ? undefined : maps[settings.mapId].environment;
        const cave = environment?.palette === "cave";
        const caveDiagnostic = cave && page !== "characters";
        const study = caveSurfaceStudy(page, settings.mapId);
        const unlitCave = caveDiagnostic && !study;
        if (caveDiagnostic) {
            sun.direction.set(...caveStudyLighting.direction);
            sun.intensity = study ? caveStudyLighting.directionalIntensity : 0;
            sun.diffuse = Color3.FromHexString(caveStudyLighting.directionalColor);
            sky.intensity = study ? caveStudyLighting.hemisphericIntensity : 0;
            sky.diffuse = Color3.FromHexString(caveStudyLighting.hemisphericColor);
            sky.groundColor = Color3.FromHexString(caveStudyLighting.hemisphericGroundColor);
        }
        else {
            sun.direction.set(settings.dusk ? -.78 : -.48, settings.dusk ? -.58 : -1, settings.dusk ? .22 : .3);
            sun.intensity = settings.dusk ? 1.22 : environment?.sunIntensity ?? 1.55;
            sun.diffuse = Color3.FromHexString(settings.dusk ? "#ef9d68" : environment?.sunColor ?? "#fff0cc");
            sky.intensity = settings.dusk ? .46 : environment?.skyIntensity ?? .68;
            sky.diffuse = Color3.FromHexString(settings.dusk ? "#7890b5" : environment?.skyColor ?? "#b7d0d0");
            sky.groundColor = Color3.FromHexString(settings.dusk ? "#26354e" : environment?.groundColor ?? "#40535a");
        }
        scene.clearColor = Color4.FromHexString(cave ? "#171719ff" : settings.dusk ? "#17283cff" : `${environment?.fogColor ?? "#8aa1a8"}ff`);
        scene.fogColor = Color3.FromHexString(settings.dusk ? "#5f7184" : environment?.fogColor ?? "#8aa1a8");
        scene.ambientColor = Color3.FromHexString(settings.dusk ? "#263653" : environment?.ambientColor ?? "#6c7f80");
        scene.fogDensity = caveDiagnostic ? 0 : settings.effects ? environment?.fogDensity ?? .008 : 0;
        scene.shadowsEnabled = caveDiagnostic ? false : settings.shadows;
        pipeline.bloomEnabled = caveDiagnostic ? false : settings.effects;
        // The cave lantern uses a small HDR emissive core. Give it a restrained
        // cave-local halo while preserving the established town/forest finish.
        pipeline.bloomThreshold = cave ? .82 : .78;
        pipeline.bloomWeight = cave ? .26 : .2;
        pipeline.bloomKernel = settings.lightweight ? 24 : 40;
        pipeline.samples = caveDiagnostic || settings.lightweight ? 1 : 2;
        pipeline.fxaaEnabled = caveDiagnostic ? false : !settings.lightweight;
        pipeline.depthOfFieldEnabled = false;
        scene.imageProcessingConfiguration.isEnabled = !caveDiagnostic;
        scene.imageProcessingConfiguration.contrast = caveDiagnostic ? 1 : settings.effects ? 1.12 : 1;
        scene.imageProcessingConfiguration.exposure = caveDiagnostic ? 1 : settings.dusk ? .92 : 1.02;
        scene.imageProcessingConfiguration.vignetteEnabled = caveDiagnostic ? false : settings.effects;
        scene.imageProcessingConfiguration.vignetteWeight = 1.4;
        scene.imageProcessingConfiguration.vignetteColor = Color4.FromHexString(settings.dusk ? "#10182bff" : cave ? "#171417ff" : "#2b3c40ff");
        if (unlitCave) {
            for (const light of scene.lights)
                light.intensity = 0;
        }
        else {
            shadows?.setDarkness(settings.dusk ? .46 : .32);
        }
    };
    const rebuild = () => {
        cancelBenchmark("マップまたは描画条件が変わりました");
        disposeCaveActorVisual?.();
        disposeCaveActorVisual = undefined;
        disposeCaveCraft?.();
        disposeCaveCraft = undefined;
        disposeCaveSurfaceMaterials?.();
        disposeCaveSurfaceMaterials = undefined;
        caveNormalMapCoverage = undefined;
        caveFloorRelief = undefined;
        caveRockColorCoverage = undefined;
        caveCraftCoverage = undefined;
        caveWoodAgingCoverage = undefined;
        actor?.dispose();
        world?.dispose();
        world = page === "characters"
            ? createWalkCourseWorld(scene)
            : createWorld(scene, maps[settings.mapId], settings.lightweight, caveImageAssets);
        const caveDiagnostic = page !== "characters" && settings.mapId === "cave";
        const study = caveSurfaceStudy(page, settings.mapId);
        const floorStudy = caveFloorStudy(page, settings.mapId);
        const rockStudy = caveRockStudy(page, settings.mapId);
        const craftStudy = caveCraftStudy(page, settings.mapId);
        const woodStudy = caveWoodStudy(page, settings.mapId);
        const unlitCave = caveDiagnostic && !study;
        if (caveDiagnostic) {
            // The world data still owns its ordinary lantern/crystal lights, but
            // this diagnostic stage must not retain any of those local lights.
            for (const light of [...scene.lights]) {
                if (light !== sun && light !== sky)
                    light.dispose();
            }
        }
        controller = createCharacterController(world.walk);
        actor = createCharacterFixture(scene, world.walk);
        // Craft meshes must enter before the material guard so the fixed lit
        // surface binding sees their original material roles as ordinary cave geometry.
        if (craftStudy) {
            const craft = applyCaveCraftStudy(world, woodStudy, woodStudy === "aged" ? caveAgedWoodUrl : null);
            disposeCaveCraft = craft.dispose;
            caveCraftCoverage = craft.coverage;
            caveWoodAgingCoverage = craft.woodAgingCoverage;
        }
        if (unlitCave) {
            disposeCaveSurfaceMaterials = applyCaveUnlitMaterials(world);
        }
        else if (study) {
            const guarded = guardCaveMaterialBinding(world.root, () => applyCaveSurfaceStudy(world, study, floorStudy, rockStudy));
            disposeCaveSurfaceMaterials = guarded.value.dispose;
            caveNormalMapCoverage = guarded.value.normalMapCoverage;
            caveFloorRelief = guarded.value.floorRelief;
            caveRockColorCoverage = guarded.value.rockColorCoverage;
            const metadata = world.root.metadata && typeof world.root.metadata === "object" ? world.root.metadata : {};
            world.root.metadata = { ...metadata, caveGeometryInvariant: guarded.proof };
        }
        if (caveDiagnostic) {
            for (const mesh of actor.root.getChildMeshes(false))
                mesh.receiveShadows = false;
        }
        if (caveDiagnostic)
            disposeCaveActorVisual = applyCaveScaleTraveler(scene, actor.root);
        if (caveDiagnostic) {
            // The actor remains the same readable unlit sprite in every cave
            // comparison; only the environment receives the fixed study lights.
            for (const mesh of actor.root.getChildMeshes(false))
                if (mesh.material instanceof StandardMaterial)
                    mesh.material.disableLighting = true;
        }
        actor.root.position.set(controller.state.x, controller.state.y, controller.state.z);
        animationSeconds = 0;
        pointerTarget = undefined;
        const renderRatio = settings.lightweight ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
        engine.setHardwareScalingLevel(1 / renderRatio);
        engine.resize();
        shadows?.dispose();
        shadows = undefined;
        if (!caveDiagnostic) {
            shadows = new ShadowGenerator(settings.lightweight ? 512 : 1024, sun);
            shadows.useBlurExponentialShadowMap = !settings.lightweight;
            shadows.blurKernel = settings.lightweight ? 4 : 12;
            for (const mesh of world.shadowCasters)
                shadows.addShadowCaster(mesh, false);
            for (const mesh of actor.root.getChildMeshes(false))
                shadows.addShadowCaster(mesh, false);
        }
        applyCamera();
        applyRendering();
        syncUi();
        setStatus(page === "characters" ? "準備完了 · 固定歩行コース" : caveDiagnostic ? caveStatus(page, settings.mapId) : `準備完了 · ${maps[settings.mapId].name}`);
    };
    const finishBenchmark = () => {
        if (!benchmark || report)
            return;
        const percentiles = benchmarkPercentiles(benchmark);
        if (!percentiles)
            return;
        const notices = byId<HTMLElement>("third-party-notices");
        const orientation = canvas.clientWidth >= canvas.clientHeight ? "landscape" : "portrait";
        const quality = settings.lightweight ? "light" : "standard";
        report = {
            metadata: {
                mapId: settings.mapId,
                preset: `${settings.mapId}-${quality}-${orientation}`,
                presetVersion: BENCHMARK_PRESET_VERSION,
                schemaVersion: BENCHMARK_SCHEMA_VERSION,
                contentId: notices.dataset.buildId,
                buildId: notices.dataset.buildId,
                htmlBytes: Number(notices.dataset.htmlBytes),
            },
            viewport: {
                css: [canvas.clientWidth, canvas.clientHeight],
                render: [engine.getRenderWidth(), engine.getRenderHeight()],
                dpr: devicePixelRatio,
                quality,
            },
            settings: page !== "characters" && settings.mapId === "cave" ? { ...settings, dusk: false, shadows: false, effects: false } : { ...settings },
            rendering: page !== "characters" && settings.mapId === "cave"
                ? (() => {
                    const study = caveSurfaceStudy(page, settings.mapId);
                    const floorStudy = caveFloorStudy(page, settings.mapId);
                    const rockStudy = caveRockStudy(page, settings.mapId);
                    const craftStudy = caveCraftStudy(page, settings.mapId);
                    const woodStudy = caveWoodStudy(page, settings.mapId);
                    return study
                        ? {
                            stage: craftStudy ? `surface-study-${study}-floor-${floorStudy}-rock-${rockStudy}-craft-${craftStudy}${woodStudy ? `-wood-${woodStudy}` : ""}` : rockStudy ? `surface-study-${study}-floor-${floorStudy}-rock-${rockStudy}` : floorStudy ? `surface-study-${study}-floor-${floorStudy}` : `surface-study-${study}`,
                            mode: study,
                            floorStudy: floorStudy ?? "off",
                            lighting: caveStudyLighting,
                            normalMapCoverage: caveNormalMapCoverage,
                            floorRelief: caveFloorRelief,
                            rockStudy: rockStudy ?? "off",
                            rockColorCoverage: caveRockColorCoverage,
                            craftStudy: craftStudy ?? "off",
                            craftCoverage: caveCraftCoverage,
                            woodStudy: woodStudy ?? "off",
                            woodAgingCoverage: caveWoodAgingCoverage,
                            geometryInvariant: world.root.metadata?.caveGeometryInvariant as CaveGeometryInvariantProof | undefined,
                            note: "Fixed directional plus hemispheric light; local cave lights, fog, shadows, outlines, postprocessing, bloom, depth of field, and anti-aliasing effects are disabled.",
                        }
                        : { stage: "unlit-albedo-form", geometryInvariant: world.root.metadata?.caveGeometryInvariant as CaveGeometryInvariantProof | undefined, note: "素材と形のみ。lighting, shadows, fog, postprocessing, and anti-aliasing effects are disabled; baked source-texture marks remain." };
                })()
                : undefined,
            camera: {
                alpha: camera.alpha,
                beta: camera.beta,
                target: camera.target.asArray(),
                ortho: [camera.orthoLeft, camera.orthoRight, camera.orthoTop, camera.orthoBottom],
            },
            time: { animation: "paused-static", seconds: animationSeconds },
            ...percentiles,
            drawCalls: instrumentation.drawCallsCounter.current,
            activeMeshes: scene.getActiveMeshes().length,
            triangles: scene.getActiveIndices() / 3,
            note: "CPU scene.render wall time and frame intervals; no GPU timing or automatic art score.",
        };
        summary.textContent = `完了: ${percentiles.sampleCount} samples / interval p95 ${percentiles.frameIntervalMs.p95?.toFixed(1)} ms / CPU p95 ${percentiles.cpuSceneRenderMs.p95?.toFixed(1)} ms`;
        byId<HTMLButtonElement>("export-report").disabled = false;
        benchmark = undefined;
    };
    const startBenchmark = () => {
        if (page === "characters")
            return;
        const mapId = settings.mapId;
        const lightweight = settings.lightweight;
        cancelBenchmark("新しい計測を開始しました");
        settings = { ...benchmarkPreset(), mapId, lightweight, paused: true };
        report = undefined;
        byId<HTMLButtonElement>("export-report").disabled = true;
        rebuild();
        benchmark = beginBenchmark(conditionKey());
        summary.textContent = "シェーダー準備中…";
        scene.executeWhenReady(() => {
            if (!benchmark || benchmark.phase !== "waiting-ready" || conditionKey() !== benchmark.conditionKey || document.hidden) {
                if (benchmark)
                    abortBenchmark(benchmark, "準備中に条件が変わりました");
                return;
            }
            markBenchmarkReady(benchmark, performance.now());
            summary.textContent = "ウォームアップ 2秒…";
        });
    };
    try {
        if (!Engine.isSupported())
            throw new Error("WebGL unavailable");
        engine = new Engine(canvas, true, { adaptToDeviceRatio: false, stencil: true }, false);
        scene = new Scene(engine);
        scene.useRightHandedSystem = true;
        scene.fogMode = Scene.FOGMODE_EXP2;
        camera = new ArcRotateCamera("camera", -Math.PI / 4, 1.02, 30, Vector3.Zero(), scene);
        camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
        camera.inputs.clear();
        camera.minZ = .2;
        camera.maxZ = 100;
        sun = new DirectionalLight("sun", new Vector3(-.48, -1, .3), scene);
        sun.position.set(12, 22, -15);
        sky = new HemisphericLight("sky", Vector3.Up(), scene);
        pipeline = new DefaultRenderingPipeline("world-effects", false, scene, [camera]);
        instrumentation = new SceneInstrumentation(scene);
        rebuild();
        engine.runRenderLoop(() => {
            if (canvas.clientWidth < 32 || canvas.clientHeight < 32) {
                cancelBenchmark("表示領域が小さすぎます");
                return;
            }
            if (document.hidden)
                return;
            const now = performance.now();
            const interval = now - previous;
            const delta = Math.min(.1, Math.max(0, interval / 1000));
            previous = now;
            if (!settings.paused)
                animationSeconds += delta;
            if (page === "characters" && controller && actor) {
                const side = Number(keys.has("ArrowRight") || keys.has("d")) - Number(keys.has("ArrowLeft") || keys.has("a"));
                const forward = Number(keys.has("ArrowUp") || keys.has("w")) - Number(keys.has("ArrowDown") || keys.has("s"));
                if (side || forward) {
                    pointerTarget = undefined;
                    const length = Math.hypot(side, forward);
                    const cameraForward = camera.target.subtract(camera.position);
                    cameraForward.y = 0;
                    cameraForward.normalize();
                    const cameraRight = new Vector3(-cameraForward.z, 0, cameraForward.x);
                    const movement = cameraForward.scale(forward / length).add(cameraRight.scale(side / length)).scale(delta * 3.1);
                    controller.moveBy(movement.x, movement.z);
                    actor.root.position.set(controller.state.x, controller.state.y, controller.state.z);
                }
                else if (pointerTarget) {
                    controller.moveToward(pointerTarget.x, pointerTarget.z, delta * 3.1);
                    actor.root.position.set(controller.state.x, controller.state.y, controller.state.z);
                    if (Math.hypot(pointerTarget.x - controller.state.x, pointerTarget.z - controller.state.z) < .08)
                        pointerTarget = undefined;
                }
            }
            world.update(animationSeconds);
            const before = performance.now();
            scene.render();
            const cpu = performance.now() - before;
            if (benchmark) {
                captureBenchmark(benchmark, { conditionKey: conditionKey(), now, intervalMs: interval, cpuSceneRenderMs: cpu });
                if (benchmark.phase === "measure")
                    summary.textContent = "10秒計測中…";
                if (benchmark.phase === "complete")
                    finishBenchmark();
            }
            fpsFrames += 1;
            if (now - fpsAt >= 1000) {
                live.textContent = `${Math.round(fpsFrames * 1000 / (now - fpsAt))} FPS`;
                fpsAt = now;
                fpsFrames = 0;
            }
        });
        addEventListener("resize", () => {
            cancelBenchmark("画面サイズが変わりました");
            engine.resize();
            applyCamera();
        });
        addEventListener("blur", () => keys.clear());
        document.addEventListener("visibilitychange", () => { keys.clear(); if (document.hidden)
            cancelBenchmark("タブが非表示です"); });
        addEventListener("keydown", (event) => keys.add(event.key));
        addEventListener("keyup", (event) => keys.delete(event.key));
        canvas.addEventListener("pointerdown", (event) => {
            if (page !== "characters" || !controller || !actor)
                return;
            const rect = canvas.getBoundingClientRect();
            const ray = scene.createPickingRay(event.clientX - rect.left, event.clientY - rect.top, null, camera);
            const plane = Plane.FromPositionAndNormal(new Vector3(0, controller.state.y, 0), Vector3.Up());
            const distance = ray.intersectsPlane(plane);
            if (distance === null)
                return;
            const point = ray.origin.add(ray.direction.scale(distance));
            pointerTarget = { x: point.x, z: point.z };
        });
        document.querySelectorAll<HTMLButtonElement>("[data-map]").forEach((button) => button.onclick = () => {
            settings.mapId = button.dataset.map as MapId;
            rebuild();
        });
        byId<HTMLInputElement>("zoom").oninput = (event) => {
            cancelBenchmark("カメラが変わりました");
            settings.zoom = Number((event.target as HTMLInputElement).value);
            applyCamera();
        };
        byId<HTMLInputElement>("yaw").oninput = (event) => {
            cancelBenchmark("カメラが変わりました");
            settings.yaw = Number((event.target as HTMLInputElement).value);
            applyCamera();
        };
        document.querySelectorAll<HTMLInputElement>("[data-setting]").forEach((input) => input.onchange = () => {
            cancelBenchmark("設定が変わりました");
            const key = input.dataset.setting as keyof ViewerSettings;
            (settings as unknown as Record<string, boolean>)[key] = input.checked;
            if (key === "lightweight")
                rebuild();
            else
                applyRendering();
            syncUi();
        });
        byId<HTMLButtonElement>("reset").onclick = () => { settings = { ...defaultSettings, mapId: settings.mapId }; rebuild(); };
        byId<HTMLButtonElement>("save").onclick = () => download(new Blob([JSON.stringify(settings, null, 2)], { type: "application/json" }), "hd2d-settings.json");
        byId<HTMLInputElement>("restore").onchange = async (event) => { try {
            const file = (event.target as HTMLInputElement).files?.[0];
            const restored = file && normalizeSettings(JSON.parse(await file.text()));
            if (!restored)
                throw new Error("invalid settings");
            settings = restored;
            rebuild();
            setStatus("設定を復元しました");
        }
        catch {
            setStatus("設定JSONの形式が違います", true);
        } };
        byId<HTMLButtonElement>("benchmark").onclick = startBenchmark;
        byId<HTMLButtonElement>("export-report").onclick = () => report && download(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }), "hd2d-benchmark.json");
        const captureButton = byId<HTMLButtonElement>("capture-png");
        captureButton.disabled = false;
        captureButton.onclick = async () => {
            captureButton.disabled = true;
            try {
                const image = await CreateScreenshotUsingRenderTargetAsync(engine, camera, {
                    width: engine.getRenderWidth(),
                    height: engine.getRenderHeight(),
                }, "image/png");
                downloadUrl(image, "hd2d-scene.png");
            }
            finally {
                captureButton.disabled = false;
            }
        };
        byId<HTMLButtonElement>("toggle-controls").onclick = () => controls.classList.toggle("collapsed");
        if (page === "characters") {
            byId<HTMLButtonElement>("benchmark").disabled = true;
            summary.textContent = "人物操作ページは固定6条件ではないため計測対象外です";
            document.querySelector(".map-buttons")?.remove();
        }
        if (matchMedia("(max-width:620px)").matches)
            controls.classList.add("collapsed");
        document.querySelector(".notice")?.remove();
        setStatus(page === "characters" ? "準備完了 · 固定歩行コース" : settings.mapId === "cave" ? caveStatus(page, settings.mapId) : `準備完了 · ${maps[settings.mapId].name}`);
    }
    catch (error) {
        console.error(error);
        setStatus("読込に失敗しました。WebGL の設定を確認してください", true);
    }
}
