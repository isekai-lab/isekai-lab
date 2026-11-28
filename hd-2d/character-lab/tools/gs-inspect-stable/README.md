# Current-camera synchronized GS inspection

Fork of the master-004 targeted inspector. It supports any frozen pose manifest
and retains the paired gallery workflow. Every capture now waits for the active
mesh worker to become idle, forces a NEW sort request AFTER the final pose,
checks the request camera position, waits for that exact request ID to be
applied to the active camera, renders another frame, and calls WebGL finish.
Pose or variant changes reject the capture. This relies on pinned private
Babylon.js9.37.2 CPU-worker fields; unsupported sort paths fail closed.

Build into fresh output directories, reuse `--protocol <frozen-protocol.json>`,
and select `--variant candidate` when capturing a candidate slot. Use the same
CLI arguments as `../gs-inspect/`; raw images are framebuffer PNGs, UI images
are separate. Validate short top/bottom and face-to-hand transitions plus
repeat stability before full capture. No capture check adopts an art candidate.
