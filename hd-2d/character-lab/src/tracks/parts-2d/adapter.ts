import { Color3, DynamicTexture, MeshBuilder, StandardMaterial, Texture, TransformNode, type AbstractMesh } from "@babylonjs/core";
import type { AppearanceId, CharacterAdapter, CharacterAdapterFactory } from "../../contracts.ts";
import { APPEARANCE_PRESETS, samplePose, type AppearancePreset, type SegmentDefinition } from "../../seed.ts";
import { frameRootState, mapSeedPoseToCutout, pivotLocalPosition } from "./motion.ts";

const TEXTURE_PIXELS = 128;
const DRAW_ORDER: Readonly<Record<string, number>> = Object.freeze({
  thighL: -4, shinL: -4, upperArmL: -3, forearmL: -3,
  torso: 0, head: 1, hair: 2, thighR: 3, shinR: 3, upperArmR: 4, forearmR: 4, weapon: 5,
});

interface PartResource {
  readonly id: string;
  readonly joint: TransformNode;
  readonly texture: DynamicTexture;
  readonly material: StandardMaterial;
  readonly mesh: AbstractMesh;
  readonly slot: SegmentDefinition["materialSlot"];
}

export const adapterFactory = {
  id: "parts-2d",
  async create(context) {
    if (context.source.id !== "humanoid-seed-v1") throw new Error(`parts-2d requires humanoid-seed-v1, got ${context.source.id}`);
    const root = new TransformNode("parts-2d-root", context.scene);
    const joints: Record<string, TransformNode> = { root };
    const segmentById = new Map(context.source.segments.map((segment) => [segment.id, segment]));
    const resources: PartResource[] = [];
    for (const segment of context.source.segments) {
      if (segment.id === "root") continue;
      const parent = joints[segment.parentId ?? "root"];
      if (!parent) throw new Error(`parts-2d missing parent '${segment.parentId}' for '${segment.id}'`);
      const joint = new TransformNode(`parts-2d-joint-${segment.id}`, context.scene);
      joint.parent = parent;
      // The fixture is centre-relative; this candidate moves each origin to its proximal/top pivot.
      const parentHeight = segmentById.get(segment.parentId ?? "root")?.dimensions.y ?? 0;
      const local = pivotLocalPosition(segment, parentHeight);
      joint.position.set(local.x, local.y, local.z);
      joints[segment.id] = joint;
      const texture = new DynamicTexture(`parts-2d-texture-${segment.id}`, { width: TEXTURE_PIXELS, height: TEXTURE_PIXELS }, context.scene, false, Texture.NEAREST_SAMPLINGMODE);
      texture.hasAlpha = true;
      const material = new StandardMaterial(`parts-2d-material-${segment.id}`, context.scene);
      material.diffuseTexture = texture;
      material.useAlphaFromDiffuseTexture = true;
      material.backFaceCulling = false;
      material.specularColor = Color3.Black();
      const mesh = MeshBuilder.CreatePlane(`parts-2d-plane-${segment.id}`, { width: segment.dimensions.x, height: segment.dimensions.y, sideOrientation: 2 }, context.scene);
      mesh.parent = joint;
      mesh.position.set(0, -segment.dimensions.y / 2, (DRAW_ORDER[segment.id] ?? 0) * 0.002);
      mesh.material = material;
      resources.push({ id: segment.id, joint, texture, material, mesh, slot: segment.materialSlot });
    }
    let disposed = false;
    const redraw = (preset: AppearancePreset) => {
      for (const resource of resources) drawPartTexture(resource.texture, preset.colors[resource.slot], resource.id, resource.slot);
    };
    const adapter: CharacterAdapter = {
      root,
      shadowCasters: resources.map((resource) => resource.mesh),
      setFrame(frame) {
        if (disposed) return;
        const pose = mapSeedPoseToCutout(samplePose(frame.clipId, frame.clipTimeSeconds));
        for (const resource of resources) {
          const rotation = pose[resource.id];
          resource.joint.rotation.set(rotation?.x ?? 0, rotation?.y ?? 0, rotation?.z ?? 0);
        }
        // Root placement is last: it cannot be reset by a local pose or depend on prior frames.
        const host = frameRootState(frame);
        root.position.set(host.x, host.y, host.z);
        root.rotation.set(0, host.heading, 0);
      },
      setAppearance(id: AppearanceId) {
        if (disposed) return;
        const preset = context.appearances.find((candidate) => candidate.id === id) ?? APPEARANCE_PRESETS.find((candidate) => candidate.id === id);
        if (!preset) throw new Error(`unknown appearance '${id}'`);
        redraw(preset);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        for (const resource of resources) {
          resource.mesh.dispose(false, false);
          resource.material.dispose(false, true);
          resource.texture.dispose();
        }
        root.dispose(false, false);
      },
    };
    adapter.setAppearance("variant-a");
    return adapter;
  },
} satisfies CharacterAdapterFactory;

function drawPartTexture(texture: DynamicTexture, color: readonly [number, number, number], id: string, slot: SegmentDefinition["materialSlot"]): void {
  // DynamicTexture exposes a narrow Babylon interface; browser runtime supplies CanvasRenderingContext2D.
  const context = texture.getContext() as unknown as CanvasRenderingContext2D;
  const width = TEXTURE_PIXELS;
  context.clearRect(0, 0, width, width);
  const fill = `rgb(${Math.round(color[0] * 255)}, ${Math.round(color[1] * 255)}, ${Math.round(color[2] * 255)})`;
  const outline = "rgba(11, 15, 25, 0.88)";
  context.save();
  context.translate(width / 2, 0);
  context.beginPath();
  if (id === "head") ovalPath(context, 0, width * 0.52, width * 0.34, width * 0.43);
  else if (id === "hair") { ovalPath(context, 0, width * 0.28, width * 0.42, width * 0.3); context.rect(-width * 0.42, width * 0.28, width * 0.84, width * 0.22); }
  else if (id === "weapon") { context.moveTo(-width * 0.13, 0); context.lineTo(width * 0.13, 0); context.lineTo(width * 0.07, width * 0.92); context.lineTo(-width * 0.07, width * 0.92); context.closePath(); }
  else roundedRectPath(context, -width * 0.31, 0, width * 0.62, width * 0.96, width * 0.16);
  context.fillStyle = fill;
  context.fill();
  context.lineWidth = 5;
  context.strokeStyle = outline;
  context.stroke();
  if (slot === "cloth") {
    context.strokeStyle = "rgba(255,255,255,0.26)";
    context.lineWidth = 3;
    context.beginPath(); context.moveTo(-width * 0.24, width * 0.18); context.lineTo(width * 0.24, width * 0.18); context.stroke();
  }
  if (slot === "weapon") {
    context.fillStyle = "rgba(255,255,255,0.5)";
    context.fillRect(-width * 0.035, width * 0.1, width * 0.07, width * 0.54);
  }
  context.restore();
  texture.update(false);
}

function ovalPath(context: CanvasRenderingContext2D, x: number, y: number, radiusX: number, radiusY: number): void {
  const k = 0.55228475;
  context.moveTo(x + radiusX, y);
  context.bezierCurveTo(x + radiusX, y + radiusY * k, x + radiusX * k, y + radiusY, x, y + radiusY);
  context.bezierCurveTo(x - radiusX * k, y + radiusY, x - radiusX, y + radiusY * k, x - radiusX, y);
  context.bezierCurveTo(x - radiusX, y - radiusY * k, x - radiusX * k, y - radiusY, x, y - radiusY);
  context.bezierCurveTo(x + radiusX * k, y - radiusY, x + radiusX, y - radiusY * k, x + radiusX, y);
}

function roundedRectPath(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  const r = Math.min(radius, width / 2, height / 2);
  context.moveTo(x + r, y); context.lineTo(x + width - r, y); context.quadraticCurveTo(x + width, y, x + width, y + r);
  context.lineTo(x + width, y + height - r); context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  context.lineTo(x + r, y + height); context.quadraticCurveTo(x, y + height, x, y + height - r);
  context.lineTo(x, y + r); context.quadraticCurveTo(x, y, x + r, y);
  context.closePath();
}
