import type { CharacterFrame } from "../../contracts.ts";
import type { SeedPose } from "../../seed.ts";
import type { SegmentDefinition } from "../../seed.ts";

export interface CutoutRotation { readonly x: number; readonly y: number; readonly z: number; }
export type CutoutPose = Readonly<Record<string, CutoutRotation>>;

/**
 * Maps the fixture's 3D joint samples onto a single articulated drawing plane.
 * x (sagittal swing) becomes an in-plane z turn; z stays an in-plane turn;
 * y twist is intentionally omitted because this candidate has no side artwork.
 */
export function mapSeedPoseToCutout(pose: SeedPose): CutoutPose {
  return Object.freeze(Object.fromEntries(Object.entries(pose.rotations).map(([id, rotation]) => [id, Object.freeze({
    x: 0,
    y: 0,
    z: rotation.z + rotation.x,
  })])));
}

/** Kept separate to make host placement order and absolute-time state observable in tests. */
export function frameRootState(frame: CharacterFrame): Readonly<{ x: number; y: number; z: number; heading: number }> {
  return Object.freeze({ x: frame.position.x, y: frame.position.y, z: frame.position.z, heading: frame.heading });
}

/** Converts centre-relative seed coordinates to top/proximal-pivot cutout coordinates. */
export function pivotLocalPosition(segment: SegmentDefinition, parentHeight: number): Readonly<{ x: number; y: number; z: number }> {
  return Object.freeze({
    x: segment.restCenter.x,
    y: segment.restCenter.y - parentHeight / 2 + segment.dimensions.y / 2,
    z: 0,
  });
}
