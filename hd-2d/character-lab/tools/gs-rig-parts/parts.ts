export type HandState = "relaxed" | "open" | "fist";
export type HandMode = "auto" | HandState;
export type HandStates = {L: HandState; R: HandState};
export type PartKind = "body" | "cape" | "hand.L" | "hand.R";

export const handStatesAt = (clip: string, absoluteTime: number, mode: HandMode): HandStates => {
  if (mode !== "auto") return {L:mode,R:mode};
  if (clip === "wave") {
    const t = Math.round((((absoluteTime % 2.4) + 2.4) % 2.4)*1e9)/1e9;
    return {L:t >= 0.12 && t < 2.25 ? "open" : "relaxed",R:"relaxed"};
  }
  if (clip === "hold") {
    const t = Math.round((((absoluteTime % 1.8) + 1.8) % 1.8)*1e9)/1e9;
    return {L:"relaxed",R:t >= 0.15 && t < 1.6 ? "fist" : "relaxed"};
  }
  return {L:"relaxed",R:"relaxed"};
};

export const bodyHandMask = (boneIndices: Uint8Array, weightView: DataView, row: number) => {
  const base = row * 20;
  let handWeight = 0;
  for (let slot = 0; slot < 4; slot++) {
    const bone = boneIndices[base + slot];
    if (bone === 8 || bone === 11) handWeight += weightView.getFloat32(base + 4 + slot * 4, true);
  }
  return handWeight >= 0.5;
};

export const stableId = (assetVersion: string, instance: string, sourceIndex: number) =>
  `${assetVersion}\u001f${instance}\u001f${sourceIndex}`;

export const visiblePart = (
  part: PartKind,
  state: HandState | null,
  activeStates: HandStates,
  capeEnabled: boolean,
  isolation: "all" | PartKind,
) => {
  if (isolation !== "all" && isolation !== part) return false;
  if (part === "cape") return capeEnabled;
  if (part === "hand.L") return state === activeStates.L;
  if (part === "hand.R") return state === activeStates.R;
  return true;
};
