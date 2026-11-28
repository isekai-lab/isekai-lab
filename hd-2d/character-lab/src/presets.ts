/** Shared presentation basis. Routes may consume these values without copying host-private code. */
export const PRESENTATION_PRESET = Object.freeze({
  camera: Object.freeze({ alphaRadians: -Math.PI / 4, betaRadians: 1.08, radius: 4.1, target: Object.freeze({ x: 0, y: 0.5, z: 0 }), personCssPixels: 96, diagnosticZoom: 2 }),
  headingsRadians: Object.freeze([0, Math.PI / 2, Math.PI, -Math.PI / 2]),
  dayLight: Object.freeze({ direction: Object.freeze({ x: -0.5, y: -1, z: 0.35 }), intensity: 2.1 }),
  changedLight: Object.freeze({ direction: Object.freeze({ x: 0.7, y: -1, z: -0.5 }), intensity: 1.25 }),
  occlusion: Object.freeze({ clear: Object.freeze({ x: -2, z: 0 }), front: Object.freeze({ x: 0.15, z: -0.35 }), behind: Object.freeze({ x: -0.12, z: 0.25 }) }),
});

/** Half of the orthographic vertical span that displays a height-1 person at the target CSS size. */
export function orthographicHalfSpan(canvasCssHeight: number, diagnosticZoom: boolean): number {
  const safeHeight = Math.max(1, canvasCssHeight);
  return safeHeight / (PRESENTATION_PRESET.camera.personCssPixels * 2 * (diagnosticZoom ? PRESENTATION_PRESET.camera.diagnosticZoom : 1));
}
