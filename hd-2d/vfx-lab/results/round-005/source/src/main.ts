import { Engine } from '@babylonjs/core/Engines/engine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { PointLight } from '@babylonjs/core/Lights/pointLight.js';
import { GlowLayer } from '@babylonjs/core/Layers/glowLayer.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { Material } from '@babylonjs/core/Materials/material.js';
import { Effect } from '@babylonjs/core/Materials/effect.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { byId, entries, type Entry } from './catalog.js';
import { clamp01, effectLife, fireOrbTrajectory, hash } from './math.js';
import { animateNatural, buildNatural, type NaturalPart } from './natural.js';
import { scenarioFor } from './scenarios.js';

declare const __VFX_META__: {
  build:string; renderSourceHash:string; thumbs:Record<string,string>;
  assets:Record<string,string|undefined>; review?:Review;
  licenses?:{babylon:string; provenance:unknown[]}; resultLinks?:{label:string; href:string}[];
};
type Review={summary?:string;findings?:{id?:string;status?:string;observation?:string;next?:string}[];checks?:unknown};
const DURATION=3, VERSION='vfx-lab-r5';
type View='game'|'side'|'front';
type State={id:string;time:number;seed:number;count:number;view:View;background:'dark'|'light';bloom:boolean;paused:boolean;speed:number};
type FxPart=NaturalPart;
const state:State={id:location.hash.slice(1)||'sigil-vector',time:0,seed:31415,count:1,view:'game',background:'dark',bloom:true,paused:false,speed:1};
let canvas:HTMLCanvasElement,scene:Scene,engine:Engine,camera:ArcRotateCamera,glow:GlowLayer,selected:Entry;
let fireLight:PointLight,iceLight:PointLight;
type DummyPart={mesh:Mesh;position:Vector3;rotation:Vector3;scale:Vector3;anchor:number};
let dummyParts:DummyPart[]=[];
let dummyMaterials:{material:StandardMaterial;diffuse:Color3}[]=[];
let parts:FxPart[]=[],effectMaterials=new Set<Material>(),effectTextures=new Set<BaseTexture>();
let last=performance.now(),frameMs=0,exporting=false;
const $=<T extends HTMLElement>(s:string)=>document.querySelector(s) as T;
const rgb=(hex:string)=>Color3.FromHexString(hex);
const mod=(x:number,n:number)=>((x%n)+n)%n;
const smooth=(a:number,b:number,x:number)=>{const p=clamp01((x-a)/(b-a));return p*p*(3-2*p);};
const charge=(t:number)=>smooth(.05,.28,t)*(1-smooth(.9,1.2,t));
const impact=(t:number)=>smooth(.72,1.15,t)*(1-smooth(1.7,2.25,t));
const tail=(t:number)=>smooth(1.05,1.4,t)*(1-smooth(2.7,3,t));
const gridOffset=(i:number,count:number)=>count===1?Vector3.Zero():new Vector3((i%4-1.5)*3.15,0,(Math.floor(i/4)-(count<=8?.5:1.5))*2.15);

function html(){document.body.innerHTML=`<header><div><small>転生魔法研究所 / OFFLINE RESEARCH CATALOG</small><h1>魔法 VFX 試作標本</h1></div><div class="header-state"><span>16 experiments · 8 method pairs</span><b>試作・利用者評価待ち</b></div></header><main><aside><label>研究標本 / hash link</label><div id="catalog"></div></aside><section class="stage"><div class="toolbar"><button id="replay">↻ 再生</button><button id="pause">Ⅱ 停止</button><label>時刻 <input id="scrub" type="range" min="0" max="3" step="0.01" value="0"></label><label>速度 <select id="speed"><option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="1.5">1.5×</option></select></label><label>Seed <input id="seed" type="number" value="31415"></label></div><div class="canvas-wrap"><canvas id="vfx"></canvas><div id="fallback" hidden>WebGL を初期化できませんでした。対応ブラウザで開いてください。</div><div class="badge" id="phase">CHARGE 0.00s</div></div><div class="controls"><span>同時表示</span><button data-count="1">1</button><button data-count="8">8</button><button data-count="16">16</button><span>視点</span><button data-view="game">Game</button><button data-view="front">Front</button><button data-view="side">Side</button><label><input id="bg" type="checkbox"> 明背景</label><label><input id="bloom" type="checkbox" checked> Bloom</label><button id="png">PNG</button><button id="recipe">Recipe JSON</button><button id="evidence">研究チェックを書き出す</button></div><div class="metrics" id="metrics">準備中…</div><p class="evidence-note" id="progress">固定時刻・SeedのPNG、再現性、資源数をローカルJSONへ書き出します。</p></section><article id="notes"></article></main><section class="review"><h2>レビュー / staged research</h2><div id="review"></div></section><footer><details><summary>ライセンス・素材出典</summary><div id="licenses"></div></details></footer>`;}
function catalog(){const host=$('#catalog');host.innerHTML=entries.map(e=>`<a class="card ${e.id===state.id?'selected':''}" href="#${e.id}" data-id="${e.id}" style="--h:${e.hue}">${__VFX_META__.thumbs[e.id]?`<img src="${__VFX_META__.thumbs[e.id]}" alt="${e.title}">`:'<i></i>'}<span>${e.family}</span><strong>${e.title}</strong><small>${e.id}</small></a>`).join('');host.querySelectorAll<HTMLAnchorElement>('.card').forEach(a=>a.onclick=(event)=>{event.preventDefault();if(!exporting)select(a.dataset.id!);});}
function pair(){return entries.find(e=>e.family===selected.family&&e.id!==selected.id)??selected;}
function notes(){const scenario=scenarioFor(selected.id),beats=scenario.beats.map(beat=>`<li><b>${beat.time.toFixed(2)}s</b> ${beat.text}</li>`).join('');$('#notes').innerHTML=`<p class="eyebrow">${selected.family} · ${selected.id}</p><h2>${selected.title}</h2><section class="scenario"><h3>${scenario.title}</h3><p>${scenario.intent}</p><p><b>Motion:</b> ${scenario.motion}</p><ol>${beats}</ol></section><dl><dt>Technique</dt><dd>${selected.method}</dd><dt>Hypothesis</dt><dd>${selected.hypothesis}</dd><dt>Limitations</dt><dd>${selected.limits}</dd><dt>Status</dt><dd>試作・利用者評価待ち</dd></dl><p class="compare">Pair compare: <button id="pair">${pair().title} を同じ時刻・Seed・カメラで比較</button></p>`;$('#pair').onclick=()=>{if(!exporting)select(pair().id);};}
const escapeHtml=(s:string)=>s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]!));
function review(){const r=__VFX_META__.review,links=(__VFX_META__.resultLinks||[]).map(x=>`<a href="${x.href}">${x.label}</a>`).join(' · ');$('#review').innerHTML=`${links?`<p class="result-links">研究結果: ${links}</p>`:''}${r?`<p>${r.summary||'観測結果を取り込み済み。'}</p>${(r.findings||[]).map(x=>`<article><b>${x.id||'note'} · ${x.status||'pending'}</b><span>${x.observation||''}</span><em>Next: ${x.next||'review'}</em></article>`).join('')}${r.checks?`<pre>${JSON.stringify(r.checks,null,2)}</pre>`:''}`:'<p>初回レビュー未実施。各標本は「試作・利用者評価待ち」です。</p>'}`;const lic=__VFX_META__.licenses;$('#licenses').innerHTML=lic?`<p>Babylon.js — Apache License 2.0。採用素材のクレジットと原典URLは埋め込み済み provenance を参照。</p><pre>${escapeHtml(JSON.stringify(lic.provenance,null,2))}</pre><details><summary>Babylon.js license 全文</summary><pre>${escapeHtml(lic.babylon)}</pre></details>`:'';}

function mat(name:string,hex:string,alpha=.9){const m=new StandardMaterial(name,scene);m.emissiveColor=rgb(hex).scale(.72);m.diffuseColor=rgb(hex).scale(.12);m.specularColor=Color3.Black();m.alpha=alpha;m.disableLighting=true;m.backFaceCulling=false;effectMaterials.add(m);return m;}
function bitmapMat(name:string,asset:string|undefined,hex:string,nearest=false){const m=mat(name,hex,.96);if(asset){const t=new Texture(asset,scene,false,false,nearest?Texture.NEAREST_SAMPLINGMODE:Texture.BILINEAR_SAMPLINGMODE);t.hasAlpha=true;t.wrapU=Texture.CLAMP_ADDRESSMODE;t.wrapV=Texture.CLAMP_ADDRESSMODE;m.opacityTexture=t;m.emissiveTexture=t;m.useAlphaFromDiffuseTexture=true;effectTextures.add(t);}return m;}
function shaderMat(name:string,hex:string,kind:'fire'|'fresnel'){
 const key=`vfx2${kind}`;
 if(!Effect.ShadersStore[`${key}VertexShader`]){Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec3 normal;uniform mat4 worldViewProjection;uniform mat4 world;varying vec3 vN;varying vec3 vP;varying vec3 vL;void main(){vN=normalize(mat3(world)*normal);vP=(world*vec4(position,1.)).xyz;vL=position;gl_Position=worldViewProjection*vec4(position,1.);}`;Effect.ShadersStore[`${key}FragmentShader`]=kind==='fire'?`precision highp float;varying vec3 vL;uniform vec3 color;uniform float time;uniform float opacity;void main(){float y=vL.y+.5;float n=sin(vL.x*13.+time*7.)*sin(vL.z*11.-time*5.)+sin((vL.x+vL.z)*19.+time*4.)*.35;float edge=1.-smoothstep(.15,.62,length(vL.xz)*(1.15+y*.7));float rise=smoothstep(-.5,-.15,vL.y)*(1.-smoothstep(.15,.58,vL.y));float a=clamp(edge*(.68+.32*n)*(.25+rise),0.,.82)*opacity;vec3 hot=mix(vec3(1.,.72,.25),color,smoothstep(-.2,.55,vL.y));gl_FragColor=vec4(hot,a);}`:`precision highp float;varying vec3 vN;varying vec3 vP;uniform vec3 color;uniform vec3 cameraPosition;uniform float time;uniform float opacity;void main(){vec3 eye=normalize(cameraPosition-vP);float rim=pow(1.-abs(dot(normalize(vN),eye)),2.2);float scan=.84+.16*sin(vP.y*15.-time*6.);float a=clamp(rim*.68*scan,0.,.72)*opacity;gl_FragColor=vec4(color*(.55+rim*.75),a);}`;}
 const m=new ShaderMaterial(name,scene,{vertex:key,fragment:key},{attributes:['position','normal'],uniforms:['worldViewProjection','world','color','time','cameraPosition','opacity'],needAlphaBlending:true});m.setColor3('color',rgb(hex));m.setFloat('opacity',0);m.backFaceCulling=false;effectMaterials.add(m);return m;
}
const ownGlowRoles=new Set(['orb-flow','orb-flow-cross','orb-head','orb-sheet-tail','orb-target-flame','orb-floor-flame','orb-impact-flame','wall-column','wall-base']);
function add(mesh:Mesh,base:Vector3,emitter:number,local:number,role:string){parts.push({mesh,base:base.clone(),emitter,local,role,homeScale:mesh.scaling.clone()});if(ownGlowRoles.has(role))glow.referenceMeshToUseItsOwnMaterial(mesh);return mesh;}
function coloredLines(name:string,points:Vector3[],hex:string,base:Vector3,e:number,k:number,role:string){const m=MeshBuilder.CreateLines(name,{points},scene);m.color=rgb(hex);m.alpha=.9;return add(m,base,e,k,role);}
function disposeEffect(){for(const p of parts){if(ownGlowRoles.has(p.role))glow.unReferenceMeshFromUsingItsOwnMaterial(p.mesh);p.mesh.dispose(false,false);}for(const m of effectMaterials)m.dispose(false,false);for(const t of effectTextures)t.dispose();parts=[];effectMaterials.clear();effectTextures.clear();}
function orientY(mesh:Mesh,dir:Vector3){const d=dir.normalize(),up=Vector3.Up(),axis=Vector3.Cross(up,d);const dot=Math.max(-1,Math.min(1,Vector3.Dot(up,d)));mesh.rotationQuaternion=axis.lengthSquared()<1e-8?Quaternion.Identity():Quaternion.RotationAxis(axis.normalize(),Math.acos(dot));}
function createPetal(name:string){const m=new Mesh(name,scene),v=new VertexData();v.positions=[0,-.42,0,.18,-.05,0,0,.42,0,-.18,-.05,0];v.indices=[0,1,2,0,2,3];v.normals=[0,0,-1,0,0,-1,0,0,-1,0,0,-1];v.uvs=[.5,0,1,.45,.5,1,0,.45];v.applyToMesh(m);return m;}
function createSlashRibbon(){const a:Vector3[]=[],b:Vector3[]=[];for(let j=0;j<=18;j++){const u=j/18,x=-1.8+3.6*u,y=-.65+2.15*Math.sin(u*Math.PI),z=.05*Math.sin(u*Math.PI),w=.04+.27*Math.sin(u*Math.PI);a.push(new Vector3(x,y-w,z));b.push(new Vector3(x,y+w,z));}return MeshBuilder.CreateRibbon('curved tapered slash',{pathArray:[a,b],sideOrientation:Mesh.DOUBLESIDE},scene);}

function buildEffect(){disposeEffect();const h=selected.hue,count=Math.min(state.count,16);for(let e=0;e<count;e++){const b=gridOffset(e,count),id=selected.id;
 buildNatural({scene,id,hue:h,base:b,emitter:e,seed:state.seed,fireAsset:__VFX_META__.assets.fire,add,emissive:mat,trackMaterial:m=>effectMaterials.add(m),trackTexture:t=>effectTextures.add(t)});
 if(id==='sigil-vector'){
  for(let k=0;k<3;k++){const r=MeshBuilder.CreateTorus('vector sigil ring',{diameter:2.75-k*.43,thickness:.035+k*.012,tessellation:64},scene);r.material=mat('sigil vector',h,.82);add(r,b,e,k,'ring');}
  const pts:Vector3[]=[];for(let j=0;j<=10;j++){const a=j*Math.PI*2/10-Math.PI/2,rad=j%2?.58:1.25;pts.push(new Vector3(Math.cos(a)*rad,.01,Math.sin(a)*rad));}coloredLines('five point analytic star',pts,h,b,e,3,'star');
  for(let k=0;k<4;k++){const d=MeshBuilder.CreateDisc('cardinal seal',{radius:.16,tessellation:4,sideOrientation:Mesh.DOUBLESIDE},scene);d.rotation.x=-Math.PI/2;d.material=mat('cardinal seal',h,.7);add(d,b,e,4+k,'glyph');}
 }
 if(id==='sigil-ink'){
  const ink=MeshBuilder.CreatePlane('arcane ink bitmap',{size:3.25,sideOrientation:Mesh.DOUBLESIDE},scene);ink.rotation.x=Math.PI/2;ink.material=bitmapMat('original arcane ink',__VFX_META__.assets.ink,h);add(ink,b,e,0,'ink');
  for(let k=0;k<6;k++){const w=MeshBuilder.CreatePlane('ink wisp',{width:.12,height:.75},scene);w.material=mat('ink wisp',h,.42);add(w,b,e,k+1,'wisp');}
 }
 if(id==='heal-helix'){
  for(let k=0;k<22;k++){const bead=MeshBuilder.CreateSphere('helix mote',{diameter:k%5===0?.19:.105,segments:6},scene);bead.material=mat('helix mote',h,k%5===0?.92:.65);add(bead,b,e,k,'helix');}
 }
 if(id==='heal-petals'){
  for(let k=0;k<15;k++){const p=createPetal('prayer petal');p.material=mat('petal',h,.78);add(p,b,e,k,'petal');}
  const core=MeshBuilder.CreateTorus('flower prayer core',{diameter:1.05,thickness:.035,tessellation:48},scene);core.rotation.x=Math.PI/2;core.material=mat('flower core',h,.6);add(core,b,e,15,'core');
 }
 if(id==='portal-vortex'){
  for(let k=0;k<8;k++){const ring=MeshBuilder.CreateTorus('depth vortex ring',{diameter:2.75-k*.2,thickness:.045,tessellation:64},scene);ring.rotation.x=Math.PI/2;ring.material=mat('vortex ring',h,.32+.055*k);add(ring,b,e,k,'vortex');}
  const core=MeshBuilder.CreateDisc('portal dark core',{radius:1.08,tessellation:64,sideOrientation:Mesh.DOUBLESIDE},scene);core.material=mat('portal core','#241244',.72);add(core,b,e,8,'core');
 }
 if(id==='portal-runes'){
  const ring=MeshBuilder.CreateTorus('vertical rune gate',{diameter:2.72,thickness:.07,tessellation:64},scene);ring.rotation.x=Math.PI/2;ring.material=mat('rune gate',h,.75);add(ring,b,e,0,'gate');
  for(let k=0;k<12;k++){const rune=MeshBuilder.CreateBox('orbiting rune',{width:.1,height:.34,depth:.045},scene);rune.material=mat('orbit rune',h,.82);add(rune,b,e,k+1,'rune');}
 }
 if(id==='shield-fresnel'){
  const shell=MeshBuilder.CreateSphere('camera aware fresnel shell',{diameter:2.75,segments:32},scene);shell.material=shaderMat('camera fresnel',h,'fresnel');add(shell,b,e,0,'shell');
  for(let k=0;k<3;k++){const arc=MeshBuilder.CreateTorus('shield latitude',{diameter:2.2-k*.35,thickness:.024,tessellation:64},scene);arc.material=mat('shield latitude',h,.28);add(arc,b,e,k+1,'latitude');}
 }
 if(id==='shield-impact'){
  for(let k=0;k<4;k++){const ring=MeshBuilder.CreateTorus('localized hit wave',{diameter:.5+k*.18,thickness:.05-k*.007,tessellation:48},scene);ring.rotation.y=Math.PI/2;ring.material=mat('hit wave',h,.76-k*.1);add(ring,b,e,k,'hit-ring');}
  for(let k=0;k<7;k++){const ray=MeshBuilder.CreateBox('impact ray',{width:.45+(k%3)*.15,height:.025,depth:.025},scene);ray.material=mat('impact ray',h,.7);add(ray,b,e,k+4,'hit-ray');}
 }
 if(id==='slash-ribbon'){
  const ribbon=createSlashRibbon();ribbon.material=mat('curved slash ribbon',h,.8);add(ribbon,b,e,0,'ribbon');
  for(let k=0;k<6;k++){const spark=MeshBuilder.CreateBox('slash spark',{width:.38,height:.025,depth:.035},scene);spark.material=mat('slash spark',h,.65);add(spark,b,e,k+1,'spark');}
 }
 if(id==='slash-ink'){
  const slash=MeshBuilder.CreatePlane('original painted crescent',{width:3.65,height:3.05,sideOrientation:Mesh.DOUBLESIDE},scene);slash.material=bitmapMat('original brush slash',__VFX_META__.assets.slash,h);add(slash,b,e,0,'paint');
  for(let k=0;k<7;k++){const drop=MeshBuilder.CreateSphere('ink fleck',{diameter:.08+(k%3)*.035,segments:5},scene);drop.material=mat('ink fleck',h,.72);add(drop,b,e,k+1,'fleck');}
 }
 }}

function worldReaction(t:number){
 const id=selected.id,life=effectLife(t,DURATION);
 if(id==='fire-orb'){
  const p=fireOrbTrajectory(t),travel=p.inFlight?1:0,blast=smooth(.91,.94,t)*(1-smooth(1.28,1.8,t));
  fireLight.position.set(p.x,p.y,p.z);fireLight.intensity=life*Math.max(charge(t)*1.7,travel*2.8,blast*3.6);
 }else if(id==='fire-flipbook'){
  fireLight.position.set(0,-.52,-.2);fireLight.intensity=life*smooth(.04,.48,t)*(1-smooth(2.55,3,t))*(1.55+.55*smooth(.42,.82,t));
 }else fireLight.intensity=0;
 if(id.startsWith('ice')){const grow=smooth(.18,.7,t),fracture=id==='ice-shatter'?smooth(.78,1.02,t)*(1-smooth(1.45,2.18,t)):smooth(.62,1.0,t)*(1-smooth(2.35,2.92,t));iceLight.position.set(id==='ice-shatter'?.5:0,id==='ice-shatter'?-0.15:-.38,id==='ice-shatter'?-.72:-.1);iceLight.intensity=life*Math.max(grow*.9,fracture*2.05);}else iceLight.intensity=0;
 const reaction=id==='fire-orb'?smooth(.91,.95,t)*(1-smooth(1.12,1.42,t)):id==='lightning-branch'?smooth(.88,.92,t)*(1-smooth(.98,1.2,t)):id==='lightning-cage'?smooth(1.02,1.08,t)*(1-smooth(1.3,1.55,t)):id==='ice-burst'?smooth(.53,.6,t)*(1-smooth(.8,1.08,t)):id==='ice-shatter'?smooth(.98,1.02,t)*(1-smooth(1.2,1.48,t)):0;
 const fireSag=id==='fire-orb'?smooth(1.03,1.28,t)*(1-smooth(2.55,3,t)):0,char=id==='fire-orb'?smooth(.96,1.5,t)*(1-smooth(2.62,3,t)):0;
 for(const {material,diffuse} of dummyMaterials)material.diffuseColor.copyFrom(diffuse.scale(1-char*.68));
 for(const part of dummyParts){part.mesh.position.copyFrom(part.position);part.mesh.rotation.copyFrom(part.rotation);part.mesh.scaling.copyFrom(part.scale);const recoil=reaction*(1-part.anchor),sag=fireSag*(1-part.anchor);part.mesh.position.x+=recoil*.48+sag*.1;part.mesh.position.y-=recoil*.13+sag*.18;part.mesh.rotation.z-=recoil*.28+sag*.15;if(part.mesh.name.includes('head')){part.mesh.rotation.y=Math.sin(t*72)*reaction*.2;part.mesh.rotation.z-=reaction*.18+fireSag*.12;}}
}
function animate(t:number){const exactTime=document.querySelector<HTMLInputElement>('#time');if(exactTime&&document.activeElement!==exactTime)exactTime.value=t.toFixed(2);const life=effectLife(t,DURATION),c=charge(t),hit=impact(t),after=tail(t),multi=state.count===1?1:state.count===8?.58:.45;worldReaction(t);for(const p of parts){const {mesh,base,emitter:e,local:k,role}=p,r=hash(state.seed+e*101,k+17),a=hash(state.seed+e*29,k)*Math.PI*2;mesh.position.copyFrom(base);mesh.rotationQuaternion=null;mesh.rotation.set(0,0,0);mesh.scaling.copyFrom(p.homeScale);mesh.visibility=life;mesh.isVisible=life>.0001;const sm=mesh.material as ShaderMaterial;if(sm instanceof ShaderMaterial){sm.setFloat('time',t);sm.setVector3('cameraPosition',camera.position);sm.setFloat('opacity',life);}
 const id=selected.id;
 if(animateNatural({id,part:p,time:t,seed:state.seed,multi,life,charge:c,impact:hit,tail:after}))continue;
 if(id==='sigil-vector'){const reveal=smooth(.08+k*.11,.36+k*.11,t),settle=1-.14*smooth(1.25,1.8,t);mesh.position.y=-1.42+(role==='glyph'?.025:0);mesh.rotation.y=(k%2?1:-1)*(t<1.2?t*(.18+k*.025):.22+k*.03);mesh.scaling.scaleInPlace(multi*(.12+.88*reveal)*settle);mesh.visibility=life*reveal;if(role==='glyph'){const g=k-4,ga=g*Math.PI/2;mesh.position.addInPlace(new Vector3(Math.cos(ga)*1.38,0,Math.sin(ga)*1.38));mesh.rotation.x=Math.PI/2;}}
 else if(id==='sigil-ink'){if(role==='ink'){const reveal=smooth(.22,.98,t);mesh.position.y=-1.4;mesh.rotation.x=Math.PI/2;mesh.rotation.y=-.1*Math.min(t,1.25);mesh.scaling.scaleInPlace(multi*(.2+.8*reveal));mesh.visibility=life*reveal;}else{mesh.position.addInPlace(new Vector3(Math.cos(a)*(.55+r*.55),-1.15+after*(.5+r*.7),Math.sin(a)*(.55+r*.55)));mesh.billboardMode=Mesh.BILLBOARDMODE_ALL;mesh.visibility=after*(.18+.45*r);mesh.scaling.scaleInPlace(multi);}}
 else if(id==='heal-helix'){const inhale=smooth(.12,.72,t),resolve=1-smooth(1.65,2.75,t),u=(k/22+t*.18)%1,ang=k*.92+t*.9,rad=(.26+.44*(1-inhale))+.08*Math.sin(k*2.1);mesh.position.addInPlace(new Vector3(Math.cos(ang)*rad,-1.05+u*(1.8+inhale*.7),Math.sin(ang)*rad));mesh.scaling.scaleInPlace(multi*(.3+.7*inhale));mesh.visibility=life*resolve*(.35+.6*Math.sin(u*Math.PI));}
 else if(id==='heal-petals'){if(role==='core'){const breathe=.75+.25*Math.sin(Math.min(t,1.45)*Math.PI/1.45);mesh.position.y=-1.35;mesh.scaling.scaleInPlace(multi*(.25+.75*smooth(.2,1.15,t))*breathe);mesh.visibility=life*.62;}else{const rise=smooth(.35,1.75,t),converge=smooth(1.35,2.6,t),rad=(.32+.75*r)*(1-.72*converge),ang=a+t*(.25+r*.35);mesh.position.addInPlace(new Vector3(Math.cos(ang)*rad,-1.18+rise*(1.05+r*1.25),Math.sin(ang)*rad));mesh.rotation.set(.25*Math.sin(ang),ang,t*(.35+r));mesh.scaling.scaleInPlace(multi*(.35+.75*life));mesh.visibility=life*(1-.25*converge);}}
 else if(id==='portal-vortex'){const draw=smooth(.12,.78,t),open=smooth(.72,1.42,t),drain=1-smooth(2.25,2.88,t);mesh.position.addInPlace(new Vector3(0,0,-.28+k*.1*draw));mesh.rotation.x=role==='core'?0:Math.PI/2;mesh.rotation.z=(t<1.4?t*t*(k%2?-.55:.42):.82*(k%2?-1:1))+k*.14;mesh.scaling.scaleInPlace(multi*(.12+.88*open)*(role==='core'?1:.7+k*.04));mesh.visibility=life*drain*(role==='core'?.7:(.18+.08*k)*draw);}
 else if(id==='portal-runes'){const open=smooth(.18,1.14,t),settle=1-smooth(2.2,2.85,t);if(role==='gate'){mesh.rotation.x=Math.PI/2;mesh.scaling.scaleInPlace(multi*(.14+.86*open));mesh.visibility=life*settle;}else{const q=(k-1)*Math.PI*2/12+(t<1.1?t*t*.22:.27),rad=1.62*multi;mesh.position.addInPlace(new Vector3(Math.cos(q)*rad,Math.sin(q)*rad,0));mesh.rotation.z=q+Math.PI/2;mesh.scaling.scaleInPlace(multi*(.24+.76*smooth(.18+k*.035,.76+k*.035,t)));mesh.visibility=life*settle*.84;}}
 else if(id==='shield-fresnel'){const bloom=smooth(.16,.62,t),recoil=1+.12*smooth(.78,1.02,t)*(1-smooth(1.06,1.34,t));mesh.position.y=.05;if(role==='shell'){mesh.scaling.scaleInPlace(multi*(.25+.75*bloom)*recoil);(mesh.material as ShaderMaterial).setFloat('opacity',life*(.48+.35*bloom));}else{mesh.position.y=-.62+(k-1)*.68;mesh.scaling.scaleInPlace(multi*(.3+.7*bloom));mesh.visibility=life*.35;}}
 else if(id==='shield-impact'){const origin=new Vector3(.75,.35,0),pulse=smooth(.72,.94,t)*(1-smooth(1.3,1.68,t));mesh.position.addInPlace(origin);if(role==='hit-ring'){mesh.rotation.z=Math.PI/2;mesh.scaling.scaleInPlace(multi*(.06+pulse*(1.2+k*.35)));mesh.position.x+=k*.025;mesh.visibility=pulse*(.9-k*.13);}else{const q=(k-4)*Math.PI*2/7;mesh.position.addInPlace(new Vector3(0,Math.cos(q)*pulse*(.45+r*.55),Math.sin(q)*pulse*(.45+r*.55)));mesh.rotation.x=q;mesh.scaling.x=multi*(.1+pulse*1.6);mesh.visibility=pulse*.72;}}
 else if(id==='slash-ribbon'){const sweep=smooth(.54,.94,t)*(1-smooth(1.05,1.42,t));mesh.position.y=.08;if(role==='ribbon'){mesh.rotation.y=-.18;mesh.scaling.scaleInPlace(multi*(.08+sweep*1.02));mesh.visibility=life*sweep;}else{const u=(k-1)/5;mesh.position.addInPlace(new Vector3(-1.65+3.3*u,-.35+1.7*Math.sin(u*Math.PI),.12));mesh.rotation.z=-.45+u*.9;mesh.scaling.x=multi*(.08+after*1.2);mesh.visibility=after*.5;}}
 else if(id==='slash-ink'){const cut=smooth(.58,.98,t)*(1-smooth(1.12,1.62,t));if(role==='paint'){mesh.position.y=.2;mesh.scaling.scaleInPlace(multi*(.1+cut*.95));mesh.visibility=life*cut;}else{mesh.position.addInPlace(new Vector3(-.4+Math.cos(a)*after*(.5+r),.25+Math.sin(a)*after*(.5+r),.05));mesh.scaling.scaleInPlace(multi);mesh.visibility=after*.72;}}
 }}

function buildWorld(){
 const matte=(name:string,c:Color3)=>{const m=new StandardMaterial(name,scene);m.diffuseColor=c;m.specularColor=Color3.Black();return m;};
 const floor=MeshBuilder.CreateGround('neutral floor',{width:38,height:24},scene);floor.material=matte('floor matte',new Color3(.035,.05,.075));floor.position.y=-1.45;glow.addExcludedMesh(floor);
 for(const x of [-7,7]){const c=MeshBuilder.CreateCylinder('matte column',{height:5,diameter:.5,tessellation:8},scene);c.position.set(x,1,-1);c.material=matte('stone matte',new Color3(.075,.11,.15));glow.addExcludedMesh(c);}
 const armor=matte('training dummy dark iron',new Color3(.14,.2,.27)),edge=matte('training dummy worn edge',new Color3(.27,.34,.39)),joint=matte('training dummy leather joints',new Color3(.09,.12,.15));dummyMaterials=[armor,edge,joint].map(material=>({material,diffuse:material.diffuseColor.clone()}));
 const remember=(mesh:Mesh,anchor=0)=>{glow.addExcludedMesh(mesh);dummyParts.push({mesh,position:mesh.position.clone(),rotation:mesh.rotation.clone(),scale:mesh.scaling.clone(),anchor});};
 const torso=MeshBuilder.CreateBox('armored target torso',{width:.82,height:1.05,depth:.42},scene);torso.position.set(-.35,-.05,0);torso.rotation.z=-.025;torso.material=armor;remember(torso);
 const chest=MeshBuilder.CreateBox('armored target chest plate',{width:.92,height:.38,depth:.08},scene);chest.position.set(-.35,.2,-.245);chest.material=edge;remember(chest);
 const head=MeshBuilder.CreateCylinder('armored target head',{height:.58,diameter:.58,tessellation:7},scene);head.position.set(-.35,.91,0);head.material=edge;remember(head);
 const brow=MeshBuilder.CreateBox('armored target head visor',{width:.64,height:.13,depth:.1},scene);brow.position.set(-.35,.96,-.28);brow.material=armor;remember(brow);
 for(const side of [-1,1]){const shoulder=MeshBuilder.CreateSphere('armored target shoulder',{diameter:.5,segments:8},scene);shoulder.scaling.y=.68;shoulder.position.set(-.35+side*.55,.25,0);shoulder.material=edge;remember(shoulder);const arm=MeshBuilder.CreateCylinder('armored target arm',{height:.76,diameter:.24,tessellation:7},scene);arm.position.set(-.35+side*.57,-.28,0);arm.rotation.z=side*.08;arm.material=joint;remember(arm);const leg=MeshBuilder.CreateCylinder('grounded target leg',{height:.72,diameter:.3,tessellation:7},scene);leg.position.set(-.35+side*.22,-1.02,.02);leg.material=armor;remember(leg,.45);const foot=MeshBuilder.CreateBox('grounded target foot',{width:.34,height:.18,depth:.55},scene);foot.position.set(-.35+side*.22,-1.36,-.11);foot.material=edge;remember(foot,1);}
 const hip=MeshBuilder.CreateBox('armored target hip guard',{width:.72,height:.26,depth:.38},scene);hip.position.set(-.35,-.63,.01);hip.material=edge;remember(hip,.2);
 fireLight=new PointLight('fixed warm reaction light',new Vector3(0,.2,-.45),scene);fireLight.diffuse=Color3.FromHexString('#ff8a38');fireLight.specular=Color3.FromHexString('#ffd092');fireLight.range=6;fireLight.intensity=0;
 iceLight=new PointLight('fixed cold reaction light',new Vector3(0,.1,-.35),scene);iceLight.diffuse=Color3.FromHexString('#83ddff');iceLight.specular=Color3.FromHexString('#d7fbff');iceLight.range=5;iceLight.intensity=0;
}
function applyView(v:View){state.view=v;const vals={game:[-1.9,1.1,7.1],front:[-Math.PI/2,1.32,7.1],side:[0,1.25,7.1]}[v];camera.alpha=vals[0];camera.beta=vals[1];camera.radius=vals[2];camera.setTarget(Vector3.Zero());}
function setBackground(b:State['background']){state.background=b;scene.clearColor=b==='light'?new Color4(.78,.83,.88,1):new Color4(.012,.02,.037,1);document.body.dataset.light=b==='light'?'1':'';}
function setBloom(b:boolean){state.bloom=b;glow.isEnabled=b;}
function select(id:string){selected=byId(id);state.id=selected.id;location.hash=id;catalog();notes();buildEffect();animate(state.time);}
function sceneCounts(){return{meshes:scene.meshes.length,materials:scene.materials.length,textures:scene.textures.length,lights:scene.lights.length,activeMeshes:scene.getActiveMeshes().length,effectParts:parts.length,effectMaterials:effectMaterials.size,effectTextures:effectTextures.size};}
function stateOut(){return{id:state.id,title:selected.title,scenario:scenarioFor(selected.id),time:+state.time.toFixed(3),seed:state.seed,count:state.count,view:state.view,background:state.background,bloom:state.bloom,paused:state.paused,speed:state.speed,build:__VFX_META__.build,renderSourceHash:__VFX_META__.renderSourceHash,renderSourceVersion:VERSION,camera:{alpha:camera.alpha,beta:camera.beta,radius:camera.radius,target:camera.target.asArray()},canvas:{width:canvas.width,height:canvas.height,clientWidth:canvas.clientWidth,clientHeight:canvas.clientHeight},browser:{innerWidth,innerHeight,devicePixelRatio},scene:sceneCounts(),renderer:{webgl:engine.webGLVersion,renderWidth:engine.getRenderWidth(),renderHeight:engine.getRenderHeight()}};}
function download(s:string,name:string,type:string){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([s],{type}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),300);}
function smallPng(){const c=document.createElement('canvas'),w=560;c.width=w;c.height=Math.round(canvas.height/canvas.width*w);c.getContext('2d')!.drawImage(canvas,0,0,c.width,c.height);return c.toDataURL('image/png');}
async function stableRender(){await scene.whenReadyAsync();animate(state.time);for(let i=0;i<3;i++)scene.render();await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));animate(state.time);scene.render();}
function setBusy(b:boolean,message:string){exporting=b;document.querySelectorAll<HTMLButtonElement>('button').forEach(x=>x.disabled=b);document.querySelectorAll<HTMLInputElement|HTMLSelectElement>('input,select').forEach(x=>x.disabled=b);$('#progress').textContent=message;}

async function exportEvidence(){if(exporting)return;const saved={...state,camera:{alpha:camera.alpha,beta:camera.beta,radius:camera.radius,target:camera.target.clone()}},rows:any[]=[],errors:any[]=[];setBusy(true,'検証を開始しています… 0 / 16');try{state.paused=true;state.seed=31415;state.count=1;setBackground('dark');setBloom(true);applyView('game');for(let n=0;n<entries.length;n++){const entry=entries[n];setBusy(true,`固定時刻・再構築・資源を検証中… ${n+1} / ${entries.length} · ${entry.id}`);try{select(entry.id);const phases:any[]=[];for(const time of [.65,1.25,2.25]){state.time=time;await stableRender();phases.push({time,png:smallPng()});}const motionSamples:any[]=[];for(const sample of entry.timing.samples){state.time=sample.time;await stableRender();motionSamples.push({...sample,png:smallPng()});}
 state.time=entry.timing.peakTime;await stableRender();const peakPng=smallPng(),direct=peakPng;state.time=.17;await stableRender();state.time=entry.timing.peakTime;await stableRender();const afterSeek=smallPng();
 const one=sceneCounts();state.count=8;buildEffect();await stableRender();const eight=sceneCounts();state.count=16;buildEffect();await stableRender();const sixteen=sceneCounts();state.count=1;buildEffect();await stableRender();const backToOne=sceneCounts();
 const other=entries[(n+1)%entries.length];select(other.id);await stableRender();select(entry.id);state.time=entry.timing.peakTime;await stableRender();const rebuilt=smallPng(),repeated=sceneCounts();
 applyView('side');state.time=1.25;await stableRender();const sidePng=smallPng();state.time=entry.timing.peakTime;await stableRender();const peakSidePng=smallPng();applyView('game');
 rows.push({id:entry.id,title:entry.title,timingProfile:entry.timing,phases,sidePng,peakTime:entry.timing.peakTime,peakPng,peakSidePng,motionSamples,deterministic:direct===afterSeek&&direct===rebuilt,determinism:{time:entry.timing.peakTime,afterArbitrarySeek:direct===afterSeek,afterRebuild:direct===rebuilt},resources:{one,eight,sixteen,backToOne,repeated,restoredExactly:JSON.stringify(one)===JSON.stringify(backToOne)&&JSON.stringify(one)===JSON.stringify(repeated)}});
 }catch(error){errors.push({id:entry.id,message:error instanceof Error?error.message:String(error)});}}
 const evidence={schema:'vfx-lab-evidence/v1',source:'vfx-lab/index.html',build:__VFX_META__.build,renderSourceHash:__VFX_META__.renderSourceHash,renderSourceVersion:VERSION,browser:{userAgent:navigator.userAgent,renderer:`WebGL${engine.webGLVersion}`,innerWidth,innerHeight,devicePixelRatio},canvas:{width:canvas.width,height:canvas.height,clientWidth:canvas.clientWidth,clientHeight:canvas.clientHeight},entries:rows,errors};download(JSON.stringify(evidence,null,2),'vfx-lab-evidence.json','application/json');$('#progress').textContent=`書き出しました: ${rows.length}件 / エラー ${errors.length}件`;}
 finally{location.hash=saved.id;state.id=saved.id;state.time=saved.time;state.seed=saved.seed;state.count=saved.count;state.view=saved.view;state.background=saved.background;state.bloom=saved.bloom;state.paused=saved.paused;state.speed=saved.speed;selected=byId(saved.id);catalog();notes();buildEffect();camera.alpha=saved.camera.alpha;camera.beta=saved.camera.beta;camera.radius=saved.camera.radius;camera.setTarget(saved.camera.target);setBackground(saved.background);setBloom(saved.bloom);($('#seed') as HTMLInputElement).value=String(saved.seed);($('#speed') as HTMLSelectElement).value=String(saved.speed);($('#bg') as HTMLInputElement).checked=saved.background==='light';($('#bloom') as HTMLInputElement).checked=saved.bloom;($('#pause') as HTMLButtonElement).textContent=saved.paused?'▶ 再開':'Ⅱ 停止';animate(saved.time);setBusy(false,$('#progress').textContent);}}

function init(){html();$('#scrub').insertAdjacentHTML('afterend','<input id="time" type="number" min="0" max="3" step="0.01" value="0" aria-label="正確な時刻"> 秒');canvas=$('#vfx');try{engine=new Engine(canvas,true,{preserveDrawingBuffer:true,stencil:true,adaptToDeviceRatio:true});scene=new Scene(engine);}catch(error){$('#fallback').hidden=false;$('#fallback').textContent=`WebGL を初期化できませんでした: ${error instanceof Error?error.message:String(error)}`;return;}camera=new ArcRotateCamera('camera',-1.9,1.1,7.1,Vector3.Zero(),scene);camera.attachControl(canvas,true);camera.lowerRadiusLimit=4;camera.upperRadiusLimit=15;new HemisphericLight('ambient',Vector3.Up(),scene).intensity=.72;glow=new GlowLayer('glow',scene,{blurKernelSize:40});glow.intensity=.48;setBackground('dark');buildWorld();selected=byId(state.id);catalog();notes();review();buildEffect();
 const seekInput=(value:string)=>{const exact=$<HTMLInputElement>('#time'),editing=document.activeElement===exact,parsed=Number(value);if(Number.isFinite(parsed))state.time=Math.max(0,Math.min(DURATION,parsed));state.paused=true;$('#pause').textContent='▶ 再開';($('#scrub') as HTMLInputElement).value=String(state.time);if(!editing)exact.value=state.time.toFixed(2);animate(state.time);};
 $('#replay').onclick=()=>{state.time=0;state.paused=false;$('#pause').textContent='Ⅱ 停止';};$('#pause').onclick=()=>{state.paused=!state.paused;$('#pause').textContent=state.paused?'▶ 再開':'Ⅱ 停止';};$('#scrub').oninput=e=>seekInput((e.target as HTMLInputElement).value);$('#time').oninput=e=>seekInput((e.target as HTMLInputElement).value);$('#speed').onchange=e=>state.speed=+(e.target as HTMLSelectElement).value;$('#seed').onchange=e=>{state.seed=+(e.target as HTMLInputElement).value||1;buildEffect();animate(state.time);};document.querySelectorAll<HTMLButtonElement>('[data-count]').forEach(x=>x.onclick=()=>{state.count=+x.dataset.count!;buildEffect();animate(state.time);});document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(x=>x.onclick=()=>applyView(x.dataset.view as View));$('#bg').onchange=e=>setBackground((e.target as HTMLInputElement).checked?'light':'dark');$('#bloom').onchange=e=>setBloom((e.target as HTMLInputElement).checked);$('#png').onclick=()=>{const a=document.createElement('a');a.href=canvas.toDataURL('image/png');a.download=`${state.id}-${state.time.toFixed(2)}.png`;a.click();};$('#recipe').onclick=()=>download(JSON.stringify(stateOut(),null,2),'vfx-recipe.json','application/json');$('#evidence').onclick=()=>void exportEvidence();
 window.__vfxLab={select,seek:(n:number)=>{state.time=Math.max(0,Math.min(DURATION,n));state.paused=true;animate(state.time);},setCount:(n:number)=>{state.count=[1,8,16].includes(n)?n:1;buildEffect();animate(state.time);},setView:applyView,setBackground,setBloom,getState:stateOut,list:()=>entries.map(({id,title,family})=>({id,title,family})),benchmark:({frames=60,warmup=10}={})=>{for(let i=0;i<warmup;i++)scene.render();const start=performance.now();for(let i=0;i<frames;i++)scene.render();const elapsed=performance.now()-start;return{frames,warmup,wallTimeMs:elapsed,wallTimePerFrameMs:elapsed/frames,label:'CPU synchronous wall-time per scene.render; not GPU timing',renderSourceVersion:VERSION};}};
 engine.runRenderLoop(()=>{const now=performance.now(),actualDt=Math.min(100,now-last);frameMs=frameMs*.9+actualDt*.1;last=now;if(!state.paused&&!exporting)state.time=mod(state.time+actualDt/1000*state.speed,DURATION);animate(state.time);($('#scrub') as HTMLInputElement).value=String(state.time);const peak=selected.timing.peakTime,phase=state.time<peak*.62?'ANTICIPATION':state.time<peak*1.18?'PEAK / RELEASE':state.time<2.65?'AFTERGLOW':'CLEAR';$('#phase').textContent=`${phase} ${state.time.toFixed(2)}s`;scene.render();$('#metrics').textContent=`active ${scene.getActiveMeshes().length} / total ${scene.meshes.length} meshes · ${frameMs.toFixed(1)} ms actual frame interval · one live canvas`;});addEventListener('resize',()=>engine.resize());scene.whenReadyAsync().then(()=>{scene.render();window.__vfxLabReady=true;$('#progress').textContent='描画準備完了。固定時刻・Seedの研究チェックを書き出せます。';}).catch(error=>{$('#fallback').hidden=false;$('#fallback').textContent=`描画準備に失敗しました: ${String(error)}`;});}
declare global{interface Window{__vfxLabReady?:boolean;__vfxLab:any;}}
init();
