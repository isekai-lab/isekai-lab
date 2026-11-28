import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import type { AppearanceId, ClipId } from "./contracts.ts";

export interface SegmentDefinition {
  readonly id: string;
  readonly parentId: string | null;
  /** Box dimensions in canonical height=1 units. */
  readonly dimensions: Readonly<{ x: number; y: number; z: number }>;
  /** Segment centre in its parent's local coordinates at rest. */
  readonly restCenter: Readonly<{ x: number; y: number; z: number }>;
  readonly materialSlot: "skin" | "cloth" | "hair" | "weapon";
}

export interface CharacterSource {
  readonly id: "humanoid-seed-v1";
  readonly provenance: "original-procedural-rigid-part-human-v1";
  readonly coordinateSystem: "feet-center origin; height=1; Y-up; right-handed +Z forward";
  readonly canonicalHeight: 1;
  readonly segments: readonly SegmentDefinition[];
}

export interface AppearancePreset {
  readonly id: AppearanceId;
  readonly label: string;
  readonly colors: Readonly<Record<SegmentDefinition["materialSlot"], readonly [number, number, number]>>;
}

export interface MotionClip {
  readonly id: ClipId;
  readonly durationSeconds: number;
  readonly loop: boolean;
  readonly label: string;
}

export interface SeedPose {
  readonly clipId: ClipId;
  readonly sampleTimeSeconds: number;
  readonly rotations: Readonly<Record<string, Readonly<{ x: number; y: number; z: number }>>>;
}

export const CHARACTER_SOURCE: CharacterSource = deepFreeze({
  id: "humanoid-seed-v1",
  provenance: "original-procedural-rigid-part-human-v1",
  coordinateSystem: "feet-center origin; height=1; Y-up; right-handed +Z forward",
  canonicalHeight: 1,
  segments: [
    { id: "root", parentId: null, dimensions: { x: 0, y: 0, z: 0 }, restCenter: { x: 0, y: 0, z: 0 }, materialSlot: "cloth" },
    { id: "torso", parentId: "root", dimensions: { x: 0.28, y: 0.32, z: 0.16 }, restCenter: { x: 0, y: 0.59, z: 0 }, materialSlot: "cloth" },
    { id: "head", parentId: "torso", dimensions: { x: 0.25, y: 0.28, z: 0.22 }, restCenter: { x: 0, y: 0.27, z: 0 }, materialSlot: "skin" },
    { id: "upperArmL", parentId: "torso", dimensions: { x: 0.1, y: 0.28, z: 0.1 }, restCenter: { x: -0.22, y: 0.1, z: 0 }, materialSlot: "cloth" },
    { id: "upperArmR", parentId: "torso", dimensions: { x: 0.1, y: 0.28, z: 0.1 }, restCenter: { x: 0.22, y: 0.1, z: 0 }, materialSlot: "cloth" },
    { id: "forearmL", parentId: "upperArmL", dimensions: { x: 0.08, y: 0.24, z: 0.08 }, restCenter: { x: 0, y: -0.25, z: 0 }, materialSlot: "skin" },
    { id: "forearmR", parentId: "upperArmR", dimensions: { x: 0.08, y: 0.24, z: 0.08 }, restCenter: { x: 0, y: -0.25, z: 0 }, materialSlot: "skin" },
    { id: "thighL", parentId: "root", dimensions: { x: 0.12, y: 0.27, z: 0.12 }, restCenter: { x: -0.09, y: 0.435, z: 0 }, materialSlot: "cloth" },
    { id: "thighR", parentId: "root", dimensions: { x: 0.12, y: 0.27, z: 0.12 }, restCenter: { x: 0.09, y: 0.435, z: 0 }, materialSlot: "cloth" },
    { id: "shinL", parentId: "thighL", dimensions: { x: 0.1, y: 0.3, z: 0.1 }, restCenter: { x: 0, y: -0.285, z: 0 }, materialSlot: "cloth" },
    { id: "shinR", parentId: "thighR", dimensions: { x: 0.1, y: 0.3, z: 0.1 }, restCenter: { x: 0, y: -0.285, z: 0 }, materialSlot: "cloth" },
    { id: "hair", parentId: "head", dimensions: { x: 0.27, y: 0.12, z: 0.23 }, restCenter: { x: 0, y: 0.08, z: -0.015 }, materialSlot: "hair" },
    { id: "weapon", parentId: "forearmR", dimensions: { x: 0.05, y: 0.34, z: 0.05 }, restCenter: { x: 0.02, y: -0.25, z: 0 }, materialSlot: "weapon" },
  ],
});

export const APPEARANCE_PRESETS: readonly AppearancePreset[] = deepFreeze([
  { id: "variant-a", label: "Variant A", colors: { skin: [0.86, 0.58, 0.42], cloth: [0.17, 0.37, 0.58], hair: [0.12, 0.07, 0.04], weapon: [0.65, 0.68, 0.72] } },
  { id: "variant-b", label: "Variant B", colors: { skin: [0.57, 0.32, 0.22], cloth: [0.21, 0.16, 0.35], hair: [0.04, 0.04, 0.06], weapon: [0.78, 0.66, 0.33] } },
]);

export const MOTION_CLIPS: readonly MotionClip[] = deepFreeze([
  { id: "idle", durationSeconds: 2, loop: true, label: "Idle · 2 s loop" },
  { id: "walk", durationSeconds: 1, loop: true, label: "Walk · 1 s loop" },
  { id: "wave", durationSeconds: 2, loop: false, label: "Wave · 2 s once" },
]);

const rotation = (x = 0, y = 0, z = 0) => ({ x, y, z });
const ALL_PARTS = CHARACTER_SOURCE.segments.map((segment) => segment.id);

/** Samples absolute clip time; looping clips wrap and the one-shot clip clamps. */
export function samplePose(clipId: ClipId, seconds: number): SeedPose {
  const clip = MOTION_CLIPS.find((candidate) => candidate.id === clipId);
  if (!clip) throw new Error(`unknown clip: ${clipId}`);
  const finite = Number.isFinite(seconds) ? seconds : 0;
  const time = clip.loop ? ((finite % clip.durationSeconds) + clip.durationSeconds) % clip.durationSeconds : Math.min(Math.max(finite, 0), clip.durationSeconds);
  const phase = (time / clip.durationSeconds) * Math.PI * 2;
  const rotations: Record<string, { x: number; y: number; z: number }> = Object.fromEntries(ALL_PARTS.map((id) => [id, rotation()]));
  if (clipId === "idle") {
    rotations.torso.x = Math.sin(phase) * 0.025;
    rotations.head.z = Math.sin(phase) * 0.015;
    rotations.upperArmL.z = Math.sin(phase) * 0.02;
    rotations.upperArmR.z = -Math.sin(phase) * 0.02;
  } else if (clipId === "walk") {
    const swing = Math.sin(phase) * 0.58;
    rotations.thighL.x = swing; rotations.thighR.x = -swing;
    rotations.shinL.x = Math.max(0, -swing) * 0.55; rotations.shinR.x = Math.max(0, swing) * 0.55;
    rotations.upperArmL.x = -swing * 0.62; rotations.upperArmR.x = swing * 0.62;
    rotations.torso.y = Math.sin(phase * 2) * 0.045;
  } else {
    const envelope = Math.sin(Math.PI * (time / clip.durationSeconds));
    rotations.upperArmR.z = -0.95 * envelope;
    rotations.forearmR.z = -0.62 * envelope + Math.sin(phase * 3) * 0.22 * envelope;
    rotations.head.z = 0.08 * envelope;
  }
  return deepFreeze({ clipId, sampleTimeSeconds: time, rotations });
}

export interface Seed3D {
  readonly root: TransformNode;
  readonly parts: Readonly<Record<string, TransformNode>>;
  readonly meshes: readonly Mesh[];
  applyAppearance(id: AppearanceId): void;
  dispose(): void;
}

/** Creates only the rigid technical proxy. It is deliberately not a skin, art asset, or skeleton contract. */
export function createSeed3D(scene: Scene): Seed3D {
  const root = new TransformNode("character-seed-root", scene);
  const parts: Record<string, TransformNode> = { root };
  const meshes: Mesh[] = [];
  const materials = new Map<SegmentDefinition["materialSlot"], StandardMaterial>();
  for (const segment of CHARACTER_SOURCE.segments) {
    if (segment.id === "root") continue;
    const parent = parts[segment.parentId ?? "root"];
    const node = new TransformNode(`character-seed-${segment.id}`, scene);
    node.parent = parent;
    node.position.set(segment.restCenter.x, segment.restCenter.y, segment.restCenter.z);
    parts[segment.id] = node;
    const mesh = MeshBuilder.CreateBox(`character-seed-mesh-${segment.id}`, { width: segment.dimensions.x, height: segment.dimensions.y, depth: segment.dimensions.z }, scene);
    mesh.parent = node;
    let material = materials.get(segment.materialSlot);
    if (!material) { material = new StandardMaterial(`character-seed-material-${segment.materialSlot}`, scene); materials.set(segment.materialSlot, material); }
    mesh.material = material;
    meshes.push(mesh);
  }
  const seed: Seed3D = {
    root, parts: Object.freeze(parts), meshes: Object.freeze(meshes),
    applyAppearance(id) {
      const preset = APPEARANCE_PRESETS.find((candidate) => candidate.id === id);
      if (!preset) throw new Error(`unknown appearance: ${id}`);
      for (const [slot, material] of materials) material.diffuseColor = Color3.FromArray(preset.colors[slot]);
    },
    dispose() { root.dispose(false, true); },
  };
  seed.applyAppearance("variant-a");
  return seed;
}

/** Resets all seeded part rotations before applying an absolute sampled pose, so backward seeks never accumulate. */
export function applySeedPose(seed: Pick<Seed3D, "parts">, pose: SeedPose): void {
  for (const [id, node] of Object.entries(seed.parts)) if (id !== "root") node.rotation = Vector3.Zero();
  for (const [id, value] of Object.entries(pose.rotations)) seed.parts[id]?.rotation.set(value.x, value.y, value.z);
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}
