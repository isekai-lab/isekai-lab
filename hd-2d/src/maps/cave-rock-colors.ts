import { StandardMaterial, Texture, type BaseTexture } from "@babylonjs/core";
import type { WorldHandle } from "./world.ts";
import rockFacePaletteUrl from "./assets/cave-rock-colors/rock-face-colors-v2.png";
import boulderPaletteUrl from "./assets/cave-rock-colors/boulder-colors-v2.png";

export type CaveRockStudyMode = "palette";

export type CaveRockColorCoverage = Readonly<{
  variant: CaveRockStudyMode;
  sourceImages: readonly Readonly<{ material: "caveModuleRock" | "caveBoulderRock"; input: string; inputSha256: string; output: string; outputSha256: string }> [];
  textureState: readonly Readonly<{ material: "caveModuleRock" | "caveBoulderRock"; uv: readonly [number, number, number, number, number]; samplingMode: number; wrap: readonly [number, number, number]; gammaSpace: boolean; level: number }> [];
  materialCount: number;
  meshCount: number;
  meshes: readonly string[];
}>;

export type CaveRockColorHandle = Readonly<{
  dispose: () => void;
  coverage: CaveRockColorCoverage;
}>;

const paletteByMaterial = {
  caveModuleRock: {
    url: rockFacePaletteUrl,
    output: "rock-face-colors-v2.png",
    outputSha256: "df50e8ee83f27329b29b0d5ad6207b27d32a4b7661c8847407e7c404773ff443",
    input: "cave-surface/rock-face-facets-v2.png (photo-derived CC0)",
    inputSha256: "9b5dcb147976d9f8cd4ac5b49dd6b24165f97770b2e8ea9898fc6c0e5e757bdf",
  },
  caveBoulderRock: {
    url: boulderPaletteUrl,
    output: "boulder-colors-v2.png",
    outputSha256: "54f7cc5b79ac04c74f49f19aed0c16a4647c083a85c2209a4b863c64fd222159",
    input: "cave-surface/boulder-facets-v2.png (photo-derived CC0)",
    inputSha256: "789a1ed3457dc35c75ef124c688fad80e46c83592002bef30c3936fd571bc64e",
  },
} as const;

function copyTextureState(source: Texture, target: Texture): void {
  const sourceWithWScale = source as Texture & { wScale?: number };
  const targetWithWScale = target as Texture & { wScale?: number };
  target.coordinatesIndex = source.coordinatesIndex;
  target.coordinatesMode = source.coordinatesMode;
  target.uOffset = source.uOffset;
  target.vOffset = source.vOffset;
  target.uScale = source.uScale;
  target.vScale = source.vScale;
  target.uAng = source.uAng;
  target.vAng = source.vAng;
  target.wAng = source.wAng;
  targetWithWScale.wScale = sourceWithWScale.wScale ?? 1;
  target.homogeneousRotationInUVTransform = source.homogeneousRotationInUVTransform;
  target.wrapU = source.wrapU;
  target.wrapV = source.wrapV;
  target.wrapR = source.wrapR;
  target.gammaSpace = source.gammaSpace;
  target.level = source.level;
  target.hasAlpha = source.hasAlpha;
  target.anisotropicFilteringLevel = source.anisotropicFilteringLevel;
}

/** Replaces only the two authored UV-atlas diffuse references, never geometry or materials. */
export function applyCaveRockColorStudy(world: WorldHandle, variant: CaveRockStudyMode): CaveRockColorHandle {
  const roleMaterials = new Map<"caveModuleRock" | "caveBoulderRock", StandardMaterial>();
  for (const mesh of world.root.getChildMeshes(false)) {
    if (mesh.material instanceof StandardMaterial && (mesh.material.name === "caveModuleRock" || mesh.material.name === "caveBoulderRock"))
      roleMaterials.set(mesh.material.name, mesh.material);
  }
  const originals = new Map<StandardMaterial, BaseTexture | null>();
  const replacements = new Set<Texture>();
  const textureState: Array<CaveRockColorCoverage["textureState"][number]> = [];
  const sourceImages: Array<CaveRockColorCoverage["sourceImages"][number]> = [];
  for (const [role, material] of roleMaterials) {
    const source = material.diffuseTexture;
    if (!(source instanceof Texture)) continue;
    const palette = paletteByMaterial[role];
    const replacement = new Texture(palette.url, world.root.getScene(), false, source.invertY, source.samplingMode);
    replacement.name = `cave-rock-colors-${role}-${variant}`;
    copyTextureState(source, replacement);
    originals.set(material, source);
    replacements.add(replacement);
    material.diffuseTexture = replacement;
    const sourceWithWScale = source as Texture & { wScale?: number };
    sourceImages.push({ material: role, input: palette.input, inputSha256: palette.inputSha256, output: palette.output, outputSha256: palette.outputSha256 });
    textureState.push({
      material: role,
      uv: [source.uScale, source.vScale, source.uOffset, source.vOffset, sourceWithWScale.wScale ?? 1],
      samplingMode: source.samplingMode,
      wrap: [source.wrapU, source.wrapV, source.wrapR],
      gammaSpace: source.gammaSpace,
      level: source.level,
    });
  }
  const meshes = world.root.getChildMeshes(false)
    .filter((mesh) => mesh.material instanceof StandardMaterial && originals.has(mesh.material))
    .map((mesh) => mesh.name);
  return {
    dispose: () => {
      for (const [material, original] of originals) material.diffuseTexture = original;
      for (const texture of replacements) texture.dispose();
    },
    coverage: {
      variant,
      sourceImages,
      textureState,
      materialCount: originals.size,
      meshCount: meshes.length,
      meshes,
    },
  };
}
