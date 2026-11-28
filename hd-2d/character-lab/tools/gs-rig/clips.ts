import type {Pose,V3} from "./math";
export type ClipId="tpose"|"idle"|"walk"|"wave";
export const clipDurations:Record<ClipId,number>={tpose:1,idle:2.4,walk:1.2,wave:2.4};
const v=(x=0,y=0,z=0):V3=>[x,y,z];
const rot=(entries:Array<[string,V3]>)=>Object.fromEntries(entries);
export function sampleClip(id:ClipId,time:number):Pose{
 const d=clipDurations[id],t=((time%d)+d)%d,phase=t/d*Math.PI*2;
 if(id==="tpose")return{rotations:{},rootTranslation:v()};
 if(id==="idle"){const breathe=Math.sin(phase)*1.7,sway=Math.sin(phase*.5)*1.2;return{rootTranslation:v(0,Math.sin(phase)*.003,0),rotations:rot([["spine",v(0,0,sway)],["chest",v(breathe*.35,0,-sway*.45)],["head",v(-breathe*.18,0,sway*.2)],["upperArm.L",v(0,0,72)],["upperArm.R",v(0,0,-72)],["forearm.L",v(0,0,8)],["forearm.R",v(0,0,-8)],["cape.1",v(.5*Math.sin(phase-.5),0,0)],["cape.2",v(.5*Math.sin(phase-.9),0,0)],["cape.3",v(.5*Math.sin(phase-1.2),0,0)]])};}
 if(id==="walk"){
  const s=Math.sin(phase),c=Math.cos(phase),kL=Math.max(0,-s),kR=Math.max(0,s);
  return{rootTranslation:v(0,.006*Math.abs(s),0),rotations:rot([
   ["pelvis",v(0,2.5*s,1.7*c)],["chest",v(0,-2*s,-1.1*c)],["head",v(0,.5*s,.4*c)],
   ["thigh.L",v(18*s,0,0)],["shin.L",v(24*kL,0,0)],["foot.L",v(-7*c,0,0)],
   ["thigh.R",v(-18*s,0,0)],["shin.R",v(24*kR,0,0)],["foot.R",v(7*c,0,0)],
   ["upperArm.L",v(-18*s,0,72)],["upperArm.R",v(18*s,0,-72)],["forearm.L",v(-4-6*Math.max(0,s),0,8)],["forearm.R",v(4+6*Math.max(0,-s),0,-8)],
   ["cape.0",v(-.5+.5*c,0,0)],["cape.1",v(.5*Math.sin(phase-.45),0,0)],["cape.2",v(.5*Math.sin(phase-.8),0,0)],["cape.3",v(.5*Math.sin(phase-1.1),0,0)],["cape.4",v(.5*Math.sin(phase-1.35),0,0)]
  ])};
 }
 const wave=Math.sin(phase*2.5)*22,raise=Math.min(1,Math.sin(Math.min(1,t/.38)*Math.PI/2),Math.sin(Math.min(1,(d-t)/.38)*Math.PI/2));
 return{rootTranslation:v(),rotations:rot([["chest",v(0,-3,0)],["head",v(0,-8,2)],["upperArm.L",v(0,-8,-25*raise+72*(1-raise))],["forearm.L",v(0,0,-70*raise+8*(1-raise))],["hand.L",v(0,0,wave*raise)],["upperArm.R",v(0,4,-72)],["forearm.R",v(0,0,-8)],["cape.1",v(.5,0,0)],["cape.2",v(.5,0,0)]])};
}
