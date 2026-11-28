export const BAKED_FPS: number;
export const HEADING_SAMPLES: readonly number[];
export function normalizeHeading(radians: number): number;
export function headingIndex(radians: number): number;
export function frameIndex(clip: { durationSeconds: number; loop: boolean; frameCount: number }, absoluteSeconds: number): number;
