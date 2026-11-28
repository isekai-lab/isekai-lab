import type {Bone,Pose,V3} from "./math";

export const bones:Bone[]=[
 {id:"root",parent:-1,position:[0,-.12,0]},
 {id:"pelvis",parent:0,position:[0,-.105,0]},
 {id:"spine",parent:1,position:[0,.015,0]},
 {id:"chest",parent:2,position:[0,.145,0]},
 {id:"neck",parent:3,position:[0,.265,0]},
 {id:"head",parent:4,position:[0,.365,0]},
 {id:"upperArm.L",parent:3,position:[-.145,.185,0]},
 {id:"forearm.L",parent:6,position:[-.295,.185,0]},
 {id:"hand.L",parent:7,position:[-.435,.185,0]},
 {id:"upperArm.R",parent:3,position:[.145,.185,0]},
 {id:"forearm.R",parent:9,position:[.295,.185,0]},
 {id:"hand.R",parent:10,position:[.435,.185,0]},
 {id:"thigh.L",parent:1,position:[-.075,-.12,0]},
 {id:"shin.L",parent:12,position:[-.082,-.315,0]},
 {id:"foot.L",parent:13,position:[-.082,-.485,.025]},
 {id:"thigh.R",parent:1,position:[.075,-.12,0]},
 {id:"shin.R",parent:15,position:[.082,-.315,0]},
 {id:"foot.R",parent:16,position:[.082,-.485,.025]},
 {id:"cape.0",parent:3,position:[0,.205,-.065]},
 {id:"cape.1",parent:18,position:[0,.09,-.075]},
 {id:"cape.2",parent:19,position:[0,-.06,-.08]},
 {id:"cape.3",parent:20,position:[0,-.22,-.07]},
 {id:"cape.4",parent:21,position:[0,-.37,-.055]}
];

export const zeroPose=():Pose=>({rotations:{},rootTranslation:[0,0,0]});
const smooth=(a:number,b:number,x:number)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)};
export type Skin={indices:[number,number,number,number];weights:[number,number,number,number];region:string};
function pair(a:number,b:number,t:number,region:string):Skin{t=Math.max(0,Math.min(1,t));return{indices:[a,b,0,0],weights:[1-t,t,0,0],region};}
function rigid(i:number,region:string):Skin{return{indices:[i,0,0,0],weights:[1,0,0,0],region};}

/** Semantic/spatial skin assignment for the frozen M013 flat-A T-pose.
 * +Z is the character front. Palette tests only separate the rear red cape;
 * anatomy remains continuous through smooth joint bands. */
export function skinForPoint(p:V3,rgb:[number,number,number]):Skin{
 const [x,y,z]=p,ax=Math.abs(x),rr=Math.max(.01,rgb[0]),gg=Math.max(.01,rgb[1]),red=rgb[0]>.42&&rgb[1]/rr<.64&&rgb[2]/rr<.72&&rgb[2]/gg>.85;
 const cape=ax<.35&&y<.235&&y>-.47&&((red&&z<-.035)||(z<-.085&&y<-.16));
 if(cape){
  if(y>.13)return pair(18,19,1-smooth(.13,.205,y),"cape-collar-rear");
  if(y>-.01)return pair(19,20,1-smooth(-.01,.13,y),"cape-upper");
  if(y>-.16)return pair(20,21,1-smooth(-.16,-.01,y),"cape-mid");
  return pair(21,22,1-smooth(-.39,-.16,y),"cape-lower");
 }
 if(y>.31)return rigid(5,"head-hair");
 if(y>.245)return pair(4,5,smooth(.245,.31,y),"neck-head");
 if(red&&z>=-.035&&ax<.24&&y>.10)return y>.215?pair(3,4,smooth(.215,.265,y),"chest-red-collar"):rigid(3,"chest-red-collar");
 if(ax>.105&&y>.035&&y<=.245){
  const left=x<0,upper=left?6:9,fore=left?7:10,hand=left?8:11;
  if(ax<.18)return pair(3,upper,smooth(.105,.18,ax),left?"shoulder.L":"shoulder.R");
  if(ax<.285)return pair(upper,fore,smooth(.225,.285,ax),left?"arm.L.upper":"arm.R.upper");
  if(ax<.435)return pair(fore,hand,smooth(.375,.435,ax),left?"arm.L.fore":"arm.R.fore");
  return rigid(hand,left?"hand.L":"hand.R");
 }
 if(y<-.105){
  const purpleLeg=rgb[0]>.18&&rgb[0]<.65&&rgb[2]/rr>.72&&rgb[2]/rr<1.45&&rgb[1]/rr>.45&&rgb[1]/rr<.98&&ax<.17;
  const brownBoot=y<-.28&&rgb[0]>.28&&rgb[1]/rr>.32&&rgb[1]/rr<.78&&rgb[2]/gg<.9;
  if(!purpleLeg&&!brownBoot&&y>-.43)return rigid(1,"pelvis-garment");
  const left=x<0,thigh=left?12:15,shin=left?13:16,foot=left?14:17;
  if(y>-.15)return pair(1,thigh,smooth(.105,.15,-y),left?"leg.L.hip":"leg.R.hip");
  if(y>-.30)return pair(thigh,shin,smooth(.245,.285,-y),left?"leg.L.thigh":"leg.R.thigh");
  if(y>-.475)return pair(shin,foot,smooth(.405,.475,-y),left?"leg.L.shin":"leg.R.shin");
  return rigid(foot,left?"foot.L":"foot.R");
 }
 if(y<.005)return pair(1,2,smooth(-.055,.005,y),"pelvis-spine");
 if(y<.145)return pair(2,3,smooth(.07,.145,y),"spine-chest");
 if(y<.265)return pair(3,4,smooth(.215,.265,y),red?"chest-red-collar":"chest-neck");
 return rigid(4,"neck");
}
