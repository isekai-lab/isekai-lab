# isekai-lab integration

Run commands from the repository root. Read `AGENTS.md`, `hd-2d/README.md`, `docs/hd2d-experiment-plan-2026-11.md`, and `hd-2d/iterations/state.json` / `SCORECARD.md` when present. The canonical skill lives at `hd-2d/skills/hd2d-background-map/`; preserve a snapshot/hash in each evaluated cycle.

## Production surfaces

- `hd-2d/src/contracts/index.ts`: typed map, placement, environment, and walking contracts.
- `hd-2d/src/maps/definitions.ts`: deterministic place data, routes, raised terrain, bridges, stairs, lights, and camera targets.
- `hd-2d/src/maps/world.ts`: geometry and render construction; `materials.ts`: original procedural material families; `walk.ts`: supporting and passable surfaces.
- `hd-2d/src/common/` and `entries/maps.ts`: viewer and benchmark integration. Keep characters and unrelated work outside a bounded background change.

The current map-ID union and visual-capture CLI cover town/forest/cave, **not village**. For a genuinely new map, inspect all ID registries, viewer choices, spawn/walk contracts, tests, camera defaults, and capture coverage. Add a distinct entry or deliberately selected variant with its own identity; never label town screenshots as village evidence. A new composition/preset needs a separate comparison basis. This skill supplies the design/implementation workflow, not a prebuilt keyword renderer.

## One bounded cycle

1. Read the current handoff with `npm run hd2d:iterate -- status`. For a new cycle, create a unique plan using `hd-2d/visual-loop/cycle-plan.example.json`, then `npm run hd2d:iterate -- start --plan PATH`. If an interval was interrupted, inspect its state and evidence before `halt`/`resume`; no command should blindly rerun completed evaluation.
2. Freeze the current HTML/source identity and the brief, skill snapshot, rubric, anchors, camera/time/viewport/preset, decision rule, and allowed files. Use `hd-2d/visual-loop/README.md` for capture→packet→independent review→comparison commands. The controller records work; it does not perform these steps itself.
3. Implement, `npm run hd2d:build -- --page maps`, and capture before/after views under the same conditions. Save raw benchmark JSON and PNGs. The established regression set is three maps × landscape standard / portrait light, DPR1, preset2, static0. Extend coverage explicitly for new maps rather than pretending the existing six measure them.
4. Parent reviews actual images, independent criterion evidence, blockers, HTML size, and scene cost; finish with a hashed evidence record and a concrete next action/owner. Use the finish schema in `hd-2d/visual-loop/iteration-README.md`. Missing measurement stays unknown. No automatic deployment follows adoption.

Required project checks: `npm run build`, `npm test`, `npm run typecheck`; for background changes also `npm run hd2d:build`, `npm run hd2d:typecheck`, and `npm run hd2d:test`. Use `npm run cf:check` when checking distribution/authentication. Keep the HTML standalone/offline and asset provenance explicit. Headless SwiftShader timing and a portrait viewport are not real-phone/GPU measurements.

## Teach the skill from use

Snapshot before implementation. After evaluation, link the observed failure/success to a precise instruction change, or explicitly retain the version if evidence does not justify a change. Score art under the frozen art rubric; evaluate the skill separately with fresh keyword tasks. A structure validator checks packaging only. Preserve rejection evidence and the last valid baseline. After a failed bounded attempt, choose a finite repair or leave a waiting/failed handoff; do not accumulate retries as proof of improvement.
