import type { AppearanceId, CharacterAdapter, CharacterAdapterFactory, CharacterFrame } from "../../contracts.ts";
import { applySeedPose, createSeed3D, samplePose } from "../../seed.ts";

/**
 * Runtime-3D reference adapter for the frozen rigid-part technical fixture.
 * It deliberately adds no geometry, animation clock, lighting, or material system.
 */
export const adapterFactory = {
  id: "realtime-3d",
  async create(context) {
    const seed = createSeed3D(context.scene);
    let disposed = false;

    const adapter: CharacterAdapter = {
      root: seed.root,
      shadowCasters: seed.meshes,
      setFrame(frame: CharacterFrame) {
        if (disposed) return;
        applySeedPose(seed, samplePose(frame.clipId, frame.clipTimeSeconds));
        // Pose reset touches the seed root. Reapply host-owned placement last.
        seed.root.position.set(frame.position.x, frame.position.y, frame.position.z);
        seed.root.rotation.set(0, frame.heading, 0);
      },
      setAppearance(id: AppearanceId) {
        if (!disposed) seed.applyAppearance(id);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        seed.dispose();
      },
    };
    return adapter;
  },
} satisfies CharacterAdapterFactory;
