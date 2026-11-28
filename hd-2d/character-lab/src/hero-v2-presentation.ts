/** Shared-page-only art review stage. Track routes continue to use presets.ts unchanged. */
export const HERO_V2_PRESENTATION = Object.freeze({
  camera: Object.freeze({ alphaRadians: Math.PI / 4, betaRadians: 1.08, radius: 4.1, target: Object.freeze({ x: 0, y: 0.5, z: 0 }), personCssPixels: 96, diagnosticZoom: 2 }),
  clearColor: Object.freeze([0.075, 0.09, 0.125, 1] as const),
  floorColor: Object.freeze([0.16, 0.18, 0.22] as const),
  pillarColor: Object.freeze([0.22, 0.24, 0.29] as const),
  key: Object.freeze({ direction: Object.freeze({ x: -0.55, y: -1, z: -0.55 }), intensity: 1.35 }),
  changedKey: Object.freeze({ direction: Object.freeze({ x: 0.7, y: -1, z: -0.5 }), intensity: 1.1 }),
  fillIntensity: 0.62,
  occlusion: Object.freeze({
    clear: Object.freeze({ x: -2, z: 0 }),
    front: Object.freeze({ x: 0.2, z: 0.2 }),
    behind: Object.freeze({ x: -0.2, z: -0.2 }),
  }),
});
