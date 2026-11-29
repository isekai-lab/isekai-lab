import { Scene } from '@babylonjs/core/scene.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { Material } from '@babylonjs/core/Materials/material.js';
import { Effect } from '@babylonjs/core/Materials/effect.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector.js';
import { FIRE_ORB_IMPACT_TIME, FIRE_ORB_TARGET, FIRE_ORB_TIMES, fireOrbBackwashSample, fireOrbBackwashSpec, fireOrbBeat, fireOrbTrajectory, hash } from './math.js';
import { topLeftFrameBounds } from './sprite-sheet.js';
import { fireFlightShellLayout, fireFlightShellMaterial, fireShellFollowOffset, fireShellLayout, fireShellMaterial, type FireShellLayer } from './fire-shell.js';
import { fireStormMotion } from './fire-storm.js';

export type NaturalId='fire-orb'|'fire-flipbook'|'lightning-branch'|'lightning-cage'|'ice-burst'|'ice-shatter';
export type NaturalPart={mesh:Mesh;base:Vector3;emitter:number;local:number;role:string;homeScale:Vector3};
type BuildContext={
  scene:Scene; id:string; hue:string; base:Vector3; emitter:number; seed:number; fireAsset?:string; fireShellLayers:FireShellLayer; flightLayers:FireShellLayer; fireStorm:boolean; impactBackwash:boolean;
  add:(mesh:Mesh,base:Vector3,emitter:number,local:number,role:string)=>Mesh;
  emissive:(name:string,hex:string,alpha?:number)=>StandardMaterial;
  trackMaterial:(material:Material)=>void; trackTexture:(texture:BaseTexture)=>void;
};
type AnimateContext={id:string;part:NaturalPart;time:number;seed:number;multi:number;life:number;charge:number;impact:number;tail:number;fireStorm:boolean;impactBackwash:boolean};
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
function stormSmokeMaterial(ctx:BuildContext,name:string,variation:number){
  const key='vfxFireStormSmokeVolume';
  if(!Effect.ShadersStore[`${key}VertexShader`]){
    Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;uniform mat4 worldViewProjection;varying vec3 vL;void main(){vL=position;gl_Position=worldViewProjection*vec4(position,1.);}`;
    Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec3 vL;uniform vec3 cameraPosition;uniform vec3 meshPosition;uniform vec3 meshScale;uniform float time;uniform float opacity;uniform float variation;uniform float stormAngle;uniform float stormTwist;uniform float stormDisperse;float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}float densityAt(vec3 p,out vec3 color){float y=p.y+.5;if(y<=0.||y>=1.){color=vec3(0.);return 0.;}float phase=variation*6.3+stormAngle*.82+stormTwist*(y*8.5+y*y*2.4);vec2 center=(.015+.09*y)*vec2(cos(phase),sin(phase));center+=stormDisperse*y*y*vec2(.09+.06*sin(y*13.+variation),.055*sin(y*9.+variation*11.));vec3 q=p;q.xz=(q.xz-center)/(1.+stormDisperse*(.14+.38*y));float az=atan(q.z,q.x);float torso=.16*smoothstep(.03,.56,y),crown=.09*smoothstep(.38,.73,y)*(1.-.68*smoothstep(.82,1.,y));float lobes=1.+.15*sin(az*3.-y*7.+phase)+.06*sin(az*5.+y*11.-phase*.7);float radius=(.045+torso+crown)*lobes;float nc=cos(phase*.72+y*2.4),ns=sin(phase*.72+y*2.4);vec3 curlQ=q;curlQ.xz=mat2(nc,-ns,ns,nc)*curlQ.xz;vec3 adv=curlQ*vec3(5.2,4.4,5.2)+vec3(variation*13.-time*.18,-time*1.18,time*.31);float coarse=n3(adv)*.61+n3(adv*2.03+4.7)*.27+n3(adv*4.07-2.1)*.12;float radial=length(q.xz)/max(.03,radius);float body=1.-smoothstep(.68+coarse*.18,1.08+coarse*.2,radial);float vertical=smoothstep(.005,.09,y)*(1.-smoothstep(.91,1.,y));float helix=.5+.5*sin(az*2.5-y*10.5-phase+coarse*2.2);float pockets=.24+.76*smoothstep(.28,.7,coarse+helix*.16);float streak=.58+.42*smoothstep(.18,.78,coarse*.62+helix*.44);float breakNoise=n3(curlQ*7.7+vec3(time*.23,-time*.74,variation*17.));float breakup=mix(1.,smoothstep(.43,.74,breakNoise+coarse*.2+helix*.12),stormDisperse*smoothstep(.24,.94,y));float density=body*vertical*pockets*streak*breakup*(1.-stormDisperse*(.4+.36*y));float edge=smoothstep(.16,.9,radial),lift=smoothstep(.24,.9,y);vec3 dark=vec3(.085,.055,.043),grey=vec3(.55,.53,.51),warm=vec3(.55,.17,.035);color=mix(dark,grey,clamp(edge*.54+lift*.2+coarse*.31,0.,1.));color=mix(color,warm,(1.-smoothstep(.06,.28,y))*(.28+.22*helix));return max(0.,density);}void main(){vec3 cameraLocal=(cameraPosition-meshPosition)/max(meshScale,vec3(.0001));vec3 rd=normalize(vL-cameraLocal);vec3 boundary=mix(vec3(-.5),vec3(.5),step(vec3(0.),rd));vec3 hit=(boundary-vL)/(rd+sign(rd)*vec3(.00001));float travel=max(0.,min(hit.x,min(hit.y,hit.z)));float stepLength=travel/20.;vec3 p=vL+rd*(stepLength*.35),sumColor=vec3(0.);float sumAlpha=0.;for(int i=0;i<20;i++){vec3 sampleColor;float density=densityAt(p,sampleColor);float a=1.-exp(-density*opacity*4.5*stepLength);sumColor+=(1.-sumAlpha)*a*sampleColor;sumAlpha+=(1.-sumAlpha)*a;p+=rd*stepLength;}if(sumAlpha<.002)discard;vec3 straightColor=sumColor/max(sumAlpha,.0001);gl_FragColor=vec4(straightColor,sumAlpha);}`;
  }
  const m=new ShaderMaterial(name,ctx.scene,{vertex:key,fragment:key},{attributes:['position'],uniforms:['worldViewProjection','cameraPosition','meshPosition','meshScale','time','opacity','variation','stormAngle','stormTwist','stormDisperse'],needAlphaBlending:true});
  m.setFloat('variation',variation);m.setFloat('opacity',0);m.setFloat('stormAngle',0);m.setFloat('stormTwist',0);m.setFloat('stormDisperse',0);m.backFaceCulling=true;m.alphaMode=Constants.ALPHA_COMBINE;m.disableDepthWrite=true;ctx.trackMaterial(m);return m;
}
function smokeBillboardMaterial(ctx:BuildContext,name:string,variation:number,shade:number){
  const key='vfxNaturalSmokeBillboard';
  if(!Effect.ShadersStore[`${key}VertexShader`]){
    Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec2 uv;uniform mat4 worldViewProjection;varying vec2 vUV;void main(){vUV=uv;gl_Position=worldViewProjection*vec4(position,1.);}`;
    Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec2 vUV;uniform float time;uniform float opacity;uniform float variation;uniform float shade;float hash21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);}void main(){vec2 p=(vUV-.5)*2.;float n=noise2(p*2.25+vec2(variation*8.7,-time*.18))*.62+noise2(p*5.3+vec2(time*.11,variation*13.1))*.28+noise2(p*10.4-time*.09)*.1;p.x+=(n-.5)*.32;p.y+=(noise2(p*3.1+variation*5.7)-.5)*.2;float d=length(p*vec2(.88,1.08));float edge=1.-smoothstep(.48+.13*n,.91+.06*n,d);float center=1.-smoothstep(.08,.72,d);float wisps=smoothstep(.2,.64,n+center*.34);float alpha=edge*(.52+.48*wisps)*opacity;vec3 dark=vec3(.105,.09,.085),grey=vec3(.43,.41,.4);vec3 color=mix(dark,grey,clamp(shade*.5+n*.38+(1.-center)*.22,0.,1.));gl_FragColor=vec4(color,alpha);}`;
  }
  const m=new ShaderMaterial(name,ctx.scene,{vertex:key,fragment:key},{attributes:['position','uv'],uniforms:['worldViewProjection','time','opacity','variation','shade'],needAlphaBlending:true});
  m.setFloat('variation',variation);m.setFloat('shade',shade);m.setFloat('opacity',0);m.backFaceCulling=false;ctx.trackMaterial(m);return m;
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
    Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec2 vUV;uniform float time;uniform float opacity;float hash21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);}float fbm(vec2 p){float v=0.,a=.52;for(int i=0;i<4;i++){v+=a*noise2(p);p=p*2.03+vec2(7.1,3.7);a*=.5;}return v;}void main(){vec2 p=vUV;float adv=time*1.8;float large=fbm(vec2(p.x*4.2-adv,p.y*3.1+adv*.18));float fine=fbm(vec2(p.x*11.-adv*2.4,p.y*8.+adv*.32));float warp=(large-.5)*.14+(fine-.5)*.055;float headDist=length((p-vec2(.765,.5+warp*.28))*vec2(1.82,1.04));float headEdge=.255+warp*.25;float head=1.-smoothstep(headEdge,headEdge+.052,headDist);float headOuter=1.-smoothstep(headEdge+.025,headEdge+.105,headDist);float x=clamp(p.x/.77,0.,1.);float center=.5+(large-.5)*.16+.038*sin(p.x*19.-adv*2.2);float thick=(.016+.185*pow(x,1.5))*(.58+.65*large);float d=abs(p.y-center);float tail=(1.-smoothstep(thick,thick+.036,d))*smoothstep(.025,.14,p.x)*(1.-smoothstep(.69,.785,p.x));tail*=smoothstep(.35,.63,large+fine*.3+x*.12);float tongueA=(1.-smoothstep(.015+.052*x,.04+.064*x,abs(p.y-(center+.14+.09*(large-.5)))))*smoothstep(.13,.4,p.x)*(1.-smoothstep(.57,.72,p.x));float tongueB=(1.-smoothstep(.012+.04*x,.036+.055*x,abs(p.y-(center-.145-.075*(fine-.5)))))*smoothstep(.22,.45,p.x)*(1.-smoothstep(.6,.74,p.x));tongueA*=smoothstep(.34,.58,fine+large*.18);tongueB*=smoothstep(.3,.56,large+fine*.16);float body=max(head,max(tail,max(tongueA,tongueB)));float outer=max(headOuter,(1.-smoothstep(thick+.02,thick+.09,d))*smoothstep(.015,.11,p.x)*(1.-smoothstep(.68,.8,p.x)));float hotHead=1.-smoothstep(.035,.16,headDist);float heatField=clamp(large*.72+fine*.52-.18+d/max(thick,.025)*-.12,0.,1.);float headPockets=clamp(hotHead*.62+heatField*.74,0.,1.);float tailCore=(1.-smoothstep(thick*.08,thick*.72,d))*smoothstep(.16,.64,p.x)*(1.-smoothstep(.65,.74,p.x));float heat=clamp(max(headPockets,tailCore*(.25+heatField*.92)),0.,1.);vec3 ember=vec3(.22,.008,.002),orange=vec3(1.,.11,.006),yellow=vec3(1.,.58,.045),whiteHot=vec3(1.,.96,.56);vec3 color=mix(ember,orange,smoothstep(.12,.46,heat));color=mix(color,yellow,smoothstep(.42,.72,heat));color=mix(color,whiteHot,smoothstep(.72,.94,heat));float bounds=smoothstep(.015,.09,p.x)*(1.-smoothstep(.91,.985,p.x))*smoothstep(.012,.065,p.y)*(1.-smoothstep(.935,.99,p.y));float porous=mix(.46,1.,smoothstep(.28,.66,large+fine*.28));float coverage=max(body,outer*.18)*bounds;float alpha=max(body*(.65+.35*heat)*porous,outer*.15)*bounds*opacity;if(coverage<.004||alpha<.002)discard;gl_FragColor=vec4(color*coverage,alpha);}`;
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
function fireRibbonMaterial(ctx:BuildContext,name:string,variation:number){
  const key='vfxNaturalFireRibbon';
  if(!Effect.ShadersStore[`${key}VertexShader`]){
    Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec2 uv;uniform mat4 worldViewProjection;varying vec2 vUV;void main(){vUV=uv;gl_Position=worldViewProjection*vec4(position,1.);}`;
    Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec2 vUV;uniform float time;uniform float opacity;uniform float variation;float h(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}void main(){vec2 p=vUV;float flow=n(vec2(p.x*5.7-time*4.3+variation*9.1,p.y*3.2+variation))* .7+n(vec2(p.x*13.1-time*7.2,p.y*8.4+variation*5.3))*.3;float across=abs(p.y-.5+(flow-.5)*.24);float taper=.5*(1.-pow(abs(p.x*2.-1.),3.));float edge=1.-smoothstep(.18+taper*.28,.28+taper*.34,across);float end=smoothstep(.015,.09,p.x)*(1.-smoothstep(.86,.995,p.x));float pocket=smoothstep(.31,.55,flow+sin(p.x*21.+variation*8.)*.1);float coverage=edge*end;float alpha=coverage*(.34+.66*pocket)*opacity;float heat=clamp((.5-across)*1.85+flow*.48-p.x*.2,0.,1.);vec3 dark=vec3(.18,.006,.001),orange=vec3(.98,.105,.004),mid=vec3(1.,.42,.025),hot=vec3(1.,.88,.38);vec3 color=mix(dark,orange,smoothstep(.08,.35,heat));color=mix(color,mid,smoothstep(.34,.68,heat));color=mix(color,hot,smoothstep(.72,.96,heat));if(coverage<.004||alpha<.002)discard;gl_FragColor=vec4(color*coverage,alpha);}`;
  }
  const m=new ShaderMaterial(name,ctx.scene,{vertex:key,fragment:key},{attributes:['position','uv'],uniforms:['worldViewProjection','time','opacity','variation'],needAlphaBlending:true});m.setFloat('variation',variation);m.setFloat('opacity',0);m.backFaceCulling=false;ctx.trackMaterial(m);return m;
}

function backwashBatchMaterial(ctx:BuildContext){
  const key='vfxFireOrbBackwashBatch';
  if(!Effect.ShadersStore[`${key}VertexShader`]){
    Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec2 uv;attribute vec4 particleData;attribute vec2 particleDrift;uniform mat4 worldViewProjection;uniform float time;uniform float opacity;varying vec2 vUV;varying float vLife;varying float vVariation;void main(){float start=particleData.x,duration=particleData.y,speed=particleData.z,angle=particleData.w,fan=particleDrift.x;float age=time-start,u=clamp(age/duration,0.,1.);float wispActive=step(0.,age)*step(age,duration);float drag=exp(-15.*max(0.,age));float travel=(1.-drag)/15.;vec3 center=vec3(-.35-speed*travel,.2+cos(angle)*fan*travel,-.2+sin(angle)*fan*travel);vec3 dir=normalize(vec3(-speed,cos(angle)*fan,sin(angle)*fan));vec3 sideA=normalize(cross(dir,vec3(0.,0.,1.)));vec3 sideB=normalize(cross(dir,sideA));float variation=particleDrift.y,width=.018+.028*variation,length=.065+drag*(.1+.07*variation);vec3 offset=dir*((position.x-.5)*length)+sideA*position.y*width+sideB*position.z*width;vUV=uv;vLife=wispActive*(1.-u)*(1.-u*.28)*opacity;vVariation=variation;gl_Position=worldViewProjection*vec4(center+offset,1.);}`;
    Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec2 vUV;varying float vLife;varying float vVariation;uniform float time;void main(){float edge=sin(vUV.x*3.14159265)*sin(vUV.y*3.14159265);float torn=.68+.32*sin(vUV.x*23.+vUV.y*11.+vVariation*31.+time*7.);float alpha=edge*max(.28,torn)*vLife;if(alpha<.003)discard;vec3 orange=vec3(1.,.14,.008),hot=vec3(1.,.84,.27);vec3 color=mix(orange,hot,edge*(.45+.4*vVariation));gl_FragColor=vec4(color,alpha);}`;
  }
  const material=new ShaderMaterial('batched tiny backward flame wisps',ctx.scene,{vertex:key,fragment:key},{attributes:['position','uv','particleData','particleDrift'],uniforms:['worldViewProjection','time','opacity'],needAlphaBlending:true});
  material.backFaceCulling=false;material.setFloat('time',0);material.setFloat('opacity',0);ctx.trackMaterial(material);return material;
}

function createBackwashBatch(ctx:BuildContext){
  const positions:number[]=[],uvs:number[]=[],indices:number[]=[],particleData:number[]=[],particleDrift:number[]=[];
  const corners=[
    [0,-1,0,0,0],[1,-1,0,1,0],[1,1,0,1,1],[0,1,0,0,1],
    [0,0,-1,0,0],[1,0,-1,1,0],[1,0,1,1,1],[0,0,1,0,1],
  ];
  for(let k=0;k<40;k++){
    const spec=fireOrbBackwashSpec(ctx.seed+ctx.emitter*101,k),base=positions.length/3;
    for(const [x,y,z,u,v] of corners){positions.push(x!,y!,z!);uvs.push(u!,v!);particleData.push(spec.start,spec.duration,spec.speed,spec.angle);particleDrift.push(spec.fan,spec.variation);}
    indices.push(base,base+1,base+2,base,base+2,base+3,base+4,base+5,base+6,base+4,base+6,base+7);
  }
  const mesh=new Mesh('single batched backward contact flame fan',ctx.scene),data=new VertexData();data.positions=positions;data.uvs=uvs;data.indices=indices;data.applyToMesh(mesh);mesh.setVerticesData('particleData',particleData,false,4);mesh.setVerticesData('particleDrift',particleDrift,false,2);mesh.material=backwashBatchMaterial(ctx);mesh.alwaysSelectAsActiveMesh=true;return mesh;
}
function updateBackwashBounds(mesh:Mesh,time:number,seed:number){
  const min=new Vector3(FIRE_ORB_TARGET.x-.3,FIRE_ORB_TARGET.y-.3,FIRE_ORB_TARGET.z-.3),max=new Vector3(FIRE_ORB_TARGET.x+.3,FIRE_ORB_TARGET.y+.3,FIRE_ORB_TARGET.z+.3);
  for(let k=0;k<40;k++){
    const sample=fireOrbBackwashSample(time,seed,k);
    if(!sample.active)continue;
    min.x=Math.min(min.x,sample.position.x-.26);min.y=Math.min(min.y,sample.position.y-.12);min.z=Math.min(min.z,sample.position.z-.12);
    max.x=Math.max(max.x,sample.position.x+.08);max.y=Math.max(max.y,sample.position.y+.12);max.z=Math.max(max.z,sample.position.z+.12);
  }
  mesh.getBoundingInfo().reConstruct(min,max,mesh.computeWorldMatrix(true));
}
function fireFieldMaterial(ctx:BuildContext,name:string,variation:number,mode:'impact'|'burn'){
  const key='vfxNaturalFireField';
  if(!Effect.ShadersStore[`${key}VertexShader`]){
    Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec2 uv;uniform mat4 worldViewProjection;varying vec2 vUV;void main(){vUV=uv;gl_Position=worldViewProjection*vec4(position,1.);}`;
    Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec2 vUV;uniform float time;uniform float opacity;uniform float variation;uniform float mode;float h(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}float fbm(vec2 p){float v=0.,a=.55;for(int i=0;i<4;i++){v+=a*n(p);p=p*2.04+vec2(7.3,3.1);a*=.48;}return v;}void main(){vec2 p=(vUV-.5)*2.;float adv=time*(mode<.5?5.8:2.7);float large=fbm(vec2(p.x*1.75-adv,p.y*1.48+adv*.2)+variation*6.3),fine=fbm(vec2(p.x*4.8-adv*1.7,p.y*4.2+adv*.38)+variation*11.);float warp=(large-.5)*.34+(fine-.5)*.13;float impactCore=1.-smoothstep(.28+.1*large,.86+.16*large,length(vec2((p.x-.05)*.8,(p.y+warp*.28)*1.08)));float impactJet=(1.-smoothstep(.16,.42,abs(p.y*.78-.18*sin((p.x+.75)*3.1+variation*4.)-warp*.48)))*smoothstep(-.88,-.3,p.x)*(1.-smoothstep(.45,.86,p.x));float root=1.-smoothstep(.22,.62,length(vec2((p.x+warp*.16)*.82,(p.y+.58)*1.34)));float rise=smoothstep(-.82,-.48,p.y)*(1.-smoothstep(.58,.88,p.y));float taper=clamp(.45-p.y*.2,.16,.52);float trunk=(1.-smoothstep(taper*.5,taper,abs(p.x+warp*.36)))*rise;float left=(1.-smoothstep(.13,.34,abs(p.x+.43+.16*p.y+warp*.26)))*smoothstep(-.7,-.4,p.y)*(1.-smoothstep(.24,.62,p.y));float right=(1.-smoothstep(.12,.31,abs(p.x-.38-.12*p.y+warp*.22)))*smoothstep(-.62,-.32,p.y)*(1.-smoothstep(.12,.5,p.y));float crown=(1.-smoothstep(.11,.3,abs(p.x+.07+warp*.22)))*smoothstep(.18,.42,p.y)*(1.-smoothstep(.68,.91,p.y));float burnShape=max(root,max(trunk,max(left*.84,max(right*.72,crown*.78))));float shape=mix(max(impactCore,impactJet*.76),burnShape,step(.5,mode));float holes=smoothstep(.55,.79,fine-large*.17+shape*.12);float localEnvelope=mode<.5?1.-smoothstep(.6,1.16,length(p)):smoothstep(-.92,-.68,p.y)*(1.-smoothstep(.72,.96,p.y))*(1.-smoothstep(.72,1.02,abs(p.x)));float filaments=smoothstep(.76,.92,large+fine*.22)*localEnvelope*.16;float coverage=max(shape*(.34+.66*holes),filaments);float bounds=smoothstep(.04,.22,vUV.x)*(1.-smoothstep(.78,.96,vUV.x))*smoothstep(.04,.22,vUV.y)*(1.-smoothstep(.78,.96,vUV.y));coverage*=bounds;float alpha=coverage*opacity;float heat=clamp(shape*.36+large*.4+fine*.25-length(p)*.1,0.,1.);vec3 dark=vec3(.16,.005,.001),red=vec3(.55,.025,.002),orange=vec3(1.,.13,.006),gold=vec3(1.,.49,.035),hot=vec3(1.,.88,.34);vec3 color=mix(dark,red,smoothstep(.08,.27,heat));color=mix(color,orange,smoothstep(.25,.5,heat));color=mix(color,gold,smoothstep(.52,.78,heat));color=mix(color,hot,smoothstep(.84,.98,heat)*.45);if(coverage<.006||alpha<.002)discard;gl_FragColor=vec4(color*smoothstep(.006,.42,coverage),alpha);}`;
  }
  const m=new ShaderMaterial(name,ctx.scene,{vertex:key,fragment:key},{attributes:['position','uv'],uniforms:['worldViewProjection','time','opacity','variation','mode'],needAlphaBlending:true});m.setFloat('variation',variation);m.setFloat('mode',mode==='impact'?0:1);m.setFloat('opacity',0);m.backFaceCulling=false;ctx.trackMaterial(m);return m;
}
function curvedFireRibbon(scene:Scene,name:string,points:Vector3[],widths:number[]){
  const a=points.map((p,i)=>p.add(new Vector3(0,0,-widths[i]))),b=points.map((p,i)=>p.add(new Vector3(0,0,widths[i])));
  return MeshBuilder.CreateRibbon(name,{pathArray:[a,b],sideOrientation:Mesh.DOUBLESIDE,closeArray:false,closePath:false},scene);
}
function flipbookMaterial(ctx:BuildContext,texture:Texture){
  const key='vfxNaturalFlipbook';
  if(!Effect.ShadersStore[`${key}VertexShader`]){
    Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec2 uv;uniform mat4 worldViewProjection;varying vec2 vUV;void main(){vUV=uv;gl_Position=worldViewProjection*vec4(position,1.);}`;
    Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec2 vUV;uniform sampler2D sheet;uniform vec4 frameRect;uniform float time;uniform float opacity;void main(){vec2 uv=mix(frameRect.xy,frameRect.zw,vUV);vec4 tex=texture2D(sheet,uv);float x=abs(vUV.x-.5)*2.;float roundedBottom=.075+.16*x*x+.025*sin(vUV.x*19.+time*3.);float bottom=smoothstep(roundedBottom,roundedBottom+.105,vUV.y);float width=max(.18,.98-vUV.y*.5);float sides=1.-smoothstep(width-.13,width,x);float crown=1.-smoothstep(.91,1.,vUV.y);float torn=.88+.12*sin(vUV.x*43.+sin(vUV.y*31.+time*7.));float shape=bottom*sides*crown*torn;float alpha=smoothstep(.05,.42,tex.a)*shape*opacity;vec3 painted=mix(tex.rgb,vec3(1.,.24,.018),.28);float flow=.5+.25*sin(vUV.x*29.-vUV.y*17.+time*5.3)+.16*sin(vUV.x*67.+vUV.y*43.-time*8.1)+.09*sin(vUV.x*113.-vUV.y*71.+time*11.7);float cavity=smoothstep(.57,.82,flow)*(1.-smoothstep(.12,.86,vUV.y));painted=mix(painted,vec3(.24,.012,.002),cavity*.62);painted+=vec3(1.,.3,.018)*smoothstep(.72,.98,tex.r+tex.g*.3)*.08;float root=(1.-smoothstep(.13,.29,vUV.y))*smoothstep(.12,.62,tex.a);float slit=smoothstep(.9,.985,.5+.5*sin(vUV.x*91.-vUV.y*38.+time*9.))*smoothstep(.12,.48,tex.a)*(1.-smoothstep(.18,.58,vUV.y));painted=mix(painted,vec3(1.,.9,.46),root*.38+slit*.48);gl_FragColor=vec4(painted,alpha*.96);}`;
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
    fireFlightShellLayout(ctx.flightLayers).forEach((shell,k)=>{const mesh=MeshBuilder.CreateSphere(shell.role,{diameter:1,segments:36},scene);mesh.scaling.set(...shell.diameters);mesh.material=fireFlightShellMaterial(scene,shell.role,shell.variation,shell.spin,ctx.trackMaterial);ctx.add(mesh,base,e,2+k,shell.role);});
    for(let k=0;k<7;k++){const ember=MeshBuilder.CreateBox('directional torn impact spark',{width:.075+k*.012,height:.018+(k%2)*.008,depth:.018},scene);ember.material=ctx.emissive('hot impact spark',k===0?'#fff0b0':k<4?'#ff8a24':'#d93608',k===0?.72:.58);ctx.add(ember,base,e,3+k,'orb-ember');}
    const impactField=MeshBuilder.CreatePlane('broad perforated contact flame field',{width:2.2,height:1.8,sideOrientation:Mesh.DOUBLESIDE},scene);impactField.billboardMode=Mesh.BILLBOARDMODE_ALL;impactField.material=fireFieldMaterial(ctx,'torso width impact flame mass',.23,'impact');ctx.add(impactField,base,e,10,'orb-impact-flame');
    const impactPaths=[
      [new Vector3(-.35,.2,-.34),new Vector3(.05,.36,-.37),new Vector3(.72,.9,-.3)],
      [new Vector3(-.35,.2,-.33),new Vector3(.06,.06,-.29),new Vector3(.92,-.34,-.22)],
      [new Vector3(-.35,.2,-.35),new Vector3(-.18,.55,-.38),new Vector3(.08,1.27,-.26)],
    ];
    impactPaths.forEach((path,k)=>{const ribbon=curvedFireRibbon(scene,'secondary asymmetric contact filament',path,[.025,.08+k*.018,.018]);ribbon.material=fireRibbonMaterial(ctx,`contact filament ${k}`,.17+k*.31);ctx.add(ribbon,base,e,11+k,'orb-impact-flame');});
    const backwash=createBackwashBatch(ctx);ctx.add(backwash,base,e,17,'orb-impact-backwash');
    fireShellLayout(ctx.fireShellLayers).forEach((shell,k)=>{const mesh=MeshBuilder.CreateSphere(shell.role,{diameter:1,segments:48},scene);mesh.scaling.set(...shell.diameters);mesh.material=fireShellMaterial(scene,shell.role,shell.variation,shell.flow,ctx.trackMaterial);ctx.add(mesh,base,e,14+k,shell.role);});
    const smoke=MeshBuilder.CreateBox('bounded fire storm density volume',{size:1},scene);smoke.scaling.set(3.2,2.35,2.7);smoke.material=stormSmokeMaterial(ctx,'ray marched tornado smoke',.41);ctx.add(smoke,base,e,16,'orb-storm-smoke-volume');
  }
  if(id==='fire-flipbook'){
    if(ctx.fireAsset){const texture=new Texture(ctx.fireAsset,ctx.scene,false,true,Texture.BILINEAR_SAMPLINGMODE);texture.hasAlpha=true;texture.wrapU=Texture.CLAMP_ADDRESSMODE;texture.wrapV=Texture.CLAMP_ADDRESSMODE;ctx.trackTexture(texture);for(let k=0;k<9;k++){const flame=MeshBuilder.CreatePlane('staggered flame wall column',{width:1.05+(k%3)*.26,height:4.65+(k%4)*.38,sideOrientation:Mesh.DOUBLESIDE},scene);flame.billboardMode=Mesh.BILLBOARDMODE_Y;flame.material=flipbookMaterial(ctx,texture);ctx.add(flame,base,e,k,'wall-column');}for(let k=0;k<6;k++){const baseFlame=MeshBuilder.CreatePlane('dense white hot flame wall base',{width:1.5+(k%2)*.25,height:1.55+(k%3)*.2,sideOrientation:Mesh.DOUBLESIDE},scene);baseFlame.billboardMode=Mesh.BILLBOARDMODE_ALL;baseFlame.material=flipbookMaterial(ctx,texture);ctx.add(baseFlame,base,e,42+k,'wall-base');}}
    for(let k=0;k<7;k++){const fissure=MeshBuilder.CreateBox('white hot ground fissure',{width:.42+(k%3)*.2,height:.025,depth:.045+(k%2)*.025},scene);fissure.material=ctx.emissive('fissure heat',k%2?'#ff6c22':'#fff0a0',.86);ctx.add(fissure,base,e,k+9,'wall-fissure');}
    for(let k=0;k<14;k++){const ember=MeshBuilder.CreateBox('rising wall cinder',{width:.045+(k%4)*.022,height:.075+(k%3)*.04,depth:.035},scene);ember.material=ctx.emissive('wall cinder',k%3?'#ff7130':'#ffe6aa',.78);ctx.add(ember,base,e,k+16,'flip-ember');}
    for(let k=0;k<12;k++){const smoke=MeshBuilder.CreatePlane('soft drifting wall smoke lobe',{width:1.35+(k%4)*.25,height:1.05+(k%3)*.22,sideOrientation:Mesh.DOUBLESIDE},scene);smoke.billboardMode=Mesh.BILLBOARDMODE_ALL;smoke.material=smokeBillboardMaterial(ctx,`wall smoke billboard ${k}`,hash(seed+e*79,k),k%3===0?.22:.58);ctx.add(smoke,base,e,30+k,'flip-smoke');}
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
    const beat=fireOrbBeat(t),trajectory=fireOrbTrajectory(t),pos=new Vector3(trajectory.x,trajectory.y,trajectory.z),unstable=.86+.14*Math.sin(t*47+k*2.7),strength=Math.max(beat.compression*unstable,trajectory.inFlight?1:0);
    if(role==='orb-flow'||role==='orb-flow-cross'){mesh.position.addInPlace(pos).addInPlace(new Vector3(-.715,0,role==='orb-flow-cross'?-.03:0));if(role==='orb-flow-cross')mesh.rotation.x=Math.PI/2;mesh.scaling.scaleInPlace(multi*(beat.compression>0?.24+.1*unstable:1));const opacity=life*strength*(role==='orb-flow-cross'?.25:.56);(mesh.material as ShaderMaterial).setFloat('opacity',opacity);mesh.visibility=opacity;}
    else if(role==='orb-flight-shell-inner'||role==='orb-flight-shell-outer'){const outer=role==='orb-flight-shell-outer',opacity=life*(trajectory.inFlight?outer?.34:.62:outer?.48:.82),material=mesh.material as ShaderMaterial;mesh.position.addInPlace(pos).addInPlace(new Vector3(.08,0,0));mesh.rotation.x=t*(outer?-10.5:15);mesh.scaling.scaleInPlace(multi*(trajectory.inFlight?1:0));material.setFloat('time',t);material.setFloat('opacity',opacity);mesh.visibility=opacity;}
    else if(role==='orb-ember'){const q=k-3,age=Math.max(0,t-FIRE_ORB_IMPACT_TIME),forward=.85+r*1.8,side=(hash(seed+q*13,e)-.5)*1.35,up=(hash(seed+q*29,e)*1.75-.2);mesh.position.addInPlace(new Vector3(FIRE_ORB_TARGET.x+forward*age,FIRE_ORB_TARGET.y+up*age-2.6*age*age,FIRE_ORB_TARGET.z+side*age));mesh.rotation.z=a;mesh.scaling.x*=multi*(.7+r*1.5);mesh.scaling.y*=multi;mesh.scaling.z*=multi;mesh.visibility=life*beat.eruption*(.34+.42*r);}
    else if(role==='orb-impact-flame'){const q=k-10,isField=q===0,opacity=life*beat.eruption*(isField?.82:.15);if(isField)mesh.position.addInPlace(new Vector3(-.02,.25,-.42));mesh.scaling.scaleInPlace(multi*(.22+.78*smooth(FIRE_ORB_IMPACT_TIME,FIRE_ORB_TIMES.flashPeak,t)));(mesh.material as ShaderMaterial).setFloat('opacity',opacity);mesh.visibility=opacity;}
    else if(role==='orb-impact-backwash'){const opacity=ctx.impactBackwash?life*.86:0,material=mesh.material as ShaderMaterial;material.setFloat('time',t);material.setFloat('opacity',opacity);mesh.scaling.scaleInPlace(multi);updateBackwashBounds(mesh,t,seed+e*101);mesh.visibility=opacity>0&&t>=FIRE_ORB_IMPACT_TIME&&t<=.7?1:0;}
    else if(role==='orb-fire-shell-inner'||role==='orb-fire-shell-outer'){const outer=role==='orb-fire-shell-outer',spread=smooth(FIRE_ORB_IMPACT_TIME+.035,outer?.77:.71,t),follow=fireShellFollowOffset(beat.recoil,beat.burn*.34+beat.smoke*.15),opacity=life*beat.burn*(outer?.38:.58),storm=fireStormMotion(t,ctx.fireStorm),material=mesh.material as ShaderMaterial;mesh.position.addInPlace(new Vector3(-.35,.25,0)).addInPlace(follow);mesh.rotation.y=storm.angle*(outer?.64:1);mesh.rotation.z=Math.sin(storm.angle*(outer?.91:.73))*storm.twist*(outer?.08:.12);mesh.scaling.scaleInPlace(multi*(.14+.86*spread));material.setFloat('opacity',opacity);material.setFloat('stormAngle',storm.angle*(outer?.64:1));material.setFloat('stormTwist',storm.twist*(outer?.72:1));material.setFloat('stormSpread',storm.spread*(outer?.82:1));mesh.visibility=opacity;}
    else if(role==='orb-storm-smoke-volume'){const storm=fireStormMotion(t,ctx.fireStorm),opacity=life*beat.smoke*.68,material=mesh.material as ShaderMaterial;mesh.position.addInPlace(new Vector3(FIRE_ORB_TARGET.x,1.315+storm.rise*.12,FIRE_ORB_TARGET.z-.02)).addInPlace(fireShellFollowOffset(beat.recoil,beat.burn*.34+beat.smoke*.15));mesh.scaling.scaleInPlace(multi);mesh.scaling.x*=.88+storm.spread*.18;mesh.scaling.z*=.88+storm.spread*.18;material.setFloat('opacity',opacity);material.setFloat('stormAngle',storm.angle*.86);material.setFloat('stormTwist',storm.twist);material.setFloat('stormDisperse',storm.dispersal);material.setVector3('meshPosition',mesh.position);material.setVector3('meshScale',mesh.scaling);mesh.visibility=opacity>0?1:0;}
  }
  if(ctx.id==='fire-flipbook'){
    const sustain=1-smooth(2.22,2.72,t);
    if(role==='wall-column'){const delay=.43+(k%3)*.055+Math.floor(k/3)*.025,rise=smooth(delay,delay+.14,t),offsetX=(k-4)*.54+(r-.5)*.18,depth=((k%3)-1)*.34,frame=(Math.floor(t*39)+k*9)%64,b=topLeftFrameBounds(frame,8,8,512,512,.8),material=mesh.material as ShaderMaterial,lick=.93+.13*Math.sin(t*10.5+k*2.3),opacity=life*rise*sustain*(.76+.22*r);material.setVector4('frameRect',new Vector4(b.u0,b.v0,b.u1,b.v1));material.setFloat('time',t+k*.21);material.setFloat('opacity',opacity);mesh.position.addInPlace(new Vector3(offsetX,.52+(r-.5)*.2,depth-.24));mesh.rotation.z=(r-.5)*.16;mesh.scaling.scaleInPlace(multi*(.12+.88*rise)*lick);mesh.visibility=opacity;}
    else if(role==='wall-fissure'){const q=k-9,draw=smooth(.16+q*.018,.34+q*.025,t)*(1-smooth(1.72,2.18,t)),x=(q-3)*.5;mesh.position.addInPlace(new Vector3(x,-1.405,-.18+((q%3)-1)*.15));mesh.rotation.y=(hash(seed+e,q)-.5)*.5;mesh.scaling.x*=multi*(.18+.82*draw);mesh.scaling.y*=multi;mesh.scaling.z*=multi;mesh.visibility=life*draw*(.62+.34*r);}
    else if(role==='flip-ember'){const q=k-16,start=.58+(q%5)*.055,u=clamp01((t-start)/1.75),drift=Math.sin(t*3.7+q)*(.14+.24*r);mesh.position.addInPlace(new Vector3((q%7-3)*.58+drift,-.82+u*(3.2+r*1.2),-.2+Math.sin(a)*.45));mesh.rotation.z=a+t*(1+r*2);mesh.scaling.scaleInPlace(multi*(.45+.7*(1-u)));mesh.visibility=life*smooth(start,start+.15,t)*sustain*(.3+.58*(1-u));}
    else if(role==='flip-smoke'){const q=k-30,start=1.45+(q%4)*.075,u=clamp01((t-start)/(2.78-start)),drift=Math.sin(q*2.1+t*.75)*(.18+.24*r),opacity=life*smooth(start,start+.3,t)*(1-smooth(2.58,3,t))*(.38+.16*r);mesh.position.addInPlace(new Vector3((q-5.5)*.38+drift,1.25+(q%3)*.22+u*(.72+r*.7),-.2+(q%4)*.06));mesh.scaling.scaleInPlace(multi*(.42+u*(.4+r*.38)));(mesh.material as ShaderMaterial).setFloat('opacity',opacity);mesh.visibility=opacity>0?1:0;}
    else if(role==='wall-base'){const q=k-42,rise=smooth(.5+q*.025,.64+q*.025,t),frame=(Math.floor(t*41)+q*13)%64,b=topLeftFrameBounds(frame,8,8,512,512,.8),material=mesh.material as ShaderMaterial,opacity=life*rise*sustain*(.8+.17*r);material.setVector4('frameRect',new Vector4(b.u0,b.v0,b.u1,b.v1));material.setFloat('time',t+q*.19);material.setFloat('opacity',opacity);mesh.position.addInPlace(new Vector3((q-2.5)*.78,-.75,-.38+(q%2)*.18));mesh.scaling.scaleInPlace(multi*(.25+.75*rise));mesh.visibility=opacity;}
  }
  if(ctx.id==='lightning-branch'){
    const travel=smooth(.72,.91,t),flash=smooth(.885,.912,t)*(1-smooth(.955,1.0,t)),residual=smooth(1.0,1.035,t)*(1-smooth(1.55,1.82,t)),flicker=.58+.42*smooth(.45,.78,Math.sin(t*55+k*5.7)*.5+.5);mesh.position.y=-.05;mesh.scaling.scaleInPlace(multi);
    if(role==='bolt-aura')mesh.visibility=life*(flash*.34+residual*.08)*flicker;else if(role==='bolt-core')mesh.visibility=life*(flash+residual*.18)*flicker;else if(role==='bolt-branch')mesh.visibility=life*(flash*.9+residual*.12)*flicker*smooth(.62+k*.035,.86+k*.035,travel);else{const q=k-8,u=(t*.75+hash(seed+e,q))%1;mesh.position.addInPlace(new Vector3(1.55+Math.cos(a)*u*(.15+r*.45),.45+Math.sin(a)*u*(.12+r*.35),Math.sin(a)*u*(.2+r*.35)));mesh.scaling.scaleInPlace(multi*(.45+.65*(1-u)));mesh.visibility=life*(flash+residual*.55)*(1-u)*.86;}
  }
  if(ctx.id==='lightning-cage'){
    const form=smooth(.3,.72,t),flash=smooth(1.025,1.065,t)*(1-smooth(1.13,1.22,t)),residual=smooth(1.24,1.32,t)*(1-smooth(2.0,2.38,t)),flicker=.56+.44*smooth(.42,.75,Math.sin(t*47+k*4.3)*.5+.5);mesh.scaling.scaleInPlace(multi*form);mesh.rotation.y=(role==='cage-ring'?-.12:.1)*t;
    if(role==='cage-aura')mesh.visibility=life*(flash*.3+residual*.08)*flicker;else if(role==='cage-pillar')mesh.visibility=life*(flash+residual*.2)*flicker;else if(role==='cage-ring')mesh.visibility=life*(flash*.78+residual*.16)*flicker;else{const q=k-16,u=(t*.65+hash(seed+e,q))%1,angle=q*Math.PI*2/8;mesh.position.addInPlace(new Vector3(Math.cos(angle)*1.18,-1.18+u*2.6,Math.sin(angle)*1.18));mesh.scaling.scaleInPlace(.5+.65*(1-u));mesh.visibility=life*form*(flash+residual*.35)*(1-u)*.8;}
  }
  if(ctx.id==='ice-burst'){
    if(role==='ice-crystal'||role==='ice-splinter'){const tier=role==='ice-splinter'?2:k<4?0:1,delay=(tier===2?.12:tier===0?.48:.54)+hash(seed+e*23,k)*(tier===2?.12:.09),duration=tier===2?.2:.105,grow=smooth(delay,delay+duration,t),angle=a+(tier===0?.15:tier===1?.48:.92),rad=(tier===0?.2:tier===1?.58:.95)*(.62+r*.62),lean=.16+tier*.16+r*.19,clusterX=tier===0?-.35:tier===1?-.12:-.28,major=tier===0?1.28:1;mesh.position.addInPlace(new Vector3(clusterX+Math.cos(angle)*rad,-.72-tier*.12,-.25+Math.sin(angle)*rad*.74));mesh.rotation.z=-Math.cos(angle)*lean;mesh.rotation.x=Math.sin(angle)*lean;mesh.rotation.y=angle;mesh.scaling.scaleInPlace(multi*grow*major*(1-.14*smooth(2.55,3,t)));mesh.visibility=life*grow;}
    else if(role==='ice-frost'){const q=k-15,u=smooth(.72+q*.025,2.45,t),angle=a+q*.4;mesh.position.addInPlace(new Vector3(.12+Math.cos(angle)*u*(.65+r*.85),-.55+u*(.35+r*.85),-.64+Math.sin(angle)*u*(.65+r*.85)));mesh.scaling.scaleInPlace(multi*(.45+.55*(1-u)));mesh.visibility=life*smooth(.65,1.05,t)*(1-u*.52)*.7;}
    else {const q=k-27,u=smooth(.5+q*.09,1.32+q*.08,t),angle=a+q*.9,opacity=life*smooth(.42+q*.05,.82+q*.06,t)*(1-smooth(2.2,2.92,t))*(.17+.08*r);mesh.position.addInPlace(new Vector3(.12+Math.cos(angle)*u*(.55+r*.78),-1.365,-.64+Math.sin(angle)*u*(.5+r*.7)));mesh.rotation.x=Math.PI/2;mesh.rotation.z=angle+t*(q%2?-.035:.028);mesh.scaling.scaleInPlace(multi*(.5+u*(1.45+r*.72)));(mesh.material as ShaderMaterial).setFloat('opacity',opacity);mesh.visibility=opacity;}
  }
  if(ctx.id==='ice-shatter'){
    if(role==='shatter-anchor'){const q=k,grow=smooth(.2+q*.055,.62+q*.06,t),hold=1-smooth(1.02+q*.025,1.28+q*.035,t),angle=q*1.37+.25,origin=new Vector3(.5,-.86,-.72);mesh.position.addInPlace(origin).addInPlace(new Vector3(Math.cos(angle)*.25,0,Math.sin(angle)*.19));mesh.rotation.z=-Math.cos(angle)*(.34+q*.04);mesh.rotation.x=Math.sin(angle)*(.3+q*.035);mesh.scaling.scaleInPlace(multi*grow*hold);mesh.visibility=life*grow*hold;}
    else if(role==='shatter-fragment'){const q=k-4,release=1.0+q*.004,age=Math.max(0,t-release),dir=new Vector3(Math.cos(a)*(1.1+r*1.25),1.25+r*1.55,Math.sin(a)*(1.0+r*1.15)),origin=new Vector3(-.35,-.18,-.24);mesh.position.addInPlace(origin).addInPlace(dir.scale(age)).addInPlace(new Vector3(0,-2.15*age*age,0));mesh.rotation.set(a+age*(2+r*5),age*(4+r*5),a*.4);mesh.scaling.scaleInPlace(multi*smooth(.96,1.015,t)*(1-.3*smooth(2.45,3,t)));mesh.visibility=life*smooth(.985,1.015,t);}
    else {const q=k-22,u=smooth(.86+q*.018,2.5,t);mesh.position.addInPlace(new Vector3(.5+Math.cos(a)*u*(.55+r*1.2),-.1+u*(.4+r*.8),-.72+Math.sin(a)*u*(.55+r*1.2)));mesh.scaling.scaleInPlace(multi);mesh.visibility=life*smooth(.78,1.05,t)*(1-u*.35)*.65;}
  }
  return true;
}
