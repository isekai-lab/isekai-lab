import { Color3, InstancedMesh, Material, StandardMaterial } from "@babylonjs/core";
import type { WorldHandle } from "./world.ts";
import { applyCaveSurfaceMaterials } from "./cave-surface-materials.ts";
import { applyCaveFloorReliefStudy, type CaveFloorReliefCoverage, type CaveFloorStudyMode } from "./cave-floor-relief.ts";
import { applyCaveRockColorStudy, type CaveRockColorCoverage, type CaveRockStudyMode } from "./cave-rock-colors.ts";

export type CaveSurfaceStudyMode = "clay" | "lit" | "normal";

export type CaveNormalMapCoverage = Readonly<{
  map: "RockFace_01_nor_gl_1k" | "none";
  materialCount: number;
  meshCount: number;
  excluded: readonly string[];
}>;

export type CaveSurfaceStudyHandle = Readonly<{
  dispose: () => void;
  normalMapCoverage: CaveNormalMapCoverage;
  floorRelief: CaveFloorReliefCoverage | undefined;
  rockColorCoverage: CaveRockColorCoverage | undefined;
}>;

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
    // RawTexture.clone() allocates a new GPU InternalTexture before replacing
    // it with the source internal texture, orphaning the allocation. Detach all
    // texture slots so StandardMaterial clones material state only. This also
    // avoids the permanently-unready inherited clone of DynamicTexture.
    source.diffuseTexture = null;
    source.ambientTexture = null;
    source.opacityTexture = null;
    source.reflectionTexture = null;
    source.emissiveTexture = null;
    source.specularTexture = null;
    source.bumpTexture = null;
    source.lightmapTexture = null;
    source.refractionTexture = null;
    material = source.clone(name);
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

/**
 * Creates material-only cave comparison variants after the accepted cave
 * surface rebind. Meshes keep their transforms, geometry, normals and UVs.
 */
export function applyCaveSurfaceStudy(
  world: WorldHandle,
  mode: CaveSurfaceStudyMode,
  floorStudy?: CaveFloorStudyMode,
  rockStudy?: CaveRockStudyMode,
): CaveSurfaceStudyHandle {
  const disposeAcceptedSurfaceMaterials = applyCaveSurfaceMaterials(world);
  const activeFloorStudy = mode === "lit" ? floorStudy : undefined;
  const activeRockStudy = mode === "lit" && activeFloorStudy === "palette" ? rockStudy : undefined;
  // The floor pass receives the accepted cave bindings first; its owned
  // materials are then safely cloned with the rest of this diagnostic stage.
  const floorReliefHandle = activeFloorStudy ? applyCaveFloorReliefStudy(world, activeFloorStudy) : undefined;
  const rockColorHandle = activeRockStudy ? applyCaveRockColorStudy(world, activeRockStudy) : undefined;
  // Snapshot before assigning any clone. InstancedMesh.material proxies its
  // source mesh, so reading and writing in one pass otherwise creates a
  // clone-of-clone chain after the source mesh is changed.
  const bindings = world.root.getChildMeshes(false).flatMap((mesh) =>
    mesh.material instanceof StandardMaterial ? [{ mesh, source: mesh.material }] : []
  );
  const clones = new Map<StandardMaterial, StandardMaterial>();
  let normalMaterialCount = 0;
  let normalMeshCount = 0;

  for (const { source } of bindings) {
    if (clones.has(source)) continue;
    const material = cloneMaterialSharingTextures(source, `${source.name}-surface-study-${mode}`);
    clones.set(source, material);
    if (mode === "clay") {
      // clone() retains alpha/culling/transparency/render-presence flags.
      material.diffuseTexture = null;
      material.diffuseColor = Color3.FromHexString("#777777");
      material.emissiveTexture = null;
      material.emissiveColor = Color3.Black();
      material.useEmissiveAsIllumination = false;
      material.linkEmissiveWithDiffuse = false;
      material.ambientColor = Color3.Black();
      material.ambientTexture = null;
      material.lightmapTexture = null;
    }
    // Lit and clay isolate ordinary direct/fill lighting. Normal restores
    // exactly the already-imported Rock Face GL normal, never a generated map.
    material.disableLighting = false;
    // Legacy study variants retain their exact normal-map behavior. Only the
    // explicitly inserted floor bindings carry their own bump map through lit.
    material.bumpTexture = mode === "lit" && activeFloorStudy && source.name.includes("-floor-relief-")
      ? source.bumpTexture
      : mode === "normal" && source.name === "caveModuleRock"
        ? source.bumpTexture
        : null;
    material.reflectionTexture = null;
    material.specularColor = Color3.Black();
    material.specularPower = 0;
    if (mode === "normal" && material.bumpTexture) normalMaterialCount += 1;
  }

  for (const { mesh, source } of bindings) {
    const material = clones.get(source)!;
    // An instance automatically observes its source mesh's replacement.
    if (!(mesh instanceof InstancedMesh)) mesh.material = material;
    if (mode === "normal" && material.bumpTexture) normalMeshCount += 1;
  }

  return {
    dispose: () => {
      // Texture wrappers created during cloning were detached and disposed
      // immediately; shared source textures stay with the world/surface owner.
      for (const material of clones.values()) material.dispose();
      rockColorHandle?.dispose();
      floorReliefHandle?.dispose();
      disposeAcceptedSurfaceMaterials();
    },
    normalMapCoverage: {
      map: mode === "normal" && normalMaterialCount ? "RockFace_01_nor_gl_1k" : "none",
      materialCount: normalMaterialCount,
      meshCount: normalMeshCount,
      excluded: ["Boulder_01 (no supplied normal map)"],
    },
    floorRelief: floorReliefHandle?.coverage,
    rockColorCoverage: rockColorHandle?.coverage,
  };
}
