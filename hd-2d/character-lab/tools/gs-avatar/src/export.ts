import { authoredScale, swordDefinitions, type Quaternion, type Splat, type SwordDefinition } from "./swords.ts";
import { attachmentTransform } from "./attachment.ts";

const clampByte = (n:number) => Math.max(0,Math.min(255,Math.round(n)));
/** Babylon packed 32-byte splat; physical quaternion stays x,y,z,w before packing w,x,y,z. */
export function packSplat(splat:Splat): Uint8Array {
  const bytes=new Uint8Array(32), view=new DataView(bytes.buffer);
  view.setFloat32(0,splat.position[0],true);view.setFloat32(4,splat.position[1],true);view.setFloat32(8,splat.position[2],true);
  view.setFloat32(12,splat.scale[0],true);view.setFloat32(16,splat.scale[1],true);view.setFloat32(20,splat.scale[2],true);
  bytes.set(splat.color,24);
  const [x,y,z,w]=splat.rotation; bytes[28]=clampByte(w*127.5+127.5);bytes[29]=clampByte(x*127.5+127.5);bytes[30]=clampByte(y*127.5+127.5);bytes[31]=clampByte(z*127.5+127.5);
  return bytes;
}
export function encodeSplat(asset:SwordDefinition):Uint8Array { const bytes=new Uint8Array(asset.splats.length*32); asset.splats.forEach((s,i)=>bytes.set(packSplat(s),i*32)); return bytes; }
export type Attachment="hand"|"hip"|"none";
export const canonicalTransform={sourceToRig:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],rigToAvatar:[1,0,0,0,0,1,0,0,0,0,1,0,0,.5185546875,0,1],note:"Native M013 coordinates are retained; rigToAvatar is a scene-wide optional lift, never per-asset normalization."};
export function metadata(asset:SwordDefinition) { const hand=attachmentTransform("hand"),hip=attachmentTransform("hip");return {schemaVersion:"gs-avatar-asset-v1",assetVersion:asset.assetVersion,partInstance:`sword.${asset.id}.instance-001`,identity:{assetVersion:asset.assetVersion,instance:`sword.${asset.id}.instance-001`,sourceIndex:"0-based canonical generated splat index; not render-sort order"},title:asset.title,description:asset.description,splatCount:asset.splats.length,canonicalGrip:{origin:[0,0,0],bladeAxis:"+Y",authoredDesignScale:authoredScale,scale:"native rig units; fixed authored .6 scale, no automatic normalization"},attachments:{hand:{bone:hand.bone,gripToBone:[1,0,0,0,0,1,0,0,0,0,1,0,...hand.translation,1]},hip:{bone:hip.bone,gripToBone:[-1,0,0,0,0,-1,0,0,0,0,1,0,...hip.translation,1],note:"180 degrees about +Z, so canonical +Y blade points down when sheathed."}},coordinateContract:canonicalTransform,provenance:{generator:"gs-avatar deterministic procedural anisotropic splats",design:"original procedural design; no external source material",covariance:"physical x,y,z,w quaternion packed w,x,y,z; viewer applies full bone world matrix"}}; }
export function verifyQuaternion(q:Quaternion){const n=Math.hypot(...q);return Math.abs(n-1)<1e-9;}
export {swordDefinitions};
