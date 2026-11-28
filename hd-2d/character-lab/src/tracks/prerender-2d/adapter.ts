import { Color3, Mesh, MeshBuilder, StandardMaterial, Texture, TransformNode } from "@babylonjs/core";
import type { AppearanceId, CharacterAdapter, CharacterAdapterFactory, CharacterFrame } from "../../contracts.ts";
import { MOTION_CLIPS } from "../../seed.ts";
import { PRESENTATION_PRESET } from "../../presets.ts";
import { BAKED_FRAMES, BAKE_METADATA } from "./baked-frames.ts";
import { frameIndex, headingIndex } from "./frame-selection.ts";

const clips = new Map(MOTION_CLIPS.map((clip) => [clip.id, clip]));
type BakedFrame = { readonly worldWidth: number; readonly worldHeight: number; readonly anchorX: number; readonly anchorY: number };
const metadata = BAKE_METADATA as unknown as { readonly clips: Record<string, { readonly frameCount: number }>; readonly frames: Record<string, BakedFrame> };

export const adapterFactory = {
  id: "prerender-2d",
  async create(context) {
    if (context.source.id !== BAKE_METADATA.sourceId) throw new Error(`prerender bake source mismatch: expected ${BAKE_METADATA.sourceId}, got ${context.source.id}`);
    const root = new TransformNode("prerender-2d-root", context.scene);
    const plane = MeshBuilder.CreatePlane("prerender-2d-frame", { width: 1, height: 1 }, context.scene);
    plane.parent = root;
    plane.isPickable = false;
    const material = new StandardMaterial("prerender-2d-material", context.scene);
    material.disableLighting = true;
    material.emissiveColor = Color3.White();
    material.useAlphaFromDiffuseTexture = true;
    material.backFaceCulling = false;
    plane.material = material;
    const textures = new Map<string, Texture>();
    const getTexture = (key: string) => {
      let texture = textures.get(key);
      if (!texture) {
        const source = BAKED_FRAMES[key];
        if (!source) throw new Error(`missing prepared prerender frame '${key}'`);
        texture = new Texture(source, context.scene, true, true, Texture.NEAREST_SAMPLINGMODE);
        texture.hasAlpha = true;
        textures.set(key, texture);
      }
      return texture;
    };
    let appearance: AppearanceId = "variant-a";
    let visibleKey = "";
    let disposed = false;
    const setFrame = (frame: CharacterFrame) => {
      if (disposed) return;
      const clip = clips.get(frame.clipId);
      if (!clip) throw new Error(`unknown clip '${frame.clipId}'`);
      const frameCount = metadata.clips[clip.id].frameCount;
      const key = `${appearance}/${clip.id}/${headingIndex(frame.heading)}/${frameIndex({ ...clip, frameCount }, frame.clipTimeSeconds)}`;
      if (key !== visibleKey) { material.diffuseTexture = getTexture(key); visibleKey = key; }
      const current = metadata.frames[key];
      plane.scaling.set(current.worldWidth, current.worldHeight, 1);
      plane.position.set(current.anchorX, current.anchorY + current.worldHeight / 2, 0);
      // Root preserves host placement/heading; local yaw restores a fixed camera-facing raster plane.
      plane.rotation.set(Math.PI / 2 - PRESENTATION_PRESET.camera.betaRadians, PRESENTATION_PRESET.camera.alphaRadians - frame.heading, 0);
      root.position.set(frame.position.x, frame.position.y, frame.position.z);
      root.rotation.set(0, frame.heading, 0);
    };
    const adapter: CharacterAdapter = {
      root, shadowCasters: [] as readonly Mesh[], setFrame,
      setAppearance(id) { if (!disposed) { appearance = id; visibleKey = ""; } },
      dispose() { if (disposed) return; disposed = true; for (const texture of textures.values()) texture.dispose(); material.dispose(); plane.dispose(); root.dispose(); },
    };
    // All palettes and frames are resident: the documented decoded-memory estimate covers every variant.
    for (const key of Object.keys(BAKED_FRAMES)) getTexture(key);
    await Promise.all([...textures.values()].map(async (texture) => {
      if (texture.isReady()) return;
      await new Promise<void>((resolve) => { texture.onLoadObservable.addOnce(() => resolve()); });
    }));
    return adapter;
  },
} satisfies CharacterAdapterFactory;
