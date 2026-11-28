import { Color3, Mesh, RawTexture, StandardMaterial, Texture, type BaseTexture } from "@babylonjs/core";
import type { WorldHandle } from "./world.ts";
import floorDiffuseUrl from "./assets/cave-floor-relief/cobblestone_floor_001_diff_1k.jpg";
import floorPaletteDiffuseUrl from "./assets/cave-palette/floor-stone-colors-v1.png";
import { CAVE_FLOOR_NORMAL_HEIGHT, CAVE_FLOOR_NORMAL_HEIGHT_WIDTH } from "./assets/cave-floor-relief/normal-height-data.ts";

export type CaveFloorStudyMode = "color" | "normal" | "parallax" | "palette";

export type CaveFloorReliefCoverage = Readonly<{
  source: "Poly Haven cobblestone_floor_001 (Rob Tuytel, CC0, 2.4 m)";
  sourceHashes: Readonly<{ diffuseSha256: string; normalSha256: string; displacementSha256: string; packedRgba8Sha256: string }>;
  outputAlbedo: Readonly<{ kind: "original-cc0" | "imagegen-derivative"; name: string; sha256: string }>;
  variant: CaveFloorStudyMode;
  normalMap: boolean;
  heightInNormalAlpha: boolean;
  normalStrength: number;
  parallaxScaleBias: number | null;
  materialCount: number;
  meshCount: number;
  meshes: readonly string[];
  uvTransforms: readonly Readonly<{ mesh: string; uScale: number; vScale: number; uOffset: number; vOffset: number }> [];
}>;

export type CaveFloorReliefHandle = Readonly<{
  dispose: () => void;
  coverage: CaveFloorReliefCoverage;
}>;

const floorMeshNames = new Set([
  "south-approach-shelf-top",
  "middle-route-shelf-top",
  "raised-destination-shelf-top",
  "dirt-joined-path",
]);

function cloneMaterialSharingTextures(source: StandardMaterial, name: string): StandardMaterial {
  const textures = {
    diffuse: source.diffuseTexture,
    ambient: source.ambientTexture,
    opacity: source.opacityTexture,
    reflection: source.reflectionTexture,
    emissive: source.emissiveTexture,
    specular: source.specularTexture,
    bump: source.bumpTexture,
    lightmap: source.lightmapTexture,
    refraction: source.refractionTexture,
  };
  let material: StandardMaterial;
  try {
    // RawTexture.clone() allocates a GPU InternalTexture before replacing it
    // with the source internal texture, orphaning the first allocation. Clone
    // material state with texture slots detached, then share the owned sources.
    source.diffuseTexture = null;
    source.ambientTexture = null;
    source.opacityTexture = null;
    source.reflectionTexture = null;
    source.emissiveTexture = null;
    source.specularTexture = null;
    source.bumpTexture = null;
    source.lightmapTexture = null;
    source.refractionTexture = null;
    material = source.clone(name) as StandardMaterial;
  } finally {
    source.diffuseTexture = textures.diffuse;
    source.ambientTexture = textures.ambient;
    source.opacityTexture = textures.opacity;
    source.reflectionTexture = textures.reflection;
    source.emissiveTexture = textures.emissive;
    source.specularTexture = textures.specular;
    source.bumpTexture = textures.bump;
    source.lightmapTexture = textures.lightmap;
    source.refractionTexture = textures.refraction;
  }
  material.diffuseTexture = textures.diffuse;
  material.ambientTexture = textures.ambient;
  material.opacityTexture = textures.opacity;
  material.reflectionTexture = textures.reflection;
  material.emissiveTexture = textures.emissive;
  material.specularTexture = textures.specular;
  material.bumpTexture = textures.bump;
  material.lightmapTexture = textures.lightmap;
  material.refractionTexture = textures.refraction;
  return material;
}

function copyUvTransform(source: Texture | null, target: Texture): void {
  target.coordinatesIndex = source?.coordinatesIndex ?? 0;
  target.coordinatesMode = source?.coordinatesMode ?? Texture.EXPLICIT_MODE;
  target.uOffset = source?.uOffset ?? 0;
  target.vOffset = source?.vOffset ?? 0;
  target.uScale = source?.uScale ?? 1;
  target.vScale = source?.vScale ?? 1;
  target.uAng = source?.uAng ?? 0;
  target.vAng = source?.vAng ?? 0;
  target.wAng = source?.wAng ?? 0;
  target.homogeneousRotationInUVTransform = source?.homogeneousRotationInUVTransform ?? false;
}

function floorDiffuseTexture(world: WorldHandle, source: Texture | null, variant: CaveFloorStudyMode): Texture {
  const isPalette = variant === "palette";
  const texture = new Texture(isPalette ? floorPaletteDiffuseUrl : floorDiffuseUrl, world.root.getScene(), false, false, Texture.TRILINEAR_SAMPLINGMODE);
  texture.name = isPalette ? "cave-floor-palette-stone-colors-v1" : "cave-floor-relief-cobblestone-floor-001-diff-1k";
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.hasAlpha = false;
  copyUvTransform(source, texture);
  return texture;
}

function floorNormalHeightTexture(world: WorldHandle, source: Texture | null): RawTexture {
  const texture = RawTexture.CreateRGBATexture(
    CAVE_FLOOR_NORMAL_HEIGHT,
    CAVE_FLOOR_NORMAL_HEIGHT_WIDTH,
    CAVE_FLOOR_NORMAL_HEIGHT_WIDTH,
    world.root.getScene(),
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  texture.name = "cave-floor-relief-cobblestone-floor-001-nor-gl-height-alpha-1k";
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.gammaSpace = false;
  // Alpha carries height for Babylon parallax; it is never material opacity.
  texture.hasAlpha = false;
  copyUvTransform(source, texture);
  return texture;
}

/**
 * Replaces only the authored horizontal walk tops after cave surface binding.
 * It never modifies mesh data, wall materials, instances, or source textures.
 */
export function applyCaveFloorReliefStudy(world: WorldHandle, variant: CaveFloorStudyMode): CaveFloorReliefHandle {
  const bindings = world.root.getChildMeshes(false).flatMap((mesh) =>
    mesh instanceof Mesh && floorMeshNames.has(mesh.name) && mesh.material instanceof StandardMaterial
      ? [{ mesh, source: mesh.material }]
      : [],
  );
  const materials = new Map<StandardMaterial, StandardMaterial>();
  const ownedTextures = new Set<BaseTexture>();

  for (const { source } of bindings) {
    if (materials.has(source)) continue;
    const material = cloneMaterialSharingTextures(source, `${source.name}-floor-relief-${variant}`);
    const sourceTexture = source.diffuseTexture instanceof Texture ? source.diffuseTexture : null;
    const diffuse = floorDiffuseTexture(world, sourceTexture, variant);
    material.diffuseTexture = diffuse;
    ownedTextures.add(diffuse);
    material.disableLighting = false;
    material.reflectionTexture = null;
    material.specularColor = Color3.Black();
    material.specularPower = 0;
    material.useParallax = false;
    material.useParallaxOcclusion = false;
    if (variant === "normal" || variant === "parallax") {
      const normalHeight = floorNormalHeightTexture(world, sourceTexture);
      normalHeight.level = 1;
      material.bumpTexture = normalHeight;
      // The prism tops are U=x/3.2, V=z/3.2, N=+Y; joined-path UVs reduce to
      // the same +X/+Z basis after their retained source scale. Babylon's
      // cotangent TBN receives (+1,+1) with both flags false. The supplied
      // GL normal correlates R with -dH/dcolumn (+.7112) and G with +dH/drow
      // (+.7435), while RawTexture maps +V to decoded +row: flip Y only.
      material.invertNormalMapX = false;
      material.invertNormalMapY = true;
      ownedTextures.add(normalHeight);
      if (variant === "parallax") {
        material.useParallax = true;
        material.useParallaxOcclusion = true;
        material.parallaxScaleBias = .015;
      }
    }
    else material.bumpTexture = null;
    materials.set(source, material);
  }

  for (const { mesh, source } of bindings)
    mesh.material = materials.get(source)!;

  return {
    dispose: () => {
      for (const material of materials.values()) material.dispose(false, false);
      for (const texture of ownedTextures) texture.dispose();
    },
    coverage: {
      source: "Poly Haven cobblestone_floor_001 (Rob Tuytel, CC0, 2.4 m)",
      sourceHashes: {
        diffuseSha256: "893d3e7b4506c5935cbc6aca5b914d637bd4464484bcaa5d69e2ee205bb9ae9c",
        normalSha256: "f5c92ea5f9d09c35fee6f75884f4496a61a08ac0a1fe427d5a1ae7d1e15c4280",
        displacementSha256: "e0343391a1e427142c8ead671625fe8bdb1843c60360cb9562a9f65bebfb3a1b",
        packedRgba8Sha256: "f03d0a1567f83837ca46b01db3ec4826afb66441105d906ef53eab4f472397e1",
      },
      outputAlbedo: variant === "palette"
        ? { kind: "imagegen-derivative", name: "floor-stone-colors-v1.png", sha256: "752fc913446b23ef936c649d0efe1ab1b64f0899d35964e1b72ec94013a49a61" }
        : { kind: "original-cc0", name: "cobblestone_floor_001_diff_1k.jpg", sha256: "893d3e7b4506c5935cbc6aca5b914d637bd4464484bcaa5d69e2ee205bb9ae9c" },
      variant,
      normalMap: variant === "normal" || variant === "parallax",
      heightInNormalAlpha: variant === "parallax",
      normalStrength: variant === "normal" || variant === "parallax" ? 1 : 0,
      parallaxScaleBias: variant === "parallax" ? .015 : null,
      materialCount: materials.size,
      meshCount: bindings.length,
      meshes: bindings.map(({ mesh }) => mesh.name),
      uvTransforms: bindings.map(({ mesh, source }) => ({
        mesh: mesh.name,
        uScale: source.diffuseTexture instanceof Texture ? source.diffuseTexture.uScale : 1,
        vScale: source.diffuseTexture instanceof Texture ? source.diffuseTexture.vScale : 1,
        uOffset: source.diffuseTexture instanceof Texture ? source.diffuseTexture.uOffset : 0,
        vOffset: source.diffuseTexture instanceof Texture ? source.diffuseTexture.vOffset : 0,
      })),
    },
  };
}
