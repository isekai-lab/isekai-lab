# Session task: Runtime 2D parts

## Goal and ownership

Implement one initial technical cycle for `parts-2d`. You own ONLY `hd-2d/character-lab/src/tracks/parts-2d/` and `hd-2d/character-lab/work/parts-2d/`. Read root AGENTS.md, lab AGENTS.md, lab README.md and `protocols/technical-v1.json` first. You are not alone in the checkout: preserve every other session's edits. Do not edit shared source, package/lockfiles, existing background or art outputs.

## Frozen common inputs

Verify every entry in `protocols/shared-inputs-v1.json` before starting. If it differs, preserve the current handoff and report drift to integration; do not silently rebase the comparison.

Read `src/contracts.ts`, `src/seed.ts`, `src/presets.ts` (`PRESENTATION_PRESET`, `orthographicHalfSpan`) and the actual shared host exports. Use `CHARACTER_SOURCE` (`humanoid-seed-v1`), `APPEARANCE_PRESETS` (`variant-a`, `variant-b`), `MOTION_CLIPS`, and `samplePose`. Record SHA-256 of shared inputs, the protocol, and your source artifacts before evaluation. This first cycle uses a schematic rigid-part humanoid; it does not claim to preserve the finished art. The two initial appearances are palette variants only; do not report geometry/garment-swapping or production avatar fitting as established.

Future adapter entry is `src/tracks/parts-2d/adapter.ts`. Export:

```ts
export const adapterFactory = {
  id: "parts-2d",
  async create(context) { /* return the typed adapter */ }
} satisfies CharacterAdapterFactory;
```

Import the actual type from `../../contracts.ts`. The host determines world placement/heading, camera, lighting and absolute timeline. Your adapter must apply frame.position and frame.heading to its root AFTER applying the local sampled pose; do not erase the supplied heading during pose reset. Do not start a private clock or accumulate animation per frame. Seeking the same clip time must produce the same pose regardless of playback history. Dispose all route-owned resources.

## Bounded implementation

Create a genuine articulated 2D cutout representation from the shared fixture's geometry/color roles. You may draw original schematic part textures with Canvas/code; this is not editing the existing illustration. Use transparent part images, explicit pivots/parent-child transforms and layer/depth rules. Render through the shared Babylon scene without replacing the host camera/lights. Reuse the shared pose/appearance identifiers, mapping 3D rotations to a documented limited 2D motion interpretation. Explicitly flag unsupported rotations/headings or missing hidden surfaces; do not silently stretch a whole-character image and call it articulated animation.

Both appearances must switch at runtime without replacing the movement controller. Record joint gaps and overlap/layer limitations. First prove the pipeline; no new image-generation call is needed in this technical cycle.

## One-cycle acceptance and evidence

1. Create `work/parts-2d/cycle-001/plan.json` with question, baseline, fixed input hashes, bounded change, evaluation basis and decision rule. A missing baseline is explicitly unknown.
2. Implement the adapter and any method-local preparation scripts/assets. Do not run an open-ended optimization loop. Preserve failed outputs and retry records.
3. Run method-local meaningful tests, `npm run character:build -- --track parts-2d`, and inspect the standalone HTML at desktop and portrait widths. Browser launching may need normal permissions; record an unavailable environment instead of inventing a pass.
4. Capture identical canonical timestamps/headings and changed-light/occlusion diagnostics. Write raw evidence and `evaluation.json`: capabilities, measured byte/memory/time values where actually available, visual observations, conditions, uncertainty and reviewer identity. Keep preparation cost outside runtime measurement. Label self-review; an independent reviewer must be fresh and see only permitted evidence.
5. Update `work/parts-2d/SCORECARD.md` and `handoff.json`: source/current version, last completed operation, result and evidence links, candidate adopt/reject/defer/unknown with reason, unresolved issue, one next bounded plan and owner. Stop after the cycle. Do not select the winning global route.

Build output is `hd-2d/character-lab/dist/character-parts-2d.html`. The common builder detects your adapter automatically. Shared build scripts and registry are read-only. Use `node --test <your-own-test-file>` for focused tests; run the lab typecheck when files are stable and report unrelated concurrent failures. Do not run broad background builds or deploy.

## Next research boundary

The subsequent art cycle can split the selected villager/hero into parts and complete hidden areas under a separate fixed art-preservation plan. That work has not been done by the technical proxy. Keep source originals immutable; follow image editing tool rules and provenance requirements when proposing that cycle.

If the common foundation is incomplete or a required export is missing, report the exact blocker and save a waiting handoff; do not fill the gap by editing shared code.
