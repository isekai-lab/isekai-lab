# Cave checkpoint — 2026-11-28

Final actual runtime content ID: `14655704c38a5efe`.

Open `index.html` for actual before/after comparison, or `maps.html?map=cave` for the frozen ordinary viewer. The main distribution `hd-2d/dist/maps.html?map=cave` is the live source build. `candidate/` contains the final six native captures; `baseline-native/` contains fresh captures of frozen59e4 on the same native Metal backend. Historical `baseline/` is the old SwiftShader capture and is not the new pixel-regression basis.

The primary production reference is ACQUIRE lead artist Mika Iizuka's UNREAL FEST EAST2018 lecture (see research.json): important-map screenshot paintovers and walk terrain dressed with modular assets. We kept the existing3D renderer, used an original paintover only as a target, and supplied real sculptural surfaces using Dario Barresi / Poly Haven Rock Face 01 (CC0). No original-game pixels/assets were embedded. Source files, license and checksum verification are retained. The generated static geometry can be reproduced with `node hd-2d/scripts/import-cave-rock.mjs`.

Parent actual-image review adopted this as visible form/material improvement beyond the rejected darkness-only baseline. This is not equivalent to finished Octopath art or user endorsement. Repeated seams, simple stair/masonry/lantern shapes, and less deliberate lighting remain. Real-phone GPU performance is unmeasured. No independent art score was obtained, and the previously denied external reviewer was not retried.

Important observed failures: RH-style triangle winding culled custom surfaces in Babylon LH space despite plausible explicit normals; uniform hole pixels exactly matched clearColor. Coplanar surfaces and self-shadow acne caused different diagonal artifacts. Turning shadows off isolated the latter. Opaque scaffold shells initially hid the human-authored rock faces. Final art evidence is the actual ordinary-map PNG pair, not the generated target or passing tests.

Checks and costs: validation.json, noncave-regression.json, browser-qa.json, comparison.json, and candidate-v11/ source/identity/support evidence. Landscape uses the prior camera; portrait intentionally tightens its view, so no same-camera/ordinal art comparison is claimed for portrait. Noncave timing from the control capture is not used as a performance comparison.

The unlimited runner remains stopped. Do not restart it, invent a new renderer, treat a paintover as runtime completion, or claim generalization from this one scene. Future art work should use actual user feedback and one visible reference-backed deficit. Preserve unrelated character work and all prior evidence.
