export const BAKED_FPS = 12;
export const HEADING_SAMPLES = Object.freeze([0, Math.PI / 2, Math.PI, -Math.PI / 2]);
export function normalizeHeading(radians: number): number { const turn = Math.PI * 2; return ((radians % turn) + turn) % turn; }
export function headingIndex(radians: number): number {
  if (!Number.isFinite(radians)) return 0;
  const target = normalizeHeading(radians); let selected = 0; let distance = Infinity;
  for (let index = 0; index < HEADING_SAMPLES.length; index += 1) { const candidate = normalizeHeading(HEADING_SAMPLES[index]); const delta = Math.abs(((target - candidate + Math.PI) % (Math.PI * 2)) - Math.PI); if (delta < distance) { selected = index; distance = delta; } }
  return selected;
}
export function frameIndex(clip: { durationSeconds: number; loop: boolean; frameCount: number }, absoluteSeconds: number): number {
  const finite = Number.isFinite(absoluteSeconds) ? absoluteSeconds : 0; const time = clip.loop ? ((finite % clip.durationSeconds) + clip.durationSeconds) % clip.durationSeconds : Math.min(Math.max(finite, 0), clip.durationSeconds); const rounded = Math.round(time * BAKED_FPS);
  return clip.loop ? ((rounded % clip.frameCount) + clip.frameCount) % clip.frameCount : Math.min(clip.frameCount - 1, Math.max(0, rounded));
}
