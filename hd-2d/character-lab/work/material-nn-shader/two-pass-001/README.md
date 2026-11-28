# material-two-pass-001

`candidate-001` is the immutable 400-step CPU PaintSurfaceMLP result.  It uses only frozen basis-001 Raw RGB and fixed encoded canonical XYZ, with the four admitted cardinal teacher/mask pairs. `line-review-001` is a separately frozen postpass, not a retrain: an alpha≥0.5, one-pixel dilation/erosion band composited with warm ink at 0.85 opacity.

Recorded commands used for the selected candidate and its postpass (their output directories are now frozen and must not be rerun in place):

```sh
.local/character-master/gs-refine/venv/bin/python -u hd-2d/character-lab/tools/material-nn-shader/two_pass/run.py --output hd-2d/character-lab/work/material-nn-shader/two-pass-001/candidate-001
.local/character-master/gs-refine/venv/bin/python -u hd-2d/character-lab/tools/material-nn-shader/two_pass/finish.py
```

To repeat training, invoke the original tool path above with `--output hd-2d/character-lab/work/material-nn-shader/two-pass-001/reproduction-run` instead. The exact snapshot is `candidate-001/source/run.py`; its `parents[5]` ROOT lookup assumes the original tool location, so the snapshot is an archival source record rather than a location-independent executable. The frozen postpass has fixed candidate/output paths; replay a separate copy with fresh paths rather than writing over `line-review-001`.

The candidate report records basis/teacher manifest bindings, checkpoint checks and Raw PNG identity. `line-review-001/report.json` records the postpass source and all 16 PNG recomposition checks. `provenance.json` adds the actual checkpoint/source/report hashes and final embedded-image hashes. `attempt-preflight-001` is retained unchanged as a failed pre-correction variant; the exterior-only contour in the candidate is also preserved but was replaced for display because of its white halo.

Open `index.html` offline. It embeds every displayed PNG and all scripts in a single file; there is no browser inference or network access. The four displayed teachers are the actual admitted targets (front S0-v2), not a previous S0 model prediction. `index-initial.html` preserves the initial viewer before the parent corrected its teacher reference, manual-angle playback, and packaging.

Regenerate the final viewer with `python3 hd-2d/character-lab/tools/material-nn-shader/two_pass/deliver.py`; `delivery-source.py` is its exact snapshot. `xyz-input-probe.json` records an additional finite-input test with RGB held fixed: all three encoded position axes affect the learned residual. This proves coordinate dependence, not unseen-view art quality. The small paint model is still much less detailed than R4/S0.

The report field `checks.training_seconds` includes inference and artifact creation after training. The 180-second cap applies only to the optimization loop and is checked after each complete step; 400 steps completed. The browser host was unavailable, so final UI validation executes the controller with DOM/timer stubs and validates embedded assets; actual browser layout remains unverified.
