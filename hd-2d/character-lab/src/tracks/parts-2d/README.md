# parts-2d technical candidate

This is a procedural technical fixture, not converted production art. It creates 12 original transparent canvas textures at 128×128 RGBA, one for each non-root common segment, from the common skin/cloth/hair/weapon palette roles. There are no downloaded, third-party, or image-generated assets. `generateMipMaps` is false. Decoded texture memory is `12 × 128 × 128 × 4 = 786,432` bytes (not compressed standalone HTML bytes).

Each plane has a top/proximal `TransformNode` pivot and a child plane shifted down by half its height. The common fixture's rest centers are relative to the **parent centre**, while these pivots are relative to the parent pivot: `local.y = seed.restCenter.y - parent.height / 2 + child.height / 2`. Thus the rest mesh centres match the fixture hierarchy despite different pivot conventions.

`samplePose` is sampled from the absolute requested time on every `setFrame`; no local clock or accumulated delta exists. The signed mapping is `cutout.z = seed.x + seed.z`; seed `y` twist is omitted. This gives an intentional in-plane reading of sagittal swing and roll, not a 3D rotation reconstruction. Host `position` and `heading` are set after local joints.

The planes are two-sided and use the same front image on both sides; no hidden/back/side surfaces exist. Mesh local z draw order uses small offsets, but root heading rotates that ordering relative to the camera, so it can reverse at rear/edge-on headings. Joint gaps, intersections, foot contact, and overlap are expected limitations of the rigid fixture. Textures are diffuse-only (no emissive copy), so host lighting can affect them; transparent cutouts remain poor volumetric shadow/occlusion substitutes.
