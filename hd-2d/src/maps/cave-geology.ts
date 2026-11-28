/**
 * Authored cave terrain shared by rendering and walking.
 *
 * These convex outlines are deliberately ordinary 3D construction data: a
 * small family of extruded shelves and cliff strata, not a second renderer.
 * The route surfaces are kept here so the visible ledges and walk masks cannot
 * drift apart.
 */
export type CavePoint = readonly [x: number, z: number];
export type CaveSurfaceRole = "floor" | "cliff" | "foreground";
export type CaveWalkRole = "base" | "upper";

export type CavePrism = Readonly<{
  name: string;
  outline: readonly CavePoint[];
  top: number;
  bottom: number;
  surface: CaveSurfaceRole;
  walk?: CaveWalkRole;
  sideBottoms?: readonly number[];
  visual?: boolean;
}>;

const prism = (
  name: string,
  outline: readonly CavePoint[],
  top: number,
  bottom: number,
  surface: CaveSurfaceRole,
  walk?: CaveWalkRole,
  sideBottoms?: readonly number[],
  visual?: boolean,
): CavePrism => ({ name, outline, top, bottom, surface, walk, sideBottoms, visual });

export const caveTerrainPrisms: readonly CavePrism[] = [
  // The three playable pieces keep the bridge, spawn, stair, and raised goal
  // as recognizable anchors while replacing the former 28x28 ground slab.
  prism("south-approach-shelf", [
    [-13.35, -8.45], [-10.7, -8.52], [-8.45, -8.0], [-5.75, -6.82], [-3.5, -6.62], [-2.3, -6.02],
    [-2.18, -4.92], [-3.32, -4.55], [-5.0, -4.52], [-7.12, -3.24], [-9.25, -3.3], [-10.92, -3.62], [-12.42, -4.56], [-13.58, -5.82],
  ], 0, -2.15, "floor", "base", [-2.4, -2.15, -2.62, -2.28, -2.7, -2.18, -2.54, -2.12, -2.46, -2.2, -2.58, -2.2, -2.48, -2.3]),
  prism("middle-route-shelf", [
    [-4.48, -2.18], [-3.15, -2.23], [-2.35, -1.98], [-.48, -1.48], [.65, -.92], [1.68, -.62],
    [2.02, .1], [1.92, .82], [.88, 1.5], [-.15, 1.12], [-1.0, .8], [-1.82, .2], [-2.76, -.14], [-3.65, -.34], [-4.65, -.82],
  ], 0, -2.5, "floor", "base", [-2.72, -2.35, -2.6, -2.28, -2.62, -2.42, -2.72, -2.3, -2.58, -2.72, -2.35, -2.6, -2.3, -2.68, -2.42]),
  prism("raised-destination-shelf", [
    [1.08, 1.58], [2.45, 1.35], [4.15, 1.46], [5.48, 1.92], [6.65, 2.45], [7.72, 3.42], [8.32, 4.22],
    [8.1, 5.65], [8.08, 7.28], [7.22, 7.9], [6.15, 8.3], [4.7, 8.2], [3.16, 7.94], [2.18, 7.12], [1.52, 6.18], [1.18, 4.85], [.96, 3.48],
  ], 1, -2.75, "floor", "upper", [-2.78, -3.1, -2.82, -3.24, -2.7, -3.18, -2.92, -3.3, -2.8, -3.16, -2.9, -3.24, -2.76, -3.15, -2.84, -3.2, -2.78]),

  // A slightly broader shoulder makes the raised landing visibly load-bearing
  // instead of a floating rectangle. Its lower lip remains visible below y=1.
  prism("destination-support-stratum", [
    [.72, 2.02], [3.55, 1.28], [6.95, 1.92], [8.95, 3.7],
    [9.0, 7.62], [6.6, 9.05], [2.72, 8.72], [.68, 6.65],
  ], .68, -3.05, "cliff"),

  // Left and far walls are built as overlapping ledges. Each upper layer is
  // smaller than its support, exposing horizontal rims and vertical thickness.
  prism("left-gallery-foundation", [
    [-14.2, -2.4], [-10.1, -2.75], [-7.75, -.8], [-7.35, 4.8],
    [-8.55, 9.7], [-12.2, 11.2], [-14.6, 9.5],
  ], .8, -3.3, "cliff"),
  prism("left-gallery-ledge", [
    [-13.8, .1], [-10.7, -.35], [-8.75, 1.0], [-8.55, 5.15],
    [-9.55, 8.2], [-12.35, 9.05], [-14.1, 7.3],
  ], 2.0, .62, "cliff"),
  prism("left-gallery-crown", [
    [-13.45, 3.15], [-11.25, 2.55], [-9.55, 3.65], [-9.7, 6.55],
    [-11.2, 7.7], [-13.65, 6.95],
  ], 3.25, 1.82, "cliff"),
  prism("far-cavern-foundation", [
    [-8.6, 8.15], [-4.8, 7.35], [.1, 7.75], [3.35, 9.15],
    [4.55, 13.6], [-7.25, 14.4], [-10.15, 11.55],
  ], 1.18, -3.65, "cliff"),
  prism("far-cavern-middle", [
    [-6.7, 9.1], [-3.8, 8.6], [-.35, 9.05], [2.65, 10.25],
    [3.05, 13.5], [-6.05, 14.0], [-8.15, 11.7],
  ], 2.55, 1.0, "cliff"),
  prism("far-cavern-crown", [
    [-5.1, 10.55], [-2.55, 9.85], [.3, 10.4], [1.75, 11.75],
    [1.5, 13.65], [-4.6, 13.8], [-6.35, 12.25],
  ], 3.72, 2.38, "cliff"),

  prism("right-wall-foundation", [
    [7.5, -.2], [11.25, -1.05], [14.55, .4], [14.6, 12.8],
    [10.25, 13.75], [8.35, 10.1], [8.75, 6.35],
  ], 1.2, -3.45, "cliff"),
  prism("right-wall-terrace", [
    [9.0, 2.05], [11.75, 1.35], [14.2, 2.7], [14.1, 11.4],
    [11.15, 12.5], [9.65, 9.35], [10.0, 5.8],
  ], 2.5, 1.02, "cliff"),
  prism("right-wall-crown", [
    [10.75, 5.2], [12.6, 4.45], [14.0, 5.35], [13.9, 10.55],
    [11.85, 11.35], [10.7, 8.65],
  ], 3.78, 2.34, "cliff"),

  // Cropped near strata and two intermediate shelves create depth without
  // returning to an elliptical boulder ring.
  prism("near-left-frame", [
    [-14.6, -12.2], [-8.25, -11.7], [-6.7, -8.15], [-8.1, -6.75],
    [-11.5, -6.55], [-14.6, -8.0],
  ], .78, -3.1, "foreground"),
  prism("near-right-frame", [
    [6.4, -12.4], [14.7, -12.2], [14.7, -5.4], [11.3, -5.15],
    [8.3, -6.65],
  ], .9, -3.25, "foreground"),
  prism("cleft-mid-ledge", [
    [2.3, -2.15], [4.0, -2.45], [5.35, -1.62], [5.05, -.38],
    [3.35, -.15], [2.1, -1.0],
  ], -.28, -3.0, "cliff"),
  prism("cleft-far-ledge", [
    [-1.1, 4.6], [1.0, 4.25], [2.35, 5.1], [1.95, 6.28],
    [.05, 6.52], [-1.35, 5.72],
  ], -.42, -3.25, "cliff"),

  // Non-rendering composition anchors for the two scanned-rock stacks. They
  // never contribute a procedural cap, facade, or walk surface.
  prism("deep-cleft-ledge-near", [
    [-11.39, 10.94], [-10.57, 10.59], [-9.66, 10.77], [-8.87, 11.12], [-7.93, 10.98], [-6.99, 11.49],
    [-7.25, 12.20], [-8.07, 12.41], [-9.05, 12.20], [-10.06, 12.39], [-11.02, 11.99],
  ], -4.0474, -6.18, "cliff", undefined, undefined, false),
  prism("deep-cleft-ledge-far", [
    [-16.16, 17.40], [-15.44, 17.10], [-14.64, 17.27], [-14.03, 17.62], [-13.45, 17.47], [-12.97, 17.99],
    [-13.16, 18.62], [-13.85, 18.84], [-14.60, 18.61], [-15.28, 18.76], [-15.93, 18.31],
  ], -6.4816, -8.72, "cliff", undefined, undefined, false),
];

export const caveStreamSurface = {
  name: "recessed-cave-stream",
  height: -1.18,
  outline: [
    [-14.2, -10.8], [14.2, -10.8], [14.2, -2.18],
    [8.5, -2.0], [3.7, -2.28], [-.5, -2.0], [-5.0, -2.2], [-9.15, -1.98], [-13.4, -2.35],
  ] as const,
} as const;

export const caveChasmFloor = {
  name: "continuous-recessed-bedrock-floor",
  height: -3.05,
  outline: [
    [-14.5, -11.2], [14.5, -11.2], [14.5, 13.6], [9.0, 14.2],
    [2.5, 13.8], [-4.5, 14.4], [-10.5, 13.7], [-14.5, 10.8],
  ] as const,
} as const;

export const caveGeologyLights = [
  { name: "cave-stair-warmth", position: [.7, 2.15, -.15], color: "#f2ad68", intensity: 2.05, range: 5.25 },
  { name: "cave-landing-warmth", position: [4.95, 3.05, 4.15], color: "#e09a5a", intensity: 1.2, range: 4.8 },
  { name: "cave-far-depth", position: [-1.5, 3.4, 10.2], color: "#8d9691", intensity: .36, range: 7.0 },
] as const;

export type CaveRockModulePlacement = Readonly<{
  name: string;
  position: readonly [x: number, y: number, z: number];
  scale: readonly [x: number, y: number, z: number];
  yaw: number;
}>;

/**
 * Overlapping placements of one authored CC0 cliff module. The broad prism
 * strata remain continuous support/occlusion; these instances supply the
 * visible natural silhouette, relief, and packed authored UV islands.
 */
export const caveRockModulePlacements: readonly CaveRockModulePlacement[] = [
  // Two peripheral walls use only uniformly scaled copies of the authored
  // patch. Their upper layers crop out of frame while the center cleft stays
  // open; small center/yaw shifts bury repeated boundary edges.
  { name: "left-frame-lower", position: [6.9749, -3.2, 4.5693], scale: [.9, .9, .9], yaw: -.2 },
  { name: "left-frame-middle", position: [7.0534, 0, 4.7724], scale: [.9, .9, .9], yaw: -.15 },
  { name: "left-frame-upper", position: [6.9464, 3.2, 4.9699], scale: [.9, .9, .9], yaw: -.25 },
  { name: "right-frame-lower", position: [-11.7736, -3.2, 3.2672], scale: [.9, .9, .9], yaw: -.75 },
  { name: "right-frame-deep-a", position: [-11.9, -5.8, 3.45], scale: [.9, .9, .9], yaw: -.7 },
  { name: "right-frame-deep-b", position: [-11.65, -8.4, 3.7], scale: [.9, .9, .9], yaw: -.8 },
  { name: "right-frame-middle", position: [-11.9861, -.4, 3.4324], scale: [.9, .9, .9], yaw: -.7 },
  { name: "right-frame-upper", position: [-11.6129, 2.4, 3.705], scale: [.9, .9, .9], yaw: -.8 },

  { name: "south-shelf-face-left", position: [-6.75, -2.48, -7.2], scale: [.82, .66, .72], yaw: .08 },
  { name: "south-shelf-face-right", position: [-3.15, -2.42, -7.0], scale: [.8, .64, .7], yaw: -.12 },
  { name: "middle-shelf-face", position: [.15, -2.4, -1.95], scale: [1.16, .68, .72], yaw: -.28 },
  { name: "destination-face-left", position: [2.4, -1.78, 1.05], scale: [.86, .7, .72], yaw: .04 },
  { name: "destination-face-right", position: [5.95, -1.72, 1.3], scale: [.84, .68, .7], yaw: -.1 },

];

/**
 * Closed, manifold Boulder 01 volumes support the two distant outcrops. The
 * local source bounds are centered before placement; uniform scales preserve
 * authored proportions and adjacent volumes intersect below the visible top.
 */
export const caveBoulderModulePlacements: readonly CaveRockModulePlacement[] = [
  // Hero outcrops are embedded in existing solid shelf facades. Their fitted
  // maxima stay 0.05 below the corresponding walk tops (0 / 1), so visual
  // relief cannot alter or obstruct the route contract.
  { name: "middle-route-hero", position: [-.342, -1.7243, -1.8553], scale: [1.8, 1.8, 1.8], yaw: 2.6 },
  { name: "raised-landing-hero", position: [4.0206, -1.3755, 1.2692], scale: [2.5, 2.5, 2.5], yaw: 2.52 },
  { name: "south-shelf-hero", position: [-5.2053, -2.2824, -6.8913], scale: [2.4, 2.4, 2.4], yaw: 2.68 },
  { name: "deep-ledge-near-upper", position: [-9.4225, -7.0266, 11.2239], scale: [3.2, 3.2, 3.2], yaw: 2.6 },
  { name: "deep-ledge-near-middle", position: [-9.2332, -9.5731, 11.3999], scale: [3.25, 3.25, 3.25], yaw: 2.52 },
  { name: "deep-ledge-near-lower", position: [-9.5152, -11.9336, 11.6529], scale: [3.1, 3.1, 3.1], yaw: 2.68 },
  { name: "deep-ledge-far-upper", position: [-14.7209, -9.0845, 17.7584], scale: [2.8, 2.8, 2.8], yaw: 2.6 },
  { name: "deep-ledge-far-middle-a", position: [-14.5081, -11.3475, 17.9323], scale: [2.9, 2.9, 2.9], yaw: 2.52 },
  { name: "deep-ledge-far-middle-b", position: [-14.8395, -13.5545, 18.1268], scale: [2.8, 2.8, 2.8], yaw: 2.68 },
  { name: "deep-ledge-far-lower", position: [-14.6212, -15.9475, 18.243], scale: [2.9, 2.9, 2.9], yaw: 2.57 },
];

export function cavePointInPolygon(x: number, z: number, outline: readonly CavePoint[]): boolean {
  let inside = false;
  for (let index = 0, previous = outline.length - 1; index < outline.length; previous = index++) {
    const [ax, az] = outline[index];
    const [bx, bz] = outline[previous];
    const cross = (x - ax) * (bz - az) - (z - az) * (bx - ax);
    const onEdge = Math.abs(cross) < 1e-7 &&
      x >= Math.min(ax, bx) - 1e-7 && x <= Math.max(ax, bx) + 1e-7 &&
      z >= Math.min(az, bz) - 1e-7 && z <= Math.max(az, bz) + 1e-7;
    if (onEdge) return true;
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

export const caveWalkPrisms = caveTerrainPrisms.filter(
  (terrain): terrain is CavePrism & Readonly<{ walk: CaveWalkRole }> => terrain.walk !== undefined,
);
