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
  const key='vfxNaturalFacetedIce';
  if(!Effect.ShadersStore[`${key}VertexShader`]){
    Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec3 normal;uniform mat4 worldViewProjection;uniform mat4 world;varying vec3 vN;varying vec3 vP;varying vec3 vL;void main(){vN=normalize(mat3(world)*normal);vP=(world*vec4(position,1.)).xyz;vL=position;gl_Position=worldViewProjection*vec4(position,1.);}`;
    Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec3 vN;varying vec3 vP;varying vec3 vL;uniform vec3 cameraPosition;uniform float time;uniform float opacity;uniform float shade;uniform float alphaBase;float hash21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}void main(){vec3 n=normalize(vN),eye=normalize(cameraPosition-vP);float facing=max(0.,dot(n,normalize(vec3(-.35,.82,-.45))));float rim=pow(1.-abs(dot(n,eye)),3.2);float facets=step(.46,fract(dot(abs(n),vec3(2.73,4.17,5.31))+hash21(floor(vL.xz*6.))*.35));float tip=smoothstep(-.18,.5,vL.y);float crack=1.-smoothstep(.012,.055,abs(fract(vL.y*3.1+vL.x*2.2+vL.z*1.7)-.5));vec3 deep=vec3(.025,.23,.3),mid=vec3(.075,.6,.79),cold=vec3(.84,.99,1.);vec3 color=mix(deep,mid,clamp(.26+facing*.64+facets*.17,0.,1.));color=mix(color,cold,clamp(rim*.98+tip*.26+crack*.13,0.,1.));float a=alphaBase*(.8+rim*.2)*opacity;gl_FragColor=vec4(color*(.82+shade*.34),a);}`;
  }
  const m=new ShaderMaterial(name,ctx.scene,{vertex:key,fragment:key},{attributes:['position','normal'],uniforms:['worldViewProjection','world','cameraPosition','time','opacity','shade','alphaBase'],needAlphaBlending:true});
  m.setFloat('shade',shade);m.setFloat('alphaBase',alpha);m.setFloat('opacity',0);m.backFaceCulling=false;ctx.trackMaterial(m);return m;
}
function smokeMaterial(ctx:BuildContext,name:string,tint:Color3,variation:number){
  const key='vfxNaturalSmokeVolume';
  if(!Effect.ShadersStore[`${key}VertexShader`]){
    Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec3 normal;uniform mat4 worldViewProjection;uniform mat4 world;varying vec3 vN;varying vec3 vP;varying vec3 vL;void main(){vN=normalize(mat3(world)*normal);vP=(world*vec4(position,1.)).xyz;vL=position;gl_Position=worldViewProjection*vec4(position,1.);}`;
    Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec3 vN;varying vec3 vP;varying vec3 vL;uniform vec3 cameraPosition;uniform vec3 tint;uniform float time;uniform float opacity;uniform float variation;float hash31(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}float noise3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(hash31(i),hash31(i+vec3(1,0,0)),f.x),mix(hash31(i+vec3(0,1,0)),hash31(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash31(i+vec3(0,0,1)),hash31(i+vec3(1,0,1)),f.x),mix(hash31(i+vec3(0,1,1)),hash31(i+vec3(1,1,1)),f.x),f.y),f.z);}void main(){vec3 eye=normalize(cameraPosition-vP),normal=normalize(vN);float facing=abs(dot(normal,eye));vec3 q=vL*3.4+vec3(variation*7.1,-time*.36,time*.11);float n=noise3(q)*.62+noise3(q*2.13+4.7)*.28+noise3(q*4.07)*.1;float density=smoothstep(.25,.7,n+facing*.16);float soft=smoothstep(.02,.34,facing);float light=.72+.25*max(0.,dot(normal,normalize(vec3(-.5,.8,-.35))));float a=density*soft*opacity;gl_FragColor=vec4(tint*light,a);}`;
  }
  const m=new ShaderMaterial(name,ctx.scene,{vertex:key,fragment:key},{attributes:['position','normal'],uniforms:['worldViewProjection','world','cameraPosition','tint','time','opacity','variation'],needAlphaBlending:true});
  m.setColor3('tint',tint);m.setFloat('variation',variation);m.setFloat('opacity',0);m.backFaceCulling=false;ctx.trackMaterial(m);return m;
}
function groundMistMaterial(ctx:BuildContext,name:string,variation:number){
  const key='vfxNaturalGroundMist';
  if(!Effect.ShadersStore[`${key}VertexShader`]){
    Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec2 uv;uniform mat4 worldViewProjection;varying vec2 vUV;void main(){vUV=uv;gl_Position=worldViewProjection*vec4(position,1.);}`;
    Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec2 vUV;uniform float time;uniform float opacity;uniform float variation;float hash21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);}void main(){vec2 q=(vUV-.5)*2.;float n=noise2(q*2.4+vec2(variation*7.3,time*.12))*.66+noise2(q*5.1+vec2(-time*.17,variation*11.1))*.34;float warped=length(q*(.9+.16*(n-.5)));float radial=1.-smoothstep(.3+.1*n,.92+.12*n,warped);float wisps=smoothstep(.18,.82,n+radial*.42);float a=radial*(.48+.52*wisps)*opacity;vec3 cold=mix(vec3(.27,.42,.48),vec3(.46,.67,.72),n);gl_FragColor=vec4(cold,a);}`;
  }
  const m=new ShaderMaterial(name,ctx.scene,{vertex:key,fragment:key},{attributes:['position','uv'],uniforms:['worldViewProjection','time','opacity','variation'],needAlphaBlending:true});
  m.setFloat('variation',variation);m.setFloat('opacity',0);m.backFaceCulling=false;ctx.trackMaterial(m);return m;
}
function orbFlowMaterial(ctx:BuildContext){
  const key='vfxNaturalOrbFlow';
  if(!Effect.ShadersStore[`${key}VertexShader`]){
    Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec2 uv;uniform mat4 worldViewProjection;varying vec2 vUV;void main(){vUV=uv;gl_Position=worldViewProjection*vec4(position,1.);}`;
    Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec2 vUV;uniform float time;uniform float opacity;float hash21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);}float fbm(vec2 p){float v=0.,a=.52;for(int i=0;i<4;i++){v+=a*noise2(p);p=p*2.03+vec2(7.1,3.7);a*=.5;}return v;}void main(){vec2 p=vUV;float adv=time*1.8;float large=fbm(vec2(p.x*4.2-adv,p.y*3.1+adv*.18));float fine=fbm(vec2(p.x*11.-adv*2.4,p.y*8.+adv*.32));float warp=(large-.5)*.14+(fine-.5)*.055;float headDist=length((p-vec2(.765,.5+warp*.28))*vec2(1.82,1.04));float headEdge=.255+warp*.25;float head=1.-smoothstep(headEdge,headEdge+.052,headDist);float headOuter=1.-smoothstep(headEdge+.025,headEdge+.105,headDist);float x=clamp(p.x/.77,0.,1.);float center=.5+(large-.5)*.16+.038*sin(p.x*19.-adv*2.2);float thick=(.016+.185*pow(x,1.5))*(.58+.65*large);float d=abs(p.y-center);float tail=(1.-smoothstep(thick,thick+.036,d))*smoothstep(.025,.14,p.x)*(1.-smoothstep(.69,.785,p.x));tail*=smoothstep(.35,.63,large+fine*.3+x*.12);float tongueA=(1.-smoothstep(.015+.052*x,.04+.064*x,abs(p.y-(center+.14+.09*(large-.5)))))*smoothstep(.13,.4,p.x)*(1.-smoothstep(.57,.72,p.x));float tongueB=(1.-smoothstep(.012+.04*x,.036+.055*x,abs(p.y-(center-.145-.075*(fine-.5)))))*smoothstep(.22,.45,p.x)*(1.-smoothstep(.6,.74,p.x));tongueA*=smoothstep(.34,.58,fine+large*.18);tongueB*=smoothstep(.3,.56,large+fine*.16);float body=max(head,max(tail,max(tongueA,tongueB)));float outer=max(headOuter,(1.-smoothstep(thick+.02,thick+.09,d))*smoothstep(.015,.11,p.x)*(1.-smoothstep(.68,.8,p.x)));float hotHead=1.-smoothstep(.035,.16,headDist);float heatField=clamp(large*.72+fine*.52-.18+d/max(thick,.025)*-.12,0.,1.);float headPockets=clamp(hotHead*.62+heatField*.74,0.,1.);float tailCore=(1.-smoothstep(thick*.08,thick*.72,d))*smoothstep(.16,.64,p.x)*(1.-smoothstep(.65,.74,p.x));float heat=clamp(max(headPockets,tailCore*(.25+heatField*.92)),0.,1.);vec3 ember=vec3(.22,.008,.002),orange=vec3(1.,.11,.006),yellow=vec3(1.,.58,.045),whiteHot=vec3(1.,.96,.56);vec3 color=mix(ember,orange,smoothstep(.12,.46,heat));color=mix(color,yellow,smoothstep(.42,.72,heat));color=mix(color,whiteHot,smoothstep(.72,.94,heat));float bounds=smoothstep(.015,.09,p.x)*(1.-smoothstep(.91,.985,p.x))*smoothstep(.012,.065,p.y)*(1.-smoothstep(.935,.99,p.y));float porous=mix(.46,1.,smoothstep(.28,.66,large+fine*.28));float alpha=max(body*(.65+.35*heat)*porous,outer*.15)*bounds*opacity;gl_FragColor=vec4(color,alpha);}`;
  }
  const material=new ShaderMaterial('continuous directional flame flow',ctx.scene,{vertex:key,fragment:key},{attributes:['position','uv'],uniforms:['worldViewProjection','time','opacity'],needAlphaBlending:true});material.backFaceCulling=false;material.setFloat('opacity',0);ctx.trackMaterial(material);return material;
}
function orbHeadMaterial(ctx:BuildContext){
  const key='vfxNaturalOrbHead';
  if(!Effect.ShadersStore[`${key}VertexShader`]){
    Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec3 normal;uniform mat4 worldViewProjection;uniform mat4 world;varying vec3 vN;varying vec3 vP;varying vec3 vL;void main(){vN=normalize(mat3(world)*normal);vP=(world*vec4(position,1.)).xyz;vL=position;gl_Position=worldViewProjection*vec4(position,1.);}`;
    Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec3 vN;varying vec3 vP;varying vec3 vL;uniform vec3 cameraPosition;uniform float time;uniform float opacity;float n3(vec3 p){return sin(p.x)*sin(p.y*1.37)*sin(p.z*.83);}void main(){vec3 n=normalize(vN),eye=normalize(cameraPosition-vP);float rim=pow(1.-abs(dot(n,eye)),2.4);float flow=n3(vL*18.+vec3(-time*8.,time*3.,time*5.));float hot=clamp(.56-dot(vL,vL)*5.+flow*.18,0.,1.);vec3 c=mix(vec3(.42,.025,.004),vec3(1.,.23,.012),.58+flow*.22);c=mix(c,vec3(1.,.91,.4),hot);float a=(.76+rim*.2)*opacity;gl_FragColor=vec4(c,a);}`;
  }
  const m=new ShaderMaterial('curved turbulent fire head',ctx.scene,{vertex:key,fragment:key},{attributes:['position','normal'],uniforms:['worldViewProjection','world','cameraPosition','time','opacity'],needAlphaBlending:true});m.setFloat('opacity',0);m.backFaceCulling=false;ctx.trackMaterial(m);return m;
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
    const head=MeshBuilder.CreateIcoSphere('curved turbulent flame head',{radius:.36,subdivisions:2},scene);head.scaling.set(1.12,.82,.82);head.material=orbHeadMaterial(ctx);ctx.add(head,base,e,2,'orb-head');
    if(ctx.fireAsset){const texture=new Texture(ctx.fireAsset,ctx.scene,false,true,Texture.BILINEAR_SAMPLINGMODE);texture.hasAlpha=true;texture.wrapU=Texture.CLAMP_ADDRESSMODE;texture.wrapV=Texture.CLAMP_ADDRESSMODE;ctx.trackTexture(texture);for(let k=0;k<2;k++){const lick=MeshBuilder.CreatePlane('small painted projectile flame tongue',{width:.7-k*.1,height:1.18-k*.12,sideOrientation:Mesh.DOUBLESIDE},scene);lick.rotation.z=Math.PI/2;lick.material=flipbookMaterial(ctx,texture);ctx.add(lick,base,e,26+k,'orb-sheet-tail');}}
    const core=MeshBuilder.CreateSphere('small physical white-hot core',{diameter:.26,segments:12},scene);core.material=ctx.emissive('small hot core','#fff0a3',.94);ctx.add(core,base,e,2,'orb-core');
    for(let k=0;k<13;k++){const ember=MeshBuilder.CreateSphere('fire impact ember',{diameter:.055+(k%4)*.025,segments:5},scene);ember.material=ctx.emissive('hot ember',k%3?'#ff7c32':'#ffe29a',.82);ctx.add(ember,base,e,3+k,'orb-ember');}
    for(let k=0;k<7;k++){const smoke=MeshBuilder.CreateSphere('soft impact smoke wisp',{diameter:.6+(k%3)*.16,segments:18},scene);smoke.scaling.set(.72+hash(seed+e*31,k)*.45,1.05+hash(seed+e*47,k)*.7,.8+hash(seed+e*59,k)*.35);smoke.material=smokeMaterial(ctx,`warm charcoal impact smoke ${k}`,new Color3(.34,.29,.27),hash(seed+e*61,k));ctx.add(smoke,base,e,16+k,'orb-smoke');}
    for(let k=0;k<3;k++){const ring=MeshBuilder.CreateTorus('layered fire impact',{diameter:.72+k*.22,thickness:.07-k*.012,tessellation:40},scene);ring.rotation.x=Math.PI/2;ring.material=ctx.emissive('impact falloff',k?'#ff712b':'#fff0a3',.72-k*.14);ctx.add(ring,base,e,23+k,'orb-impact');}
  }
  if(id==='fire-flipbook'){
    if(ctx.fireAsset){const texture=new Texture(ctx.fireAsset,ctx.scene,false,true,Texture.BILINEAR_SAMPLINGMODE);texture.hasAlpha=true;texture.wrapU=Texture.CLAMP_ADDRESSMODE;texture.wrapV=Texture.CLAMP_ADDRESSMODE;ctx.trackTexture(texture);for(let k=0;k<3;k++){const flame=MeshBuilder.CreatePlane('layered upright CC0 flame crown',{width:1.48-k*.18,height:2.18-k*.22,sideOrientation:Mesh.DOUBLESIDE},scene);flame.billboardMode=Mesh.BILLBOARDMODE_ALL;flame.material=flipbookMaterial(ctx,texture);ctx.add(flame,base,e,k,'sheet');}}
    for(let k=0;k<10;k++){const ember=MeshBuilder.CreateSphere('rising flame ember',{diameter:.045+(k%4)*.025,segments:5},scene);ember.material=ctx.emissive('flipbook ember',k%3?'#ff8a34':'#ffe2a0',.74);ctx.add(ember,base,e,k+3,'flip-ember');}
    for(let k=0;k<6;k++){const smoke=MeshBuilder.CreateSphere('rising soft smoke wisp',{diameter:.4+(k%3)*.11,segments:18},scene);smoke.scaling.set(.65+hash(seed+e*43,k)*.42,1.1+hash(seed+e*53,k)*.65,.72+hash(seed+e*67,k)*.4);smoke.material=smokeMaterial(ctx,`warm grey rising smoke ${k}`,new Color3(.31,.28,.28),hash(seed+e*79,k));ctx.add(smoke,base,e,13+k,'flip-smoke');}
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
    for(let k=0;k<15;k++){const tier=k<4?0:k<9?1:2,h=tier===0?2.35:tier===1?1.45:.7,shard=MeshBuilder.CreateCylinder('clustered faceted ice',{height:h*(.72+hash(seed+e*41,k)*.62),diameterTop:0,diameterBottom:(tier===0?.5:tier===1?.31:.17)*( .78+hash(seed+e*17,k)*.4),tessellation:k%3===0?6:5},scene);shard.material=ice[(k+tier)%ice.length];ctx.add(shard,base,e,k,tier===2?'ice-splinter':'ice-crystal');}
    for(let k=0;k<12;k++){const frost=MeshBuilder.CreatePolyhedron('dispersed frost chip',{type:0,size:.055+(k%3)*.025},scene);frost.material=ice[2];ctx.add(frost,base,e,15+k,'ice-frost');}
    for(let k=0;k<5;k++){const fog=MeshBuilder.CreatePlane('ground-hugging noise mist',{width:1.2+(k%2)*.28,height:.7+(k%3)*.12,sideOrientation:Mesh.DOUBLESIDE},scene);fog.material=groundMistMaterial(ctx,`soft blue radial frost mist ${k}`,hash(seed+e*83,k));ctx.add(fog,base,e,27+k,'ice-mist');}
  }
  if(id==='ice-shatter'){
    const ice=[iceMaterial(ctx,'shatter deep blue',.56,.88),iceMaterial(ctx,'shatter mid blue',.82,.82),iceMaterial(ctx,'shatter pale edge',1.1,.76)];
    for(let k=0;k<4;k++){const anchor=MeshBuilder.CreateCylinder('foreground breaking ice anchor',{height:1.4-k*.18,diameterTop:0,diameterBottom:.36-k*.035,tessellation:k===0?6:5},scene);anchor.material=ice[k%3];ctx.add(anchor,base,e,k,'shatter-anchor');}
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
    const launch=smooth(.58,1.28,t),flight=Math.pow(launch,1.75),pos=Vector3.Lerp(new Vector3(-1.72,.5,0),new Vector3(.78,.32,0),flight),flightWindow=smooth(.12,.42,t)*(1-smooth(1.3,1.48,t)),burst=smooth(1.12,1.29,t)*(1-smooth(1.7,2.18,t));
    const strength=Math.max(c*.94,flightWindow,burst*.72);
    if(role==='orb-flow'||role==='orb-flow-cross'){mesh.position.addInPlace(pos).addInPlace(new Vector3(-.715,0,-.55));if(role==='orb-flow-cross')mesh.rotation.x=Math.PI/2;mesh.scaling.scaleInPlace(multi*(.18+.82*strength));const opacity=life*strength*(role==='orb-flow-cross'?.46:1);(mesh.material as ShaderMaterial).setFloat('opacity',opacity);mesh.visibility=opacity;}
    else if(role==='orb-head'){mesh.position.addInPlace(pos).addInPlace(new Vector3(0,0,-.55));mesh.scaling.scaleInPlace(multi*(.24+.82*strength));const opacity=life*strength*.92;(mesh.material as ShaderMaterial).setFloat('opacity',opacity);mesh.visibility=opacity;}
    else if(role==='orb-core'){mesh.position.addInPlace(pos).addInPlace(new Vector3(0,0,-.55));mesh.scaling.scaleInPlace(multi*(.35+.72*strength));mesh.visibility=life*strength*.9;}
    else if(role==='orb-sheet-tail'){const q=k-26,frame=(Math.floor(t*34)+q*13)%64,b=topLeftFrameBounds(frame,8,8,512,512,.8),material=mesh.material as ShaderMaterial,opacity=life*strength*(q?.42:.58);material.setVector4('frameRect',new Vector4(b.u0,b.v0,b.u1,b.v1));material.setFloat('time',t+q*.27);material.setFloat('opacity',opacity);mesh.position.addInPlace(pos).addInPlace(new Vector3(-.34-q*.13,(q?-.07:.08),-.57+q*.05));mesh.rotation.z=Math.PI/2;mesh.scaling.scaleInPlace(multi*(.28+.72*strength));mesh.visibility=opacity;}
    else if(role==='orb-ember'){const q=k-3,burstAge=smooth(1.13,2.5,t),rad=burstAge*(.4+r*1.15);mesh.position.addInPlace(new Vector3(.78+Math.cos(a)*rad,.25+(r-.25)*burstAge*1.7-burstAge*burstAge*.55,Math.sin(a)*rad-.25));mesh.scaling.scaleInPlace(multi*(.55+.8*(1-burstAge)));mesh.visibility=life*burst*(.42+.58*r);}
    else if(role==='orb-smoke'){const q=k-16,u=smooth(1.28+q*.035,2.82,t),angle=a+q*.73,fade=1-smooth(2.62,3,t),opacity=life*smooth(1.22+q*.035,1.62+q*.035,t)*fade*(.38+.24*r);mesh.position.addInPlace(new Vector3(.78+Math.cos(angle)*u*(.15+r*.42),.24+u*(.4+r*.95),-.28+Math.sin(angle)*u*(.16+r*.38)));mesh.rotation.set(t*.08*(q%2?1:-1),a*.17,t*.11);mesh.scaling.scaleInPlace(multi*(.32+u*(.75+r*.72)));(mesh.material as ShaderMaterial).setFloat('opacity',opacity);mesh.visibility=opacity;}
    else {const q=k-23,wave=smooth(1.04,1.54,t);mesh.position.addInPlace(new Vector3(.78,-1.36+.018*q,-.18));mesh.scaling.scaleInPlace(multi*(.08+wave*(1.25+q*.38)));mesh.visibility=life*hit*(.66-q*.13);}
  }
  if(ctx.id==='fire-flipbook'){
    const inhale=smooth(.04,.46,t),flare=smooth(.42,.82,t),settle=1-.22*smooth(1.42,2.55,t),grow=inhale*(.54+.46*flare)*settle;
    if(role==='sheet'){const frame=(Math.floor((t<.48?t*20:.48*20+(t-.48)*38))+k*9)%64,b=topLeftFrameBounds(frame,8,8,512,512,.8),material=mesh.material as ShaderMaterial,offsets=[[-.27,-.16,-.08],[.28,-.25,.04],[.02,-.05,.13]],lick=1+.08*Math.sin(t*8.5+k*2.3);material.setVector4('frameRect',new Vector4(b.u0,b.v0,b.u1,b.v1));material.setFloat('time',t+k*.31);const opacity=life*grow*(k===0?.92:k===1?.77:.7);material.setFloat('opacity',opacity);mesh.position.addInPlace(new Vector3(offsets[k][0],offsets[k][1],offsets[k][2]));mesh.scaling.scaleInPlace(multi*(.1+.9*grow)*lick);mesh.visibility=opacity;}
    else if(role==='flip-ember'){const q=k-3,u=(t*.42+hash(seed+e*11,q))%1,drift=Math.sin(t*3.2+q)*(.12+.18*r);mesh.position.addInPlace(new Vector3(drift+Math.cos(a)*(.18+r*.38),-.7+u*2.65,Math.sin(a)*.24));mesh.scaling.scaleInPlace(multi*(.45+.65*(1-u)));mesh.visibility=life*grow*(.28+.58*(1-u))*smooth(.08,.22,u);}
    else {const q=k-13,u=smooth(.72+q*.1,2.75,t),drift=Math.sin(q*2.1+t*.8)*(.1+.15*r),opacity=life*smooth(.62+q*.08,1.12+q*.08,t)*(1-smooth(2.5,3,t))*(.3+.2*r);mesh.position.addInPlace(new Vector3(drift,-.15+u*(1.25+r*.7),Math.cos(a)*.18-.12));mesh.scaling.scaleInPlace(multi*(.22+u*(.58+r*.48)));(mesh.material as ShaderMaterial).setFloat('opacity',opacity);mesh.visibility=opacity;}
  }
  if(ctx.id==='lightning-branch'){
    const travel=smooth(.58,.82,t),flash=smooth(.66,.78,t)*(1-smooth(.98,1.15,t)),residual=smooth(1.0,1.16,t)*(1-smooth(1.72,2.05,t)),flicker=.58+.42*smooth(.45,.78,Math.sin(t*45+k*5.7)*.5+.5);mesh.position.y=-.05;mesh.scaling.scaleInPlace(multi);
    if(role==='bolt-aura')mesh.visibility=life*(flash*.34+residual*.08)*flicker;else if(role==='bolt-core')mesh.visibility=life*(flash+residual*.18)*flicker;else if(role==='bolt-branch')mesh.visibility=life*(flash*.9+residual*.12)*flicker*smooth(.62+k*.035,.86+k*.035,travel);else{const q=k-8,u=(t*.75+hash(seed+e,q))%1;mesh.position.addInPlace(new Vector3(1.55+Math.cos(a)*u*(.15+r*.45),.45+Math.sin(a)*u*(.12+r*.35),Math.sin(a)*u*(.2+r*.35)));mesh.scaling.scaleInPlace(multi*(.45+.65*(1-u)));mesh.visibility=life*(flash+residual*.55)*(1-u)*.86;}
  }
  if(ctx.id==='lightning-cage'){
    const form=smooth(.3,.78,t),flash=smooth(.72,.88,t)*(1-smooth(1.12,1.42,t)),residual=smooth(1.24,1.42,t)*(1-smooth(2.0,2.38,t)),flicker=.56+.44*smooth(.42,.75,Math.sin(t*39+k*4.3)*.5+.5);mesh.scaling.scaleInPlace(multi*form);mesh.rotation.y=(role==='cage-ring'?-.12:.1)*t;
    if(role==='cage-aura')mesh.visibility=life*(flash*.3+residual*.08)*flicker;else if(role==='cage-pillar')mesh.visibility=life*(flash+residual*.2)*flicker;else if(role==='cage-ring')mesh.visibility=life*(flash*.78+residual*.16)*flicker;else{const q=k-16,u=(t*.65+hash(seed+e,q))%1,angle=q*Math.PI*2/8;mesh.position.addInPlace(new Vector3(Math.cos(angle)*1.18,-1.18+u*2.6,Math.sin(angle)*1.18));mesh.scaling.scaleInPlace(.5+.65*(1-u));mesh.visibility=life*form*(flash+residual*.35)*(1-u)*.8;}
  }
  if(ctx.id==='ice-burst'){
    if(role==='ice-crystal'||role==='ice-splinter'){const tier=role==='ice-splinter'?2:k<4?0:1,delay=.18+tier*.09+hash(seed+e*23,k)*.16,grow=smooth(delay,delay+.28+(tier*.07),t),angle=a+(tier===0?.15:tier===1?.48:.92),rad=(tier===0?.2:tier===1?.58:.95)*(.62+r*.62),lean=.16+tier*.16+r*.19,clusterX=tier===0?-.03:tier===1?.3:.17,major=tier===0?1.22:1;mesh.position.addInPlace(new Vector3(clusterX+Math.cos(angle)*rad,-.72-tier*.12,-.66+Math.sin(angle)*rad*.74));mesh.rotation.z=-Math.cos(angle)*lean;mesh.rotation.x=Math.sin(angle)*lean;mesh.rotation.y=angle;mesh.scaling.scaleInPlace(multi*grow*major*(1-.14*smooth(2.55,3,t)));mesh.visibility=life*grow;}
    else if(role==='ice-frost'){const q=k-15,u=smooth(.72+q*.025,2.45,t),angle=a+q*.4;mesh.position.addInPlace(new Vector3(.12+Math.cos(angle)*u*(.65+r*.85),-.55+u*(.35+r*.85),-.64+Math.sin(angle)*u*(.65+r*.85)));mesh.scaling.scaleInPlace(multi*(.45+.55*(1-u)));mesh.visibility=life*smooth(.65,1.05,t)*(1-u*.52)*.7;}
    else {const q=k-27,u=smooth(.5+q*.09,1.32+q*.08,t),angle=a+q*.9,opacity=life*smooth(.42+q*.05,.82+q*.06,t)*(1-smooth(2.2,2.92,t))*(.17+.08*r);mesh.position.addInPlace(new Vector3(.12+Math.cos(angle)*u*(.55+r*.78),-1.365,-.64+Math.sin(angle)*u*(.5+r*.7)));mesh.rotation.x=Math.PI/2;mesh.rotation.z=angle+t*(q%2?-.035:.028);mesh.scaling.scaleInPlace(multi*(.5+u*(1.45+r*.72)));(mesh.material as ShaderMaterial).setFloat('opacity',opacity);mesh.visibility=opacity;}
  }
  if(ctx.id==='ice-shatter'){
    if(role==='shatter-anchor'){const q=k,grow=smooth(.2+q*.055,.62+q*.06,t),hold=1-smooth(1.02+q*.025,1.28+q*.035,t),angle=q*1.37+.25,origin=new Vector3(.5,-.86,-.72);mesh.position.addInPlace(origin).addInPlace(new Vector3(Math.cos(angle)*.25,0,Math.sin(angle)*.19));mesh.rotation.z=-Math.cos(angle)*(.34+q*.04);mesh.rotation.x=Math.sin(angle)*(.3+q*.035);mesh.scaling.scaleInPlace(multi*grow*hold);mesh.visibility=life*grow*hold;}
    else if(role==='shatter-fragment'){const q=k-4,release=.92+q*.008,u=smooth(release,1.48+q*.012,t),coast=1-Math.pow(1-u,2),dir=new Vector3(Math.cos(a)*(.72+r*.78),.74+r*.92,Math.sin(a)*(.68+r*.72)),origin=new Vector3(.5,-.28,-.72),gravity=coast*coast*(1.35+r*.42);mesh.position.addInPlace(origin).addInPlace(dir.scale(coast*1.35)).addInPlace(new Vector3(0,-gravity,0));mesh.rotation.set(a+t*(1.2+r*3.5),t*(2+r*3),a*.4);mesh.scaling.scaleInPlace(multi*smooth(.74,1.02,t)*(1-.3*smooth(2.45,3,t)));mesh.visibility=life*smooth(.78,1.0,t);}
    else {const q=k-22,u=smooth(.86+q*.018,2.5,t);mesh.position.addInPlace(new Vector3(.5+Math.cos(a)*u*(.55+r*1.2),-.1+u*(.4+r*.8),-.72+Math.sin(a)*u*(.55+r*1.2)));mesh.scaling.scaleInPlace(multi);mesh.visibility=life*smooth(.78,1.05,t)*(1-u*.35)*.65;}
  }
  return true;
}
