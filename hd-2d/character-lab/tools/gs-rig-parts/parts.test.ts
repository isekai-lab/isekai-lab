import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
import {handStatesAt,stableId,visiblePart} from "./parts.ts";
import {bones} from "../gs-rig/rig.ts";
import {blend,evaluateBones,mul,transform,type Pose,type Q4} from "../gs-rig/math.ts";

test("automatic temporal hand states are deterministic under absolute seek",()=>{
  for(const t of [.12,.7,2.249,2.52]) assert.deepEqual(handStatesAt("wave",t,"auto"),{L:"open",R:"relaxed"});
  for(const t of [0,.119,2.25,2.399]) assert.deepEqual(handStatesAt("wave",t,"auto"),{L:"relaxed",R:"relaxed"});
  assert.deepEqual(handStatesAt("hold",.149,"auto"),{L:"relaxed",R:"relaxed"});
  assert.deepEqual(handStatesAt("hold",.15,"auto"),{L:"relaxed",R:"fist"});
  assert.deepEqual(handStatesAt("hold",1.599,"auto"),{L:"relaxed",R:"fist"});
  assert.deepEqual(handStatesAt("hold",1.6,"auto"),{L:"relaxed",R:"relaxed"});
  assert.deepEqual(handStatesAt("walk",99,"auto"),{L:"relaxed",R:"relaxed"});
  assert.deepEqual(handStatesAt("wave",0,"fist"),{L:"fist",R:"fist"});
});

test("visibility switches replace hands atomically and cape is independently removable",()=>{
  const states=["relaxed","open","fist"] as const;
  for(const active of states){
    const pair={L:active,R:active};
    assert.equal(states.filter(s=>visiblePart("hand.L",s,pair,true,"all")).length,1);
    assert.equal(states.filter(s=>visiblePart("hand.R",s,pair,true,"all")).length,1);
  }
  const pair={L:"open",R:"relaxed"} as const;
  assert.equal(visiblePart("cape",null,pair,false,"all"),false);
  assert.equal(visiblePart("body",null,pair,false,"hand.L"),false);
  assert.equal(visiblePart("hand.L","open",pair,false,"hand.L"),true);
});

test("stable tuple identity does not depend on visibility",()=>{
  const before=stableId("hand-open-v1","left",42);
  for(const visible of [true,false,true]) assert.equal(stableId("hand-open-v1","left",42),before,String(visible));
});

test("provided sidecars have zero body/cape cross influence",()=>{
  const avatar=resolve("hd-2d/character-lab/work/shared-art/avatar-001/candidates/bind-v2");
  for(const [kind,count] of [["body",32542],["cape",20374]] as const){
    const raw=readFileSync(resolve(avatar,`${kind}-weights.bin`)),view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);
    assert.equal(raw.length,count*20);
    for(let row=0;row<count;row++)for(let slot=0;slot<4;slot++){
      const bone=raw[row*20+slot],weight=view.getFloat32(row*20+4+slot*4,true);
      if(weight>0) assert.equal(kind==="body"?bone<18:bone>=18,true,`${kind} row ${row}`);
    }
  }
});

test("arm-only motion leaves every cape-chain transform unchanged",()=>{
  const base=evaluateBones(bones,{rootTranslation:[0,0,0],rotations:{chest:[1,2,3],"cape.1":[4,0,0]}});
  const arms=evaluateBones(bones,{rootTranslation:[0,0,0],rotations:{chest:[1,2,3],"cape.1":[4,0,0],"upperArm.L":[71,23,-19],"forearm.R":[-44,11,8],"hand.L":[0,0,35]}});
  for(let bone=18;bone<=22;bone++)assert.deepEqual(arms.skin[bone],base.skin[bone]);
});

test("arm-only motion leaves all 20,374 cape position/rotation output bytes unchanged",()=>{
  const candidates=resolve("hd-2d/character-lab/work/shared-art/avatar-001/candidates"),ply=readFileSync(resolve(candidates,"cape-v1.ply")),weights=readFileSync(resolve(candidates,"bind-v2/cape-weights.bin")),marker=Buffer.from("end_header"),end=ply.indexOf(marker),header=ply.subarray(0,end).toString("ascii"),start=end+marker.length+(ply[end+marker.length]===13?2:1),fields=header.split("\n").filter(x=>x.startsWith("property float ")).map(x=>x.slice(15).trim()),rowStride=fields.length*4,pv=new DataView(ply.buffer,ply.byteOffset,ply.byteLength),wv=new DataView(weights.buffer,weights.byteOffset,weights.byteLength),offset=(name:string)=>fields.indexOf(name)*4;
  const fingerprint=(pose:Pose)=>{const skin=evaluateBones(bones,pose).skin,out=Buffer.alloc(20374*28),ov=new DataView(out.buffer,out.byteOffset,out.byteLength);for(let row=0;row<20374;row++){const wo=row*20,po=start+row*rowStride,dq=blend(skin,weights.subarray(wo,wo+4),[wv.getFloat32(wo+4,true),wv.getFloat32(wo+8,true),wv.getFloat32(wo+12,true),wv.getFloat32(wo+16,true)]),position:[number,number,number]=[pv.getFloat32(po+offset("x"),true),pv.getFloat32(po+offset("y"),true),pv.getFloat32(po+offset("z"),true)],sourceQ:Q4=[pv.getFloat32(po+offset("rot_1"),true),pv.getFloat32(po+offset("rot_2"),true),pv.getFloat32(po+offset("rot_3"),true),pv.getFloat32(po+offset("rot_0"),true)],p=transform(dq,position),q=mul(dq.real,sourceQ);for(let c=0;c<3;c++)ov.setFloat32(row*28+c*4,p[c],true);for(let c=0;c<4;c++)ov.setFloat32(row*28+12+c*4,q[c],true);}return createHash("sha256").update(out).digest("hex");};
  const shared={rootTranslation:[0,0,0] as [number,number,number],rotations:{chest:[1,2,3] as [number,number,number],"cape.1":[4,0,0] as [number,number,number]}},armOnly={rootTranslation:[0,0,0] as [number,number,number],rotations:{...shared.rotations,"upperArm.L":[71,23,-19] as [number,number,number],"forearm.R":[-44,11,8] as [number,number,number],"hand.L":[0,0,35] as [number,number,number]}};
  assert.equal(fingerprint(armOnly),fingerprint(shared));
});
