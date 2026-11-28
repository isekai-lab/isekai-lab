# material-hair-light-001

Bounded structured comparison for hair-only lighting. `preflight-001` preserves
the target-free semantic gate and ellipsoid proxy review. `candidate-001`
preserves the degree-2 SH and anisotropic-band control. `candidate-002` adds one
continuous learned appearance-normal proxy. `candidate-003` is the final paired
input test: an N-only head versus an explicit N, V, and N-dot-V head with the
candidate-002 normal field and SH frozen.

The models were fitted only to the four native cardinal R4 images. Existing
teachers are secondary style checks, not geometry truth or inference inputs.
The remaining twelve views are untrained and have no GT score. Existing
non-hair paint and external line masks are frozen controls; internal lines are
unchanged.

Open `index.html` directly for the self-contained offline Japanese comparison.
Exact executed commands and source snapshots are stored under each run. The
ellipsoid normal, tangent, and learned light are disclosed approximations, not
physical ground truth.
