export type AttachmentKind = "hand" | "hip" | "none";
export type AttachmentTransform = { bone: "hand.R" | "pelvis"; translation: readonly [number, number, number]; rotation: [number, number, number, number] };
/** Canonical grip-to-bone transforms shared by metadata and the Babylon preview. */
export const attachmentTransform = (kind: Exclude<AttachmentKind,"none">): AttachmentTransform => kind === "hand"
  ? { bone:"hand.R", translation:[0,0,0], rotation:[0,0,0,1] }
  : { bone:"pelvis", translation:[.13,-.02,-.095], rotation:[0,0,1,0] }; // 180° +Z: +Y blade points down on hip.
