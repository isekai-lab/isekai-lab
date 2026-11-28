/**
 * Build-time cave composition selection.  This intentionally has no URL or UI
 * control: the three static review HTML files are built one at a time.
 */
export type CaveAtmosphereVariant = "a" | "b" | "c";

export const CAVE_ATMOSPHERE_VARIANT: CaveAtmosphereVariant = "c";

type Ring = readonly [height: number, radiusX: number, radiusZ: number, turn: number];
type Mass = Readonly<{
  name: string;
  position: readonly [x: number, y: number, z: number];
  rings: readonly Ring[];
  sides: number;
  yaw: number;
  foreground?: boolean;
}>;
type Light = Readonly<{
  name: string;
  position: readonly [x: number, y: number, z: number];
  color: string;
  intensity: number;
  range: number;
}>;

export type CaveAtmospherePlan = Readonly<{
  label: string;
  masses: readonly Mass[];
  lights: readonly Light[];
}>;

const lowFrame = (name: string, x: number, z: number, yaw: number): Mass => ({
  name,
  position: [x, -.03, z],
  rings: [[0, 2.85, 3.18, .06], [.72, 3.02, 2.9, .19], [1.48, 2.58, 2.42, .08], [2.15, 1.88, 1.72, .21], [2.68, 1.05, .92, .12]],
  sides: 8,
  yaw,
});

export const caveAtmospherePlans: Record<CaveAtmosphereVariant, CaveAtmospherePlan> = {
  // A: a low, diagonal aperture makes the bridge a temporary refuge before the stair.
  a: {
    label: "diagonal-aperture",
    masses: [
      { name: "a-far-left-layer", position: [-7.8, 0, 8.1], rings: [[0, 4.8, 2.2, .04], [1.2, 5.1, 2.05, .17], [2.5, 4.42, 1.82, .06], [4.1, 3.55, 1.42, .2], [5.65, 2.2, .92, .1]], sides: 9, yaw: -.1 },
      { name: "a-far-cleft-crown", position: [.55, 0, 8.75], rings: [[0, 5.1, 2.35, .11], [1.1, 4.82, 2.14, .02], [2.75, 4.35, 1.72, .18], [4.45, 3.28, 1.18, .05], [6.35, 1.85, .58, .22]], sides: 10, yaw: .05 },
      { name: "a-right-destination-ledge", position: [9.7, 0, 3.2], rings: [[0, 2.5, 5.1, .18], [1.15, 2.72, 4.5, .06], [2.45, 2.18, 3.55, .2], [4.1, 1.5, 2.1, .08]], sides: 8, yaw: .12 },
      { name: "a-left-approach-buttress", position: [-10.5, 0, 1.4], rings: [[0, 2.42, 5.65, .07], [1.05, 2.65, 4.86, .2], [2.4, 2.12, 3.95, .05], [4.25, 1.3, 2.3, .17]], sides: 8, yaw: -.04 },
      lowFrame("a-low-left-crop", -10.9, -5.2, -.18),
      { ...lowFrame("a-low-right-wedge", 11.7, -5.5, .24), rings: [[0, 2.15, 2.55, .18], [.55, 2.35, 2.25, .06], [1.15, 1.84, 1.75, .22], [1.88, 1.15, 1.06, .1]] },
    ],
    lights: [
      { name: "a-bridge-refuge", position: [-3.0, 2.15, -2.8], color: "#e7a25b", intensity: .78, range: 4.1 },
      { name: "a-far-anomaly", position: [5.8, 2.35, 4.15], color: "#5d9dab", intensity: .38, range: 3.6 },
    ],
  },
  // B: a left overhang and right chasm shelf compress the crossing into a light island.
  b: {
    label: "crossing-island",
    masses: [
      { name: "b-left-overhang", position: [-8.9, 0, 5.8], rings: [[0, 4.7, 3.65, .02], [1.3, 4.92, 3.25, .16], [2.8, 4.15, 2.7, .06], [4.55, 3.25, 1.88, .21], [6.5, 1.95, .9, .08]], sides: 9, yaw: -.2 },
      { name: "b-far-right-terrace", position: [7.35, 0, 7.8], rings: [[0, 5.0, 2.38, .12], [1.08, 4.65, 2.18, .02], [2.42, 4.22, 1.82, .19], [3.95, 3.4, 1.36, .06], [5.85, 1.9, .72, .2]], sides: 10, yaw: .08 },
      { name: "b-right-chasm-shelf", position: [10.5, 0, -.6], rings: [[0, 2.28, 5.85, .18], [.95, 2.5, 5.2, .04], [2.2, 2.12, 4.22, .21], [3.75, 1.55, 2.78, .08], [5.0, .9, 1.4, .18]], sides: 8, yaw: .08 },
      { name: "b-far-center-keystone", position: [-.9, 0, 9.0], rings: [[0, 4.25, 1.95, .05], [1.1, 4.6, 1.72, .18], [2.65, 3.9, 1.42, .08], [4.55, 2.55, .75, .2]], sides: 8, yaw: -.04 },
      lowFrame("b-near-left-slab", -12.15, -3.1, -.06),
      { ...lowFrame("b-near-right-shelf", 11.8, -6.0, .1), rings: [[0, 2.95, 2.2, .12], [.64, 2.75, 2.02, .02], [1.34, 2.24, 1.48, .2], [2.28, 1.28, .82, .07]] },
    ],
    lights: [
      { name: "b-bridge-refuge", position: [-3.55, 2.05, -3.25], color: "#e5a05b", intensity: .88, range: 4.35 },
      { name: "b-far-anomaly", position: [6.2, 2.5, 4.65], color: "#639cab", intensity: .32, range: 3.25 },
    ],
  },
  // C: a near-right buttress makes an S-shaped depth read toward the raised platform.
  c: {
    label: "s-curve-platform",
    masses: [
      { name: "c-left-ledge", position: [-8.0, 0, 7.75], rings: [[0, 5.25, 2.35, .04], [1.18, 5.0, 2.12, .17], [2.62, 4.36, 1.82, .06], [4.32, 3.42, 1.32, .2], [6.1, 2.02, .7, .1]], sides: 9, yaw: -.12 },
      { name: "c-far-arch-mass", position: [.9, 0, 8.9], rings: [[0, 4.6, 2.22, .11], [1.28, 4.92, 2.0, .02], [2.48, 4.16, 1.72, .18], [4.2, 3.05, 1.05, .05], [6.0, 1.62, .52, .22]], sides: 10, yaw: .04 },
      { name: "c-platform-shoulder", position: [8.85, 0, 4.8], rings: [[0, 3.15, 4.4, .16], [1.06, 3.4, 3.88, .05], [2.25, 2.72, 3.1, .19], [3.85, 1.84, 1.88, .08], [5.1, 1.0, .84, .2]], sides: 8, yaw: .12 },
      { name: "c-left-approach-wall", position: [-11.05, 0, .15], rings: [[0, 2.3, 5.85, .08], [.92, 2.55, 5.0, .18], [2.16, 2.08, 4.08, .06], [3.86, 1.48, 2.65, .2]], sides: 8, yaw: -.04 },
      { ...lowFrame("c-near-right-buttress", 10.7, -5.8, .28), rings: [[0, 4.2, 4.5, .15], [.42, 4.35, 3.64, .04], [1.02, 3.1, 2.28, .2], [1.62, 1.36, .76, .08]], foreground: true },
      { ...lowFrame("c-near-left-crop", -11.45, -6.45, -.1), rings: [[0, 2.75, 3.1, .05], [.4, 2.88, 2.28, .19], [1.02, 1.72, 1.28, .08], [1.48, .72, .48, .21]], foreground: true },
    ],
    lights: [
      { name: "c-bridge-refuge", position: [-2.75, 1.65, -2.75], color: "#eca35c", intensity: 1.12, range: 5.2 },
      { name: "c-far-anomaly", position: [5.65, 2.5, 4.3], color: "#5e9ca9", intensity: .28, range: 3.1 },
    ],
  },
};
