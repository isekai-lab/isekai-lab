/** Pure, seeded helpers: samples never depend on previous rendered frames. */
export const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
export const easeOut = (n: number) => 1 - (1 - clamp01(n)) ** 3;
export const pulse = (time: number, duration = 3) => time <= 0 || time >= duration ? 0 : Math.sin(Math.PI * clamp01(time / duration));
/** Smooth finite lifetime used by every rendered effect; exactly absent at both endpoints. */
export function effectLife(time: number, duration = 3) {
  if (time <= 0 || time >= duration) return 0;
  const smooth = (n: number) => { const p = clamp01(n); return p * p * (3 - 2 * p); };
  return smooth(time / .12) * (1 - smooth((time - (duration - .35)) / .35));
}
export function hash(seed: number, index: number) {
  let x = (seed | 0) ^ Math.imul(index + 1, 0x9e3779b1);
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
export function particleSample(time: number, seed: number, index: number, duration = 3) {
  const p = clamp01(time / duration), a = hash(seed, index) * Math.PI * 2;
  return { p, angle: a, radius: hash(seed + 17, index) * easeOut(p), height: (hash(seed + 31, index) - .5) * 2 * easeOut(p), life: pulse(time, duration) };
}
