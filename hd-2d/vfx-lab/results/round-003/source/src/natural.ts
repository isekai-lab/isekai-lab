import { Scene } from '@babylonjs/core/scene.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { Material } from '@babylonjs/core/Materials/material.js';
import { Effect } from '@babylonjs/core/Materials/effect.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector.js';
import { hash } from './math.js';
import { topLeftFrameBounds } from './sprite-sheet.js';

export type NaturalId='fire-orb'|'fire-flipbook'|'lightning-branch'|'lightning-cage'|'ice-burst'|'ice-shatter';
export type NaturalPart={mesh:Mesh;base:Vector3;emitter:number;local:number;role:string;homeScale:Vector3};
type BuildContext={
  scene:Scene; id:string; hue:string; base:Vector3; emitter:number; seed:number; fireAsset?:string;
  add:(mesh:Mesh,base:Vector3,emitter:number,local:number,role:string)=>Mesh;
  emissive:(name:string,hex:string,alpha?:number)=>StandardMaterial;
  trackMaterial:(material:Material)=>void; trackTexture:(texture:BaseTexture)=>void;
};
type AnimateContext={id:string;part:NaturalPart;time:number;seed:number;multi:number;life:number;charge:number;impact:number;tail:number};
const naturalIds=new Set<string>(['fire-orb','fire-flipbook','lightning-branch','lightning-cage','ice-burst','ice-shatter']);
export const isNaturalId=(id:string):id is NaturalId=>naturalIds.has(id);
const clamp01=(x:number)=>Math.max(0,Math.min(1,x));
const smooth=(a:number,b:number,x:number)=>{const p=clamp01((x-a)/(b-a));return p*p*(3-2*p);};
const rgb=(hex:string)=>Color3.FromHexString(hex);

function softMaterial(ctx:BuildContext,name:string,color:Color3,alpha:number,emissive=.04){
  const m=new StandardMaterial(name,ctx.scene);m.diffuseColor=color;m.emissiveColor=color.scale(emissive);m.specularColor=color.scale(.08);m.alpha=alpha;m.backFaceCulling=false;m.needDepthPrePass=true;ctx.trackMaterial(m);return m;
}
function iceMaterial(ctx:BuildContext,name:string,shade:number,alpha:number){
  const m=new StandardMaterial(name,ctx.scene),c=new Color3(.35,.78,1).scale(shade);
  m.diffuseColor=c.scale(.66);m.emissiveColor=c.scale(.27);m.specularColor=new Color3(.82,.97,1);m.specularPower=72;m.alpha=alpha;m.backFaceCulling=false;m.needDepthPrePass=true;ctx.trackMaterial(m);return m;
}
function orbFlowMaterial(ctx:BuildContext){
  const key='vfxNaturalOrbFlow';
  if(!Effect.ShadersStore[`${key}VertexShader`]){
    Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec2 uv;uniform mat4 worldViewProjection;varying vec2 vUV;void main(){vUV=uv;gl_Position=worldViewProjection*vec4(position,1.);}`;
    Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec2 vUV;uniform float time;uniform float opacity;void main(){vec2 p=vUV;float headDist=length((p-vec2(.76,.5))*vec2(1.9,1.05));float headNoise=sin(p.y*31.+time*8.)*.012+sin((p.x+p.y)*23.-time*5.)*.009;float head=1.-smoothstep(.225+headNoise,.265+headNoise,headDist);float outerHead=1.-smoothstep(.265+headNoise,.315+headNoise,headDist);float x=clamp(p.x/.76,0.,1.);float center=.5+.055*sin(p.x*13.-time*7.)+.024*sin(p.x*31.+time*11.);float thick=.035+.19*pow(x,1.3);thick*=.82+.18*sin(p.x*39.+time*4.)*sin(p.x*17.-time*9.);float tail=1.-smoothstep(thick,thick+.035,abs(p.y-center));tail*=smoothstep(.015,.11,p.x)*(1.-smoothstep(.7,.78,p.x));float outerTail=1.-smoothstep(thick+.025,thick+.075,abs(p.y-center));outerTail*=smoothstep(.01,.09,p.x)*(1.-smoothstep(.69,.79,p.x));float forkCenter=center+.14+.045*sin(p.x*22.+time*8.);float forkThick=.018+.07*pow(x,1.7);float fork=(1.-smoothstep(forkThick,forkThick+.024,abs(p.y-forkCenter)))*smoothstep(.2,.52,p.x)*(1.-smoothstep(.68,.75,p.x));float silhouette=max(head,max(tail,fork));float softOuter=max(outerHead,outerTail);float coreHead=1.-smoothstep(.07,.16,headDist);float coreTail=(1.-smoothstep(thick*.18,thick*.52,abs(p.y-center)))*smoothstep(.18,.62,p.x)*(1.-smoothstep(.65,.75,p.x));float hot=max(coreHead,coreTail);vec3 edge=vec3(.96,.11,.015),mid=vec3(1.,.31,.035),core=vec3(1.,.88,.34);vec3 color=mix(edge,mid,smoothstep(.05,.7,silhouette));color=mix(color,core,clamp(hot,0.,1.));float bounds=smoothstep(.012,.055,p.x)*(1.-smoothstep(.94,.99,p.x))*smoothstep(.015,.07,p.y)*(1.-smoothstep(.93,.99,p.y));float alpha=max(silhouette*(.72+.28*hot),softOuter*.2)*bounds*opacity;gl_FragColor=vec4(color,alpha);}`;
  }
  const material=new ShaderMaterial('continuous directional flame flow',ctx.scene,{vertex:key,fragment:key},{attributes:['position','uv'],uniforms:['worldViewProjection','time','opacity'],needAlphaBlending:true});material.backFaceCulling=false;material.setFloat('opacity',0);ctx.trackMaterial(material);return material;
}
function flipbookMaterial(ctx:BuildContext,texture:Texture){
  const key='vfxNaturalFlipbook';
  if(!Effect.ShadersStore[`${key}VertexShader`]){
    Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec2 uv;uniform mat4 worldViewProjection;varying vec2 vUV;void main(){vUV=uv;gl_Position=worldViewProjection*vec4(position,1.);}`;
    Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec2 vUV;uniform sampler2D sheet;uniform vec4 frameRect;uniform float time;uniform float opacity;void main(){vec2 uv=mix(frameRect.xy,frameRect.zw,vUV);vec4 tex=texture2D(sheet,uv);float x=abs(vUV.x-.5)*2.;float roundedBottom=.075+.16*x*x+.025*sin(vUV.x*19.+time*3.);float bottom=smoothstep(roundedBottom,roundedBottom+.105,vUV.y);float width=max(.18,.98-vUV.y*.5);float sides=1.-smoothstep(width-.13,width,x);float crown=1.-smoothstep(.91,1.,vUV.y);float torn=.88+.12*sin(vUV.x*43.+sin(vUV.y*31.+time*7.));float shape=bottom*sides*crown*torn;float alpha=smoothstep(.05,.42,tex.a)*shape*opacity;vec3 painted=mix(tex.rgb,vec3(1.,.4,.045),.16);painted+=vec3(1.,.38,.035)*smoothstep(.62,.98,tex.r+tex.g*.35)*.12;gl_FragColor=vec4(painted,alpha*.92);}`;
  }
  const material=new ShaderMaterial('upright painterly flame',ctx.scene,{vertex:key,fragment:key},{attributes:['position','uv'],uniforms:['worldViewProjection','frameRect','time','opacity'],samplers:['sheet'],needAlphaBlending:true});
  material.backFaceCulling=false;material.setFloat('opacity',0);material.setTexture('sheet',texture);ctx.trackMaterial(material);
  return material;
}
function tube(ctx:BuildContext,name:string,path:Vector3[],radius:number,material:Material,k:number,role:string){
  const mesh=MeshBuilder.CreateTube(name,{path,radius,tessellation:6,cap:Mesh.CAP_ALL},ctx.scene);mesh.material=material;return ctx.add(mesh,ctx.base,ctx.emitter,k,role);
}
function jitteredPath(seed:number,start:Vector3,end:Vector3,steps:number,amount:number){
  const points:Vector3[]=[];
  for(let j=0;j<=steps;j++){const u=j/steps,p=Vector3.Lerp(start,end,u),fade=Math.sin(Math.PI*u);p.y+=(hash(seed,j)-.5)*amount*fade;p.z+=(hash(seed+71,j)-.5)*amount*fade;points.push(p);}
  return points;
}

export function buildNatural(ctx:BuildContext){
  if(!isNaturalId(ctx.id))return false;
  const {scene,id,base,emitter:e,seed}=ctx;
  if(id==='fire-orb'){
    const flow=MeshBuilder.CreatePlane('world aligned vertical fire flow',{width:2.75,height:1.45,sideOrientation:Mesh.DOUBLESIDE},scene);flow.material=orbFlowMaterial(ctx);ctx.add(flow,base,e,0,'orb-flow');
    const cross=MeshBuilder.CreatePlane('world aligned cross fire flow',{width:2.75,height:1.22,sideOrientation:Mesh.DOUBLESIDE},scene);cross.material=orbFlowMaterial(ctx);ctx.add(cross,base,e,1,'orb-flow-cross');
    const core=MeshBuilder.CreateSphere('small physical white-hot core',{diameter:.26,segments:12},scene);core.material=ctx.emissive('small hot core','#fff0a3',.94);ctx.add(core,base,e,2,'orb-core');
    for(let k=0;k<13;k++){const ember=MeshBuilder.CreateSphere('fire impact ember',{diameter:.055+(k%4)*.025,segments:5},scene);ember.material=ctx.emissive('hot ember',k%3?'#ff7c32':'#ffe29a',.82);ctx.add(ember,base,e,3+k,'orb-ember');}
    const smokeMat=softMaterial(ctx,'cool violet smoke',new Color3(.23,.2,.3),.22,.015);
    for(let k=0;k<7;k++){const smoke=MeshBuilder.CreateSphere('soft impact smoke',{diameter:.5+(k%3)*.18,segments:10},scene);smoke.material=smokeMat;ctx.add(smoke,base,e,16+k,'orb-smoke');}
    for(let k=0;k<3;k++){const ring=MeshBuilder.CreateTorus('layered fire impact',{diameter:.72+k*.22,thickness:.07-k*.012,tessellation:40},scene);ring.rotation.x=Math.PI/2;ring.material=ctx.emissive('impact falloff',k?'#ff712b':'#fff0a3',.72-k*.14);ctx.add(ring,base,e,23+k,'orb-impact');}
  }
  if(id==='fire-flipbook'){
    if(ctx.fireAsset){const texture=new Texture(ctx.fireAsset,ctx.scene,false,true,Texture.BILINEAR_SAMPLINGMODE);texture.hasAlpha=true;texture.wrapU=Texture.CLAMP_ADDRESSMODE;texture.wrapV=Texture.CLAMP_ADDRESSMODE;ctx.trackTexture(texture);for(let k=0;k<3;k++){const flame=MeshBuilder.CreatePlane('layered upright CC0 flame crown',{width:1.48-k*.18,height:2.18-k*.22,sideOrientation:Mesh.DOUBLESIDE},scene);flame.billboardMode=Mesh.BILLBOARDMODE_ALL;flame.material=flipbookMaterial(ctx,texture);ctx.add(flame,base,e,k,'sheet');}}
    for(let k=0;k<10;k++){const ember=MeshBuilder.CreateSphere('rising flame ember',{diameter:.045+(k%4)*.025,segments:5},scene);ember.material=ctx.emissive('flipbook ember',k%3?'#ff8a34':'#ffe2a0',.74);ctx.add(ember,base,e,k+3,'flip-ember');}
    const smokeMat=softMaterial(ctx,'soft grey purple wisp',new Color3(.29,.27,.36),.18,.01);
    for(let k=0;k<6;k++){const smoke=MeshBuilder.CreateSphere('rising soft smoke',{diameter:.34+(k%3)*.14,segments:9},scene);smoke.material=smokeMat;ctx.add(smoke,base,e,13+k,'flip-smoke');}
  }
  if(id==='lightning-branch'){
    const main=ctx.emissive('lightning white core','#efffff',.98),glow=ctx.emissive('lightning cyan aura',ctx.hue,.24),branch=ctx.emissive('lightning branch',ctx.hue,.82);
    const path=jitteredPath(seed+e*97,new Vector3(-2.15,.55,0),new Vector3(1.55,.5,0),11,.48);
    tube(ctx,'thick directed bolt aura',path,.105,glow,0,'bolt-aura');tube(ctx,'thick directed bolt core',path,.045,main,1,'bolt-core');
    for(let k=0;k<6;k++){const from=path[2+k],dir=k%2?1:-1,end=from.add(new Vector3(.38+.18*hash(seed,k),dir*(.38+.42*hash(seed+8,k)),(hash(seed+16,k)-.5)*.85));tube(ctx,'thin forked branch',jitteredPath(seed+101+k,from,end,3,.16),.018+(k%2)*.007,branch,2+k,'bolt-branch');}
    for(let k=0;k<9;k++){const spark=MeshBuilder.CreateSphere('contact spark',{diameter:.05+(k%3)*.025,segments:5},scene);spark.material=k%3?branch:main;ctx.add(spark,base,e,8+k,'bolt-spark');}
  }
  if(id==='lightning-cage'){
    const core=ctx.emissive('cage bolt core','#f2f4ff',.94),aura=ctx.emissive('cage violet aura',ctx.hue,.25);
    for(let k=0;k<7;k++){const angle=k*Math.PI*2/7,start=new Vector3(Math.cos(angle)*1.2,-1.35,Math.sin(angle)*1.2),end=new Vector3(Math.cos(angle)*1.2,1.55,Math.sin(angle)*1.2),path=jitteredPath(seed+e*71+k,start,end,8,.2);tube(ctx,'enclosing lightning aura',path,.075,aura,k*2,'cage-aura');tube(ctx,'enclosing lightning core',path,.027,core,k*2+1,'cage-pillar');}
    for(let k=0;k<2;k++){const path:Vector3[]=[];for(let j=0;j<=32;j++){const a=j*Math.PI*2/32,r=1.2+.055*Math.sin(j*1.7+k);path.push(new Vector3(Math.cos(a)*r,-.65+k*1.45,Math.sin(a)*r));}tube(ctx,'cage binding ring',path,.024,core,14+k,'cage-ring');}
    for(let k=0;k<8;k++){const spark=MeshBuilder.CreateSphere('cage contact spark',{diameter:.055+(k%2)*.025,segments:5},scene);spark.material=core;ctx.add(spark,base,e,16+k,'cage-spark');}
  }
  if(id==='ice-burst'){
    const ice=[iceMaterial(ctx,'ice shadow facet',.68,.94),iceMaterial(ctx,'ice blue facet',.94,.9),iceMaterial(ctx,'ice highlight facet',1.28,.86)];
    for(let k=0;k<15;k++){const tier=k<5?0:k<10?1:2,h=tier===0?2.2:tier===1?1.5:.78,shard=MeshBuilder.CreateCylinder('staggered faceted ice',{height:h*(.85+hash(seed+e*41,k)*.32),diameterTop:0,diameterBottom:(tier===0?.42:tier===1?.29:.16),tessellation:5},scene);shard.material=ice[k%ice.length];ctx.add(shard,base,e,k,tier===2?'ice-splinter':'ice-crystal');}
    for(let k=0;k<12;k++){const frost=MeshBuilder.CreatePolyhedron('dispersed frost chip',{type:0,size:.055+(k%3)*.025},scene);frost.material=ice[2];ctx.add(frost,base,e,15+k,'ice-frost');}
  }
  if(id==='ice-shatter'){
    const ice=[iceMaterial(ctx,'shatter deep blue',.56,.88),iceMaterial(ctx,'shatter mid blue',.82,.82),iceMaterial(ctx,'shatter pale edge',1.1,.76)];
    for(let k=0;k<4;k++){const anchor=MeshBuilder.CreateCylinder('breaking ice anchor',{height:1.15-k*.15,diameterTop:0,diameterBottom:.28-k*.025,tessellation:5},scene);anchor.material=ice[k%3];ctx.add(anchor,base,e,k,'shatter-anchor');}
    for(let k=0;k<18;k++){const shard=MeshBuilder.CreatePolyhedron('flying faceted shard',{type:k%2?0:1,size:.1+hash(seed+3+e,k)*.2},scene);shard.scaling.set(.5,1.5,.58);shard.material=ice[k%3];ctx.add(shard,base,e,4+k,'shatter-fragment');}
    for(let k=0;k<12;k++){const frost=MeshBuilder.CreateSphere('shatter frost mote',{diameter:.035+(k%4)*.018,segments:4},scene);frost.material=ice[2];ctx.add(frost,base,e,22+k,'shatter-frost');}
  }
  return true;
}

export function animateNatural(ctx:AnimateContext){
  if(!isNaturalId(ctx.id))return false;
  const {part:p,time:t,seed,multi,life,charge:c,impact:hit,tail:after}=ctx,{mesh,base,emitter:e,local:k,role}=p;
  const r=hash(seed+e*101,k+17),a=hash(seed+e*29,k)*Math.PI*2;
  if(ctx.id==='fire-orb'){
    const flight=smooth(.68,1.34,t),pos=Vector3.Lerp(new Vector3(-1.72,.5,0),new Vector3(.78,.32,0),flight),flightWindow=smooth(.2,.48,t)*(1-smooth(1.28,1.62,t)),burst=smooth(1.02,1.3,t)*(1-smooth(2.1,2.72,t));
    const strength=Math.max(c*.94,flightWindow,hit*.58);
    if(role==='orb-flow'||role==='orb-flow-cross'){mesh.position.addInPlace(pos).addInPlace(new Vector3(-.715,0,-.55));if(role==='orb-flow-cross')mesh.rotation.x=Math.PI/2;mesh.scaling.scaleInPlace(multi*(.18+.82*strength));const opacity=life*strength*(role==='orb-flow-cross'?.46:1);(mesh.material as ShaderMaterial).setFloat('opacity',opacity);mesh.visibility=opacity;}
    else if(role==='orb-core'){mesh.position.addInPlace(pos).addInPlace(new Vector3(0,0,-.55));mesh.scaling.scaleInPlace(multi*(.35+.72*strength));mesh.visibility=life*strength*.9;}
    else if(role==='orb-ember'){const q=k-3,burstAge=smooth(1.08,2.55,t),rad=burstAge*(.4+r*1.15);mesh.position.addInPlace(new Vector3(.78+Math.cos(a)*rad,.25+(r-.25)*burstAge*1.7-burstAge*burstAge*.55,Math.sin(a)*rad-.25));mesh.scaling.scaleInPlace(multi*(.55+.8*(1-burstAge)));mesh.visibility=life*burst*(.42+.58*r);}
    else if(role==='orb-smoke'){const q=k-16,u=smooth(1.28,2.85,t),angle=a+q*.73;mesh.position.addInPlace(new Vector3(.78+Math.cos(angle)*u*(.18+r*.45),.25+u*(.35+r*.9),-.18+Math.sin(angle)*u*(.18+r*.42)));mesh.scaling.scaleInPlace(multi*(.2+u*(.72+r*.62)));mesh.visibility=life*smooth(1.25,1.72,t)*(1-smooth(2.55,3,t))*(.11+.12*r);}
    else {const q=k-23,wave=smooth(1.04,1.54,t);mesh.position.addInPlace(new Vector3(.78,-1.36+.018*q,-.18));mesh.scaling.scaleInPlace(multi*(.08+wave*(1.25+q*.38)));mesh.visibility=life*hit*(.66-q*.13);}
  }
  if(ctx.id==='fire-flipbook'){
    const grow=smooth(.04,.72,t)*(1-.18*smooth(2.4,3,t));
    if(role==='sheet'){const frame=(Math.floor(t*30)+k*9)%64,b=topLeftFrameBounds(frame,8,8,512,512,.8),material=mesh.material as ShaderMaterial,offsets=[[-.27,-.16,-.08],[.28,-.25,.04],[.02,-.05,.13]];material.setVector4('frameRect',new Vector4(b.u0,b.v0,b.u1,b.v1));material.setFloat('time',t+k*.31);const opacity=life*grow*(k===0?.9:k===1?.75:.68);material.setFloat('opacity',opacity);mesh.position.addInPlace(new Vector3(offsets[k][0],offsets[k][1],offsets[k][2]));mesh.scaling.scaleInPlace(multi*(.12+.88*grow));mesh.visibility=opacity;}
    else if(role==='flip-ember'){const q=k-3,u=(t*.42+hash(seed+e*11,q))%1,drift=Math.sin(t*3.2+q)*(.12+.18*r);mesh.position.addInPlace(new Vector3(drift+Math.cos(a)*(.18+r*.38),-.7+u*2.65,Math.sin(a)*.24));mesh.scaling.scaleInPlace(multi*(.45+.65*(1-u)));mesh.visibility=life*grow*(.28+.58*(1-u))*smooth(.08,.22,u);}
    else {const q=k-13,u=smooth(.72+q*.1,2.75,t),drift=Math.sin(q*2.1+t*.8)*(.1+.15*r);mesh.position.addInPlace(new Vector3(drift,-.15+u*(1.25+r*.7),Math.cos(a)*.18));mesh.scaling.scaleInPlace(multi*(.18+u*(.55+r*.45)));mesh.visibility=life*smooth(.6+q*.08,1.18+q*.08,t)*(1-smooth(2.35,3,t))*(.09+.08*r);}
  }
  if(ctx.id==='lightning-branch'){
    const travel=smooth(.16,.62,t),flicker=.58+.42*smooth(.45,.78,Math.sin(t*45+k*5.7)*.5+.5),strike=smooth(.12,.3,t)*(1-smooth(2.55,3,t));mesh.position.y=-.05;mesh.scaling.scaleInPlace(multi);
    if(role==='bolt-aura')mesh.visibility=life*strike*.28*flicker;else if(role==='bolt-core')mesh.visibility=life*strike*flicker;else if(role==='bolt-branch')mesh.visibility=life*strike*flicker*smooth(.22+k*.035,.48+k*.035,travel);else{const q=k-8,u=(t*.75+hash(seed+e,q))%1;mesh.position.addInPlace(new Vector3(1.55+Math.cos(a)*u*(.15+r*.45),.45+Math.sin(a)*u*(.12+r*.35),Math.sin(a)*u*(.2+r*.35)));mesh.scaling.scaleInPlace(multi*(.45+.65*(1-u)));mesh.visibility=life*strike*(1-u)*.86;}
  }
  if(ctx.id==='lightning-cage'){
    const form=smooth(.08,.7,t),flicker=.56+.44*smooth(.42,.75,Math.sin(t*39+k*4.3)*.5+.5);mesh.scaling.scaleInPlace(multi*form);mesh.rotation.y=(role==='cage-ring'?-.12:.1)*t;
    if(role==='cage-aura')mesh.visibility=life*.22*flicker;else if(role==='cage-pillar')mesh.visibility=life*.9*flicker;else if(role==='cage-ring')mesh.visibility=life*.74*flicker;else{const q=k-16,u=(t*.65+hash(seed+e,q))%1,angle=q*Math.PI*2/8;mesh.position.addInPlace(new Vector3(Math.cos(angle)*1.18,-1.18+u*2.6,Math.sin(angle)*1.18));mesh.scaling.scaleInPlace(.5+.65*(1-u));mesh.visibility=life*form*(1-u)*.8;}
  }
  if(ctx.id==='ice-burst'){
    if(role==='ice-crystal'||role==='ice-splinter'){const tier=role==='ice-splinter'?2:k<5?0:1,delay=.14+tier*.11+(k%5)*.045,grow=smooth(delay,delay+.55,t),angle=(k%5)*Math.PI*2/5+tier*.42,rad=tier===0?.42:tier===1?.72:1.02,lean=.2+tier*.12;mesh.position.addInPlace(new Vector3(Math.cos(angle)*rad,-.72-tier*.12,Math.sin(angle)*rad));mesh.rotation.z=-Math.cos(angle)*lean;mesh.rotation.x=Math.sin(angle)*lean;mesh.rotation.y=angle;mesh.scaling.scaleInPlace(multi*grow*(1-.14*smooth(2.55,3,t)));mesh.visibility=life*grow;}
    else {const q=k-15,u=smooth(.72+q*.025,2.45,t),angle=a+q*.4;mesh.position.addInPlace(new Vector3(Math.cos(angle)*u*(.65+r*.85),-.55+u*(.35+r*.85),Math.sin(angle)*u*(.65+r*.85)));mesh.scaling.scaleInPlace(multi*(.45+.55*(1-u)));mesh.visibility=life*smooth(.65,1.05,t)*(1-u*.52)*.7;}
  }
  if(ctx.id==='ice-shatter'){
    if(role==='shatter-anchor'){const q=k,grow=smooth(.16+q*.08,.78+q*.08,t),breakup=1-smooth(.92+q*.05,1.5+q*.06,t),angle=q*Math.PI*.5+.35;mesh.position.addInPlace(new Vector3(Math.cos(angle)*.28,-.88,Math.sin(angle)*.28));mesh.rotation.z=-Math.cos(angle)*.42;mesh.rotation.x=Math.sin(angle)*.42;mesh.scaling.scaleInPlace(multi*grow*breakup);mesh.visibility=life*breakup;}
    else if(role==='shatter-fragment'){const q=k-4,u=smooth(.72+q*.012,2.55,t),dir=new Vector3(Math.cos(a)*(1+r),.62+r*1.15,Math.sin(a)*(1+r));mesh.position.addInPlace(dir.scale(u*1.2)).addInPlace(new Vector3(0,-.15-u*u*1.1,0));mesh.rotation.set(a+t*(1.2+r*3.5),t*(2+r*3),a*.4);mesh.scaling.scaleInPlace(multi*smooth(.52,.92,t)*(1-.3*smooth(2.45,3,t)));mesh.visibility=life*smooth(.55,.88,t);}
    else {const q=k-22,u=smooth(.78+q*.018,2.5,t);mesh.position.addInPlace(new Vector3(Math.cos(a)*u*(.55+r*1.2),-.1+u*(.4+r*.8),Math.sin(a)*u*(.55+r*1.2)));mesh.scaling.scaleInPlace(multi);mesh.visibility=life*smooth(.7,1.05,t)*(1-u*.35)*.65;}
  }
  return true;
}
