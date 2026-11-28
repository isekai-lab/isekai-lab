# Cave study 02: floor material

Baseline `78a22acb8bc9308c` -> selected floor stage `f7f9bf7f21ca0a70`. User liked the first study's rock and authorized staged continuation. This step changes only the horizontal floor material/tint and physical floor UVs. Geometry, camera, light, rock, stairs, water, bridge and actor stay fixed.

- `index.html`: same-view comparison slider and landscape/portrait evidence.
- `scene.html`: frozen offline interactive floor-stage HTML; `baseline/scene.html` retains the prior stage.
- `candidate-01/`: original fresh captures; `candidate/` contains selected byte-identical copies and derived manifest.
- `candidate.patch`, `invariants.json`: bounded source difference, protected file hashes, camera matching and protected pixel samples.
- `pixel-sampling-note.json`: retains the limitations of a mixed bridge/floor pixel sample; no complete bridge pixel-identity claim.
- `asset-provenance.json`, `imagegen-prompt.txt`: original text-only generated floor material.
- `parent-review.json`, `validation.json`, `browser-qa.json`: visual decision and separate technical checks.

Baseline PNGs were reused only after source/HTML/PNG hash verification; they are not new captures. No ordinal score, generalization claim, real-device/GPU performance claim or formal adoption into the old six-view loop is made. Automatic runner remains stopped and old pending `interval-000003` is untouched.

Next selected stage is `../manual-cave-03-stairs/`. The floor HTML and evidence here remain immutable. Do not rebuild this snapshot from newer source without preserving its identity.
