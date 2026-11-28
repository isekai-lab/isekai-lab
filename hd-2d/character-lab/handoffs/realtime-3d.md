# Session task: Runtime 3D

## Goal and ownership

Implement one initial technical cycle for `realtime-3d`. You own ONLY `hd-2d/character-lab/src/tracks/realtime-3d/` and `hd-2d/character-lab/work/realtime-3d/`. Read root AGENTS.md, lab AGENTS.md, lab README.md and `protocols/technical-v1.json` first. You are not alone in the checkout: preserve every other session's edits. Do not edit shared source, package/lockfiles, existing background or art outputs.

## Frozen common inputs

Verify every entry in `protocols/shared-inputs-v1.json` before starting. If it differs, preserve the current handoff and report drift to integration; do not silently rebase the comparison.

Read `src/contracts.ts`, `src/seed.ts`, `src/presets.ts` (`PRESENTATION_PRESET`, `orthographicHalfSpan`) and the actual shared host exports. Use `CHARACTER_SOURCE` (`humanoid-seed-v1`), `APPEARANCE_PRESETS` (`variant-a`, `variant-b`), `MOTION_CLIPS`, and `samplePose`. Record SHA-256 of shared inputs, the protocol, and your source artifacts before evaluation. This first cycle uses a schematic rigid-part humanoid; it does not claim to preserve the finished art. The two initial appearances are palette variants only; do not report geometry/garment-swapping or production avatar fitting as established.

Future adapter entry is `src/tracks/realtime-3d/adapter.ts`. Export:

```ts
export const adapterFactory = {
  id: "realtime-3d",
  async create(context) { /* return the typed adapter */ }
} satisfies CharacterAdapterFactory;
```

Import the actual type from `../../contracts.ts`. The host determines world placement/heading, camera, lighting and absolute timeline. Your adapter must apply frame.position and frame.heading to its root AFTER applying the local sampled pose; do not erase the supplied heading during pose reset. Do not start a private clock or accumulate animation per frame. Seeking the same clip time must produce the same pose regardless of playback history. Dispose all route-owned resources.

## Bounded implementation

Wrap the shared `createSeed3D` / `applySeedPose` implementation in the adapter lifecycle. Keep the canonical geometry, proportions, clip definitions and appearances unchanged in this first comparison; do not improve the model privately and compare it as if it were the same input. This is the runtime-3D reference for the common source.

Expose the real visible meshes as shadow casters, support all shared headings and absolute-time poses, and use scene lights supplied by the host. Avoid a new toon shader, skinning system or engine migration in this cycle. Test backward seeking and repeated create/dispose. Document that transform-node rigid parts do not establish production skeletal deformation or motion-retargeting success.

## One-cycle acceptance and evidence

1. Create `work/realtime-3d/cycle-001/plan.json` with question, baseline, fixed input hashes, bounded change, evaluation basis and decision rule. A missing baseline is explicitly unknown.
2. Implement the adapter and any method-local preparation scripts/assets. Do not run an open-ended optimization loop. Preserve failed outputs and retry records.
3. Run method-local meaningful tests, `npm run character:build -- --track realtime-3d`, and inspect the standalone HTML at desktop and portrait widths. Browser launching may need normal permissions; record an unavailable environment instead of inventing a pass.
4. Capture identical canonical timestamps/headings and changed-light/occlusion diagnostics. Write raw evidence and `evaluation.json`: capabilities, measured byte/memory/time values where actually available, visual observations, conditions, uncertainty and reviewer identity. Keep preparation cost outside runtime measurement. Label self-review; an independent reviewer must be fresh and see only permitted evidence.
5. Update `work/realtime-3d/SCORECARD.md` and `handoff.json`: source/current version, last completed operation, result and evidence links, candidate adopt/reject/defer/unknown with reason, unresolved issue, one next bounded plan and owner. Stop after the cycle. Do not select the winning global route.

Build output is `hd-2d/character-lab/dist/character-realtime-3d.html`. The common builder detects your adapter automatically. Shared build scripts and registry are read-only. Use `node --test <your-own-test-file>` for focused tests; run the lab typecheck when files are stable and report unrelated concurrent failures. Do not run broad background builds or deploy.

## Next research boundary

Later, compare a separate art-faithful model and real skin/bones or a rigid model where appropriate. Publish an approved common source version through integration before the prerender route uses it. Toon/limited-value shading and motion retargeting need separately measured hypotheses.

If the common foundation is incomplete or a required export is missing, report the exact blocker and save a waiting handoff; do not fill the gap by editing shared code.
