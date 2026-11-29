# Shape from semantic cells

Use for a user-requested cell/tile/heightfield geometry pipeline. Treat grid data as design fields: support, height, region type and boundary relationships. A regular input does not require a square output silhouette. Keep material/texture work separate when another session owns it; freeze the texture source for geometry comparisons.

## Decisions that change the shape

- Classify what each boundary means. Same-support cells form a continuous surface. A high exposed boundary can form a cliff; a bank meets a lower water surface; masonry may retain intentional straight edges. Current material IDs can serve as semantic labels, but do not infer arbitrary physical height from a color change.
- Reconstruct connected exterior contours, including holes and concavities. Apply contour interpolation at the region level rather than adding independent rounded blocks or scattering decorative rocks. Protect thin supports, separate regions and openings when smoothing.
- Carry the authored heightfield into the reconstructed top surface. The top and cliff rim must use identical positions. Across a material change, vertices can be separate for shading/UV purposes while their positions coincide.
- Derive outside from the oriented local boundary. A region centroid cannot define outside for a bay, concavity or hole. Shared contour endpoints need the same displacement at every wall ring; use a continuous local exterior field for strata and ledges.
- Keep geological relief in world units or proportional to cliff height. A denser grid should refine sampling, not shrink every cliff feature into fine corrugation. Use authored regional height/width relationships for large masses; reserve small variation for chips and erosion.
- Water may continue slightly underneath opaque bank solids at a lower Y. This prevents a smoothed shoreline from exposing missing triangular water wedges without requiring another row of square bank tiles.

## Evaluate geometry before appearance

Inspect silhouette, height, normal and wireframe views with a frozen texture implementation. Compare one natural ledge and a different mask with a concavity/hole and height gradient. Check continuity, support width, openings, local face orientation and deterministic regeneration. A normal diagnostic can reveal cell-column repetition that a busy texture conceals.

Cubic contour interpolation can turn square steps into a periodic sequence of soft vertical flutes. Inspect the cadence at the scale of several cells, not only continuity at one edge. A method name (marching squares, smoothing, procedural strata) is not evidence of natural geology. The supplied target needs purposeful overlap, connected shelves and large/medium/small plane relationships. Preserve failed renders, and mark a gap-free but still patterned mesh as an intermediate checkpoint.

## Evidence and limits of this revision

[Shape iteration 01](../../../terrain-pipeline/iterations/target-01/) exposed missing wall faces from centroid-based orientation. Local contour normals removed those slots in the cave map and a different ring/hole fixture. The repaired normal views still showed cell-scale columns. In iteration 02, region interpolation improved continuous rims, but an independent geometry reviewer deferred it because repeated vertical scallops and extruded flat pads remained. Region-scale shaping is the next hypothesis; interpolation alone has not established natural rock volume. No claim of target parity or general skill-version improvement follows from the compiler tests.

Fresh primary research for the next contour trial is recorded in [iteration 02](../../../terrain-pipeline/iterations/target-02/research.json): [Nature Architects' pixel-to-contour implementation](https://nature-architects.com/blog/2424/), [Catlike Coding's editable-grid triangulation](https://catlikecoding.com/unity/tutorials/marching-squares/), and [the Drops author's account of remaining grid artifacts](https://blog.oimo.io/2025/01/09/drops/). These support candidate techniques and failure checks; they do not establish this renderer's art quality.

## Authored cross-sections: current checkpoint

[Iteration 03](../../../terrain-pipeline/iterations/target-03/) replaced generic wall rings with authored descent/world-offset knots, constrained by local solid/void clearance. Shared knot positions and separate crease normals made nonvertical planes, ledges and recesses visible in normal diagnostics. An independent reviewer adopted this bounded geometry capability while deferring target art.

Applying the same section around an entire perimeter produced repeated collars and pillars. The next hypothesis is selective section events on semantic boundary runs (major corners, concavities and height junctions), with quiet plain descent elsewhere. Do not turn this into a universal requirement or call the section family natural geology without its own image review.


## Broad region design before sparse event tuning

[Iteration 04](../../../terrain-pipeline/iterations/target-04/review.json) tested the selective-event hypothesis above. Physical run grouping and event caps worked technically, but the actual images lost most useful cliff-section volume and exposed simple extrusions. All variants were rejected by the independent reviewer. Event counts and a quiet perimeter are not art acceptance. Do not keep tuning selection thresholds on an unchanged layout as a substitute for redesigning its large masses.

[Iteration 05](../../../terrain-pipeline/iterations/target-05/) changed connected natural-region silhouettes and broad height planes, then assigned distinct broad cut/taper/buttress/shelf sections per region instead of the same multi-band section everywhere. The independent reviewer adopted this shape direction narrowly: ridges, receding ledges and height hierarchy became readable while universal thin collars decreased. Long extruded walls and periodic vertical scallops remain. This is evidence for a local design technique, not proof of generalization to new maps or target parity. The composition/resolution changed; do not call it a pixel-aligned comparison.

For the next attempt, establish the connected large silhouettes and broad face transitions first. Preserve useful nonvertical volume when reducing detail. A length-ranked boundary event system alone cannot infer the authored composition. Use actual normals/height images to decide whether a feature has useful physical width and visible support, rather than counting generated events.

Technical safeguards from the separate holed fixture: compare event-cut spacing with the mesh welding precision before splitting a boundary; sub-micron residual faces can collapse after welding. Reversal protection must inspect every nonzero displaced ring, including the base when plain descent insets it. These checks establish mesh validity only.

User ideas retained for future tests: continuous sub-cell noise with rock/soil-specific softness, and material-boundary integration through thin soil caps, rounded exposed edges or deposits. Treat them as unverified hypotheses. Shared field positions must remain coincident at a material boundary; texture blending and geometric support are separate responsibilities when owned by different sessions.


## Round a local exposed rim after large forms are accepted

[Iteration 06](../../../terrain-pipeline/iterations/target-06/) kept the accepted large-form map, input heights, masks, objects, XZ footprint and deep wall rings fixed. An inward physical-distance band rounded the top-to-cliff joint by lowering its edge. The same cached position field moved top and wall rim together; soil used a wider lip than rock. Actual normal/material views and a separate holed fixture supported local adoption. The independent reviewer still saw a uniform rounded belt and the existing vertical scallops. Do not call this finished natural geology or material blending.

Preserve broad cut faces and deliberate masonry edges. Keep edge width in world units and limit drop on low supports so the first wall band cannot invert. Snapshot original heights before moving shared objects and cache the displacement field, so a vertex referenced by multiple polygons cannot descend repeatedly. If boundary processing inserts a new point, recover its original height from the original edge before building unchanged lower rings. These are topology safeguards, not art scores.

A rounded top can carry soil geometry down an exposed rock lip. Distinguish that from color/texture blending between coplanar top materials. Exported input heightmaps remain the design field; the mesh contains the derived rounding. Keep geometry and appearance ownership explicit.

For a small edge change, retain aligned closeups in normal and material modes and provide an accessible preview URL. Iteration06 introduced this comparison after the user could not locate the previous change in a full scene. Its desktop/portrait page and toggle were verified, but user comprehension and generalization remain unmeasured.

## 08: camera-space descent and ceiling — experimental, not adopted

[Final review](../../../terrain-pipeline/iterations/target-08/review.json) compares a fixed authored camera with the previous rising ground, a broad descending variant, and a repaired set of thin staggered shelves. Lowering far height samples alone left broad upper faces blocking the vista; continuous tall sidewalls made a box. Narrowing shelves and ending walls near the camera revealed at least three depth groups while retaining the route. The result still read as stacked horizontal plates, so default adoption was deferred.

Use the camera ground-depth direction, projected visible gaps, lateral support, and route visibility as separate checks. A numeric descending sequence is insufficient. Variable lower fields and stable-footprint caps can describe hanging ceilings; conservative camera cutaway removes only designated chunks and retains full exported geometry. These are tested capabilities, not proof of target art quality or cross-keyword generalization. Skill0.8 adds this failure guard; no new-keyword validation has been run.

## 09: cave-specific upstream voids before tiled output

User feedback identified missing walls and slab repetition as a representation issue. [Study09](../../../terrain-pipeline/iterations/target-09/review.json) authors six chambers and three rifts in a shared scalar rock/air field; a common isosurface is generated before role/material/chunk classification. Actual combined cavity output has one connected surface, zero open/nonmanifold edges and no degenerate triangles. Column projection retains up to three air intervals per location; TMJ stores floor/ceiling properties, and the original source remains necessary.

This validates structure, not target art. Independent images still showed smooth box-like masses, obscured distant recession, lower plate-like volumes and sawtooth camera cuts. Do not promote a negative-space model merely because it is manifold. Next evaluate a coherent view section under fixed physical geometry, then deliberate geological profiles. Skill0.9 changes the upstream representation choice; no fresh-keyword generalization is claimed.

## 10: source geometry and display policy are separate

User inspection exposed unintuitive disappearing banks and black river ends in09. Code used role-from-normal selection followed by projected AABB whole-chunk hiding; it was not exact occlusion. The water rectangle also missed known negative-field locations. [Study10](../../../terrain-pipeline/iterations/target-10/review.json) kept the cave mesh digest exact, locked the view, used a continuous world section and filled the connected river slice plus under-bank padding. Independent review adopted the diagnostic view and water repair only. A sampled rock cap made a large board obscuring the route and was rejected as default.

The fixed view revealed remaining source problems: a round-box cave, lower plate-like body and far comb-pattern. Do not treat a nicer visibility policy as proof of a better cave generator. Keep an approved visual reference, test visible supports and fluid coverage, and diagnose source extraction before adding detail. Skill0.10 adds this evaluation guard; no new-keyword generalization is claimed.

## 12: unified solid rock masses and visible depth are different checks

[Study12](../../../terrain-pipeline/iterations/target-12/independent-review.json) restores polygon-footprint rock inside a connected void field. Side-anchored, bottom-expanded spurs give a common closed manifold instead of separate slabs. Sampled sightlines found visible caps on all five descending ledges, but independent image review still read a broad flat rear wall with attached protrusions; distant groups did not separate clearly. Preserve the technical capability and free-camera/reset tools while deferring natural-cave art adoption.

Design large shelf silhouettes and their projected gaps before filling a long hall with ledges. A longer cavity, decreasing numeric tops, and point visibility are insufficient by themselves. The first12 blockout hid intermediate ledges behind the near-room floor; moving the start of the deep cut forward exposed more, while a separate continuous river divide retained the bank. This was a local camera/layout trial, not a new-keyword generalization.

## 13: protect a pedestrian lane, then free the surrounding shape

[Study13](../../../terrain-pipeline/iterations/target-13/review.json) fixes six routes before adding smooth height-dependent rock offsets, curved wall-to-ceiling coves, upper nonwalkable strata and low foreground framing. The initial mesh audit caught a sideways stair step, missed lane-edge support at coarse resolution, and a genuine foreground-mass bottom tangency. The repairs route the approach in front of the stair, separate laneWidth from a wider field protection width, and extend the foreground mass into solid riverbed. Exact and rounded topology checks agree on a closed single interface after repair.

969 samples on actual mesh/prop supports plus headroom and obstacle checks pass. This is sampled design validation, not a full character controller or swept-capsule proof. Wider allowance visibly thickened the banks and narrowed the river; do not treat that cost as an automatic artistic improvement. Native images confirm coves, overhangs and low framing, while flat plates and broad rear walls remain art limitations. Keep the route constraints fixed while composing later geological masses; no new-keyword generalization is claimed.
