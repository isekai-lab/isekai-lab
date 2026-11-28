import { Color3, StandardMaterial, Texture } from "@babylonjs/core";
import type { Material, Scene } from "@babylonjs/core";
import type { WorldHandle } from "./world.ts";
import pavingUrl from "./assets/cave-surface/paving-v1.png";
import woodUrl from "./assets/cave-surface/wood-v2.png";
import masonryUrl from "./assets/cave-surface/masonry-v1.png";
import rockFaceFacetsUrl from "./assets/cave-surface/rock-face-facets-v2.png";
import boulderFacetsUrl from "./assets/cave-surface/boulder-facets-v2.png";

type SurfaceRole = "paving" | "wood" | "masonry";

const surfaceUrls: Readonly<Record<SurfaceRole, string>> = {
  paving: pavingUrl,
  wood: woodUrl,
  masonry: masonryUrl,
};

function createSurfaceMaterial(scene: Scene, role: SurfaceRole, tint: string, repeats: number): StandardMaterial {
  const texture = new Texture(surfaceUrls[role], scene, false, false, Texture.TRILINEAR_SAMPLINGMODE);
  texture.name = `cave-surface-${role}-v1`;
  texture.wrapU = Texture.MIRROR_ADDRESSMODE;
  texture.wrapV = Texture.MIRROR_ADDRESSMODE;
  texture.uScale = repeats;
  texture.vScale = repeats;
  const material = new StandardMaterial(`cave-surface-${role}`, scene);
  material.diffuseTexture = texture;
  material.diffuseColor = Color3.FromHexString(tint);
  material.specularColor = Color3.Black();
  material.ambientColor = Color3.Black();
  return material;
}

/**
 * Rebinds only cave-world materials. Geometry, transforms, native rock UVs,
 * and the material families used by town/forest remain untouched.
 */
export function applyCaveSurfaceMaterials(world: WorldHandle): () => void {
  const scene = world.root.getScene();
  const paving = createSurfaceMaterial(scene, "paving", "#d1cbc0", 1.15);
  // Cave prism tops use world / 3.2 UVs. The existing path's immutable UVs
  // use world / 7.5, so this separate texture transform gives both the same
  // actor-relative paving feature size without rewriting any vertex UV data.
  const earthPaving = createSurfaceMaterial(scene, "paving", "#bbb3a7", 1.15);
  const pathPaving = createSurfaceMaterial(scene, "paving", "#c2bbb0", 2.6953125);
  const wood = createSurfaceMaterial(scene, "wood", "#d2bca3", .82);
  const masonry = createSurfaceMaterial(scene, "masonry", "#c7c4bc", 1.35);
  const replacements = new Map<string, Material>([
    ["masonry", masonry],
    ["caveStep", paving],
    ["wood", wood],
  ]);
  const rockTextures = new Map<string, string>([
    ["caveModuleRock", rockFaceFacetsUrl],
    ["caveBoulderRock", boulderFacetsUrl],
  ]);
  const originalRockTextures = new Map<StandardMaterial, Texture | null>();
  const derivedRockTextures = new Set<Texture>();

  for (const mesh of world.root.getChildMeshes(false)) {
    const rockUrl = mesh.material && rockTextures.get(mesh.material.name);
    if (rockUrl && mesh.material instanceof StandardMaterial && !originalRockTextures.has(mesh.material)) {
      const originalTexture = mesh.material.diffuseTexture as Texture | null;
      const texture = new Texture(rockUrl, scene, false, false, Texture.TRILINEAR_SAMPLINGMODE);
      texture.name = `${mesh.material.name}-facets-v2`;
      texture.wrapU = originalTexture?.wrapU ?? Texture.WRAP_ADDRESSMODE;
      texture.wrapV = originalTexture?.wrapV ?? Texture.WRAP_ADDRESSMODE;
      texture.uScale = originalTexture?.uScale ?? 1;
      texture.vScale = originalTexture?.vScale ?? 1;
      texture.uOffset = originalTexture?.uOffset ?? 0;
      texture.vOffset = originalTexture?.vOffset ?? 0;
      originalRockTextures.set(mesh.material, originalTexture ?? null);
      derivedRockTextures.add(texture);
      mesh.material.diffuseTexture = texture;
    }
    if (mesh.name.endsWith("-joined-path") && mesh.material?.name === "caveSoil") {
      mesh.material = pathPaving;
      continue;
    }
    if (mesh.name === "raised-destination-shelf-top") {
      mesh.material = paving;
      continue;
    }
    if (mesh.material?.name === "caveSoil") {
      mesh.material = earthPaving;
      continue;
    }
    const replacement = mesh.material && replacements.get(mesh.material.name);
    if (replacement) mesh.material = replacement;
  }

  return () => {
    for (const [material, texture] of originalRockTextures) material.diffuseTexture = texture;
    for (const texture of derivedRockTextures) texture.dispose();
    for (const material of new Set([...replacements.values(), paving, earthPaving, pathPaving])) material.dispose(true, true);
  };
}
