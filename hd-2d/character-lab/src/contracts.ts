import type { AbstractMesh, Scene, TransformNode } from "@babylonjs/core";
import type { AppearancePreset, CharacterSource } from "./seed.ts";

export const TRACK_IDS = ["parts-2d", "realtime-3d", "prerender-2d"] as const;
export type TrackId = (typeof TRACK_IDS)[number];
export const CLIP_IDS = ["idle", "walk", "wave"] as const;
export type ClipId = (typeof CLIP_IDS)[number];
export const APPEARANCE_IDS = ["variant-a", "variant-b"] as const;
export type AppearanceId = (typeof APPEARANCE_IDS)[number];

export interface CharacterFrame {
  readonly position: Readonly<{ x: number; y: number; z: number }>;
  readonly heading: number;
  readonly clipId: ClipId;
  readonly clipTimeSeconds: number;
}

export interface AdapterContext {
  readonly scene: Scene;
  readonly source: CharacterSource;
  readonly appearances: readonly AppearancePreset[];
}

export interface CharacterAdapter {
  readonly root: TransformNode;
  readonly shadowCasters: readonly AbstractMesh[];
  setFrame(frame: CharacterFrame): void;
  setAppearance(id: AppearanceId): void;
  dispose(): void;
}

export interface CharacterAdapterFactory {
  readonly id: TrackId;
  create(context: AdapterContext): Promise<CharacterAdapter>;
}
