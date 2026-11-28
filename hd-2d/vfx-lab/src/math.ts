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

export const FIRE_ORB_TIMES = {
  compressionStart: .02,
  compressionPeak: .15,
  launch: .22,
  lastFlight: .45,
  impact: .46,
  flashPeak: .475,
  impactPeak: .49,
  flashEnd: .54,
  eruptionEnd: .64,
  spread: .72,
  burnPeak: .9,
  handoff: 1.15,
  burnEnd: 1.58,
  smokePeak: 1.55,
  smokeEnd: 2.72,
} as const;
export const FIRE_ORB_LAUNCH_TIME = FIRE_ORB_TIMES.launch;
export const FIRE_ORB_IMPACT_TIME = FIRE_ORB_TIMES.impact;
export const FIRE_ORB_START = { x: -2.4, y: .2, z: -.2 } as const;
/** Front-left face of the training dummy, shared by projectile, impact and light. */
export const FIRE_ORB_TARGET = { x: -.35, y: .2, z: -.2 } as const;

const smoothWindow = (start: number, end: number, time: number) => {
  const p = clamp01((time - start) / (end - start));
  return p * p * (3 - 2 * p);
};

/** One stateless absolute-time contract for every fire-orb visual and reaction. */
export function fireOrbBeat(time: number) {
  const flightProgress = clamp01((time - FIRE_ORB_TIMES.launch) / (FIRE_ORB_TIMES.impact - FIRE_ORB_TIMES.launch));
  const compression = smoothWindow(FIRE_ORB_TIMES.compressionStart, FIRE_ORB_TIMES.compressionPeak, time)
    * (1 - smoothWindow(FIRE_ORB_TIMES.compressionPeak, FIRE_ORB_TIMES.launch, time));
  const flash = smoothWindow(FIRE_ORB_TIMES.impact, FIRE_ORB_TIMES.impact + .012, time)
    * (1 - smoothWindow(FIRE_ORB_TIMES.impact + .035, FIRE_ORB_TIMES.flashEnd, time));
  const eruption = smoothWindow(FIRE_ORB_TIMES.impact, FIRE_ORB_TIMES.impact + .009, time)
    * (1 - smoothWindow(FIRE_ORB_TIMES.flashEnd, FIRE_ORB_TIMES.eruptionEnd, time));
  const burn = smoothWindow(FIRE_ORB_TIMES.impact + .035, FIRE_ORB_TIMES.spread, time)
    * (1 - smoothWindow(FIRE_ORB_TIMES.handoff, FIRE_ORB_TIMES.burnEnd, time));
  const smoke = smoothWindow(FIRE_ORB_TIMES.spread, FIRE_ORB_TIMES.smokePeak, time)
    * (1 - smoothWindow(FIRE_ORB_TIMES.smokeEnd - .35, FIRE_ORB_TIMES.smokeEnd, time));
  const recoil = smoothWindow(FIRE_ORB_TIMES.impact, FIRE_ORB_TIMES.impact + .025, time)
    * (1 - smoothWindow(FIRE_ORB_TIMES.flashEnd, FIRE_ORB_TIMES.spread, time));
  const handoff = smoothWindow(FIRE_ORB_TIMES.handoff, FIRE_ORB_TIMES.burnEnd, time);
  return {
    time,
    compression,
    flightProgress,
    inFlight: time >= FIRE_ORB_TIMES.launch && time < FIRE_ORB_TIMES.impact,
    impacted: time >= FIRE_ORB_TIMES.impact,
    flash,
    recoil,
    eruption,
    burn,
    smoke,
    handoff,
  };
}

export const FIRE_ORB_EVIDENCE_SAMPLES = [
  [0, 'clear'], [.1, 'compression'], [.18, 'release ready'], [.22, 'launch'],
  [.34, 'fast flight'], [.45, 'last flight'], [.46, 'contact'], [.475, 'full flash'], [.49, 'sharp impulse'],
  [.58, 'directional eruption'], [.72, 'body spread'], [.9, 'burn peak'],
  [1.15, 'smoke handoff'], [1.55, 'smoke mass'], [2.25, 'smoke dispersal'], [3, 'clear'],
] as const;

/**
 * Absolute-time straight fire-orb path. The power curve keeps accelerating
 * through contact; no ease-out or vertical deviation is allowed before the hit.
 */
export function fireOrbTrajectory(time: number) {
  const beat = fireOrbBeat(time), u = beat.flightProgress;
  const distance = u ** 1.35;
  if (u === 1) return { ...FIRE_ORB_TARGET, progress: u, inFlight: false, impacted: true };
  return {
    x: FIRE_ORB_START.x + (FIRE_ORB_TARGET.x - FIRE_ORB_START.x) * distance,
    y: FIRE_ORB_START.y + (FIRE_ORB_TARGET.y - FIRE_ORB_START.y) * distance,
    z: FIRE_ORB_START.z + (FIRE_ORB_TARGET.z - FIRE_ORB_START.z) * distance,
    progress: u,
    inFlight: beat.inFlight,
    impacted: beat.impacted,
  };
}
