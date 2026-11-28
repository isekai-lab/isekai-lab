import { TransformNode } from "@babylonjs/core";
import type { AppearanceId, CharacterAdapter, CharacterFrame } from "./contracts.ts";
import { applySeedPose, createSeed3D, samplePose } from "./seed.ts";
import type { AdapterContext } from "./contracts.ts";

/** The only built-in route: a clearly technical rendering of the shared proxy. */
export async function createSharedFixtureAdapter(context: AdapterContext): Promise<CharacterAdapter> {
  const seed = createSeed3D(context.scene);
  let disposed = false;
  return {
    root: seed.root,
    shadowCasters: seed.meshes,
    setFrame(frame: CharacterFrame) {
      if (disposed) return;
      applySeedPose(seed, samplePose(frame.clipId, frame.clipTimeSeconds));
      seed.root.position.set(frame.position.x, frame.position.y, frame.position.z);
      seed.root.rotation.set(0, frame.heading, 0);
    },
    setAppearance(id: AppearanceId) { if (!disposed) seed.applyAppearance(id); },
    dispose() { if (!disposed) { disposed = true; seed.dispose(); } },
  };
}
