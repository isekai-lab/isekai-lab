import {
  Color4, Constants, Effect, Engine, FreeCamera, GaussianSplattingMesh, PostProcess,
  Scene, Texture, Vector3
} from "@babylonjs/core";

type Mode = "original" | "lighting" | "outline" | "combined";
type Pose = { id:string; purpose:string; target:[number,number,number]; radius:number; fovDegrees:number; azimuth:number; elevation:number };
type Sidecar = { mask:{indices:number[];handRows:number;bodyRowsWithoutNormals:number}; normals:{xyz:number[][];lightingReliability:number[]}; sourcePly:{sha256:string}; sourceSurface:{sha256:string;drawnAtRuntime:boolean} };
type Input = { ply:string; sha256:string; vertices:number; sidecar:Sidecar; palette:{shadow:number[];mid:number[];accent:number[]}; defaults:{azimuth:number;elevation:number;amount:number} };
declare global { interface Window {
  __gsIllustrationInput: Input;
  __gsInspectProtocol:{poses:Pose[]};
  __gsInspect:{ready:boolean;setPose:(id:string)=>void;setVariant:(value:string)=>void;setMode:(mode:Mode)=>Promise<void>;setLight:(value:Partial<{azimuth:number;elevation:number;amount:number}>)=>Promise<void>;setOutlineStrength:(value:number)=>Promise<void>;captureFrame:()=>Promise<unknown>;snapshot:()=>any};
} }

const input=window.__gsIllustrationInput, protocol=window.__gsInspectProtocol;
const canvas=document.querySelector<HTMLCanvasElement>("#canvas")!, status=document.querySelector<HTMLElement>("#status")!, label=document.querySelector<HTMLElement>("#label")!;
const engine=new Engine(canvas,true,{preserveDrawingBuffer:true,stencil:false,premultipliedAlpha:false});
const scene=new Scene(engine); scene.useRightHandedSystem=true;
const beige=new Color4(0.84,0.82,0.77,1), transparent=new Color4(0,0,0,0); scene.clearColor=beige;
const camera=new FreeCamera("fixed-inspection-camera",Vector3.Zero(),scene); camera.minZ=.01; camera.speed=.04; camera.inertia=0; camera.attachControl(canvas,true);
let mesh:GaussianSplattingMesh, immutable:ArrayBuffer, mode:Mode="combined", active:Pose|null=null, error:string|null=null;
let poseGeneration=0, appearanceGeneration=0, appearanceSettledGeneration=0, updateDataCount=0, alphaUsable=false, pendingTimer:number|undefined;
let invariantChecks=0,lastChangedRgbBytes=0;
let light={...input.defaults};
let outlineStrength=1;
const handMask=new Uint8Array(input.vertices);for(const row of input.sidecar.mask.indices)handMask[row]=1;
const radians=(v:number)=>v*Math.PI/180;
const expected=(p:Pose)=>{const a=radians(p.azimuth),e=radians(p.elevation),t=p.target;return [t[0]+p.radius*Math.cos(e)*Math.sin(a),t[1]+p.radius*Math.sin(e),t[2]+p.radius*Math.cos(e)*Math.cos(a)];};
const waitFrames=(count=1)=>new Promise<void>(resolve=>{let n=0;const observer=scene.onAfterRenderObservable.add(()=>{if(++n>=count){scene.onAfterRenderObservable.remove(observer);resolve();}});});

Effect.ShadersStore["illustratedOutlineFragmentShader"]=`
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 texelSize;
uniform vec2 lightScreen;
uniform float strength;
vec4 sampleAt(vec2 d){return texture2D(textureSampler,vUV+d*texelSize);}
void main(){
  vec4 c=sampleAt(vec2(0.0)); vec4 best=c; vec2 bestD=vec2(0.0); float maxA=c.a;
  vec2 ds[8]; ds[0]=vec2(1.,0.);ds[1]=vec2(-1.,0.);ds[2]=vec2(0.,1.);ds[3]=vec2(0.,-1.);
  ds[4]=vec2(1.,1.);ds[5]=vec2(-1.,1.);ds[6]=vec2(1.,-1.);ds[7]=vec2(-1.,-1.);
  for(int i=0;i<8;i++){vec4 n=sampleAt(ds[i]*1.35);if(n.a>maxA){maxA=n.a;best=n;bestD=ds[i];}}
  vec3 bg=vec3(.84,.82,.77); vec3 base=clamp(c.rgb+bg*(1.0-c.a),0.0,1.0);
  float exterior=max(0.0,maxA-c.a)*smoothstep(.02,.18,maxA);
  float lit=.5+.5*dot(normalize(-bestD+vec2(.0001)),normalize(lightScreen+vec2(.0001)));
  float sideWeight=mix(1.0,.48,lit);
  vec3 neighbor=clamp(best.rgb/max(best.a,.001),0.0,1.0);
  float lum=dot(neighbor,vec3(.299,.587,.114));
  float bakedInkSuppression=mix(.30,1.0,smoothstep(.18,.42,lum));
  vec3 neighborWarm=vec3(neighbor.r*.30+.12,neighbor.g*.18+.035,neighbor.b*.22+.045);
  vec3 ink=mix(vec3(.25,.075,.085),neighborWarm,.58);
  float ring=clamp(exterior*3.8*strength*sideWeight*bakedInkSuppression,0.0,.92);
  gl_FragColor=vec4(mix(base,ink,ring),1.0);
}`;
const outline=new PostProcess("warm exterior contour","illustratedOutline",["texelSize","lightScreen","strength"],null,1,camera,Texture.BILINEAR_SAMPLINGMODE,engine,false);
const defaultFramebufferSamples=(engine as any)._gl.getParameter((engine as any)._gl.SAMPLES) as number;outline.samples=Math.max(1,defaultFramebufferSamples);
let outlineAttached=true;
function setOutlineEnabled(enabled:boolean){if(enabled&&!outlineAttached){camera.attachPostProcess(outline);outlineAttached=true;}else if(!enabled&&outlineAttached){camera.detachPostProcess(outline);outlineAttached=false;}}
setOutlineEnabled(false);
outline.onApply=(effect)=>{const world=Vector3.FromArray(lightDirection()),right=camera.getDirection(Vector3.Right()),up=camera.getDirection(Vector3.Up());effect.setFloat2("texelSize",1/engine.getRenderWidth(),1/engine.getRenderHeight());effect.setFloat2("lightScreen",Vector3.Dot(world,right),Vector3.Dot(world,up));effect.setFloat("strength",outlineStrength);};

function setPose(id:string){
  const p=protocol.poses.find(x=>x.id===id);if(!p)throw new Error(`Unknown pose ${id}`);poseGeneration++;active=p;
  const point=expected(p),direction=new Vector3(p.target[0]-point[0],p.target[1]-point[1],p.target[2]-point[2]);
  camera.position.set(point[0],point[1],point[2]);camera.fov=radians(p.fovDegrees);camera.upVector.copyFrom(Math.abs(Vector3.Dot(direction.normalize(),Vector3.Up()))>.98?Vector3.Forward():Vector3.Up());camera.setTarget(new Vector3(...p.target));camera.getViewMatrix();
  label.textContent=`${p.id} — ${p.purpose}`;document.querySelectorAll<HTMLButtonElement>("[data-pose]").forEach(b=>b.classList.toggle("active",b.dataset.pose===id));
}
function lightDirection(){const a=radians(light.azimuth),e=radians(light.elevation);return [Math.cos(e)*Math.sin(a),Math.sin(e),Math.cos(e)*Math.cos(a)];}
function shadeBuffer(){
  const out=immutable.slice(0),bytes=new Uint8Array(out),dir=lightDirection(),p=input.palette;
  input.sidecar.mask.indices.forEach((row,k)=>{const n=input.sidecar.normals.xyz[k],d=Math.max(-1,Math.min(1,n[0]*dir[0]+n[1]*dir[1]+n[2]*dir[2]));const x=Math.max(0,Math.min(1,(d+.55)/1.27)),t=x*x*(3-2*x),hi=Math.max(0,Math.min(1,(d-.72)/.23));const h=hi*hi*(3-2*hi)*.20,reliability=.20+.80*input.sidecar.normals.lightingReliability[k],amount=light.amount*reliability;for(let c=0;c<3;c++){const source=new Uint8Array(immutable)[row*32+24+c],broad=p.shadow[c]*(1-t)+source*t;const illustrated=broad*(1-h)+p.accent[c]*h;bytes[row*32+24+c]=Math.round(source*(1-amount)+illustrated*amount);}});
  return out;
}
function validateBuffer(buffer:ArrayBuffer,lighting:boolean){const a=new Uint8Array(immutable),b=new Uint8Array(buffer);let changed=0;for(let i=0;i<a.length;i++){if(a[i]===b[i])continue;const row=Math.floor(i/32),offset=i%32;if(!lighting||!handMask[row]||offset<24||offset>26)throw new Error(`Immutable GS byte changed at row ${row}, offset ${offset}`);changed++;}if(!lighting&&changed!==0)throw new Error("Original buffer was not restored exactly");lastChangedRgbBytes=changed;invariantChecks++;}
async function applyAppearance(nextMode=mode){
  if(!mesh)return;appearanceGeneration++;const requested=appearanceGeneration;mode=nextMode;const lighting=mode==="lighting"||mode==="combined",edges=mode==="outline"||mode==="combined";
  const buffer=lighting?shadeBuffer():immutable.slice(0);validateBuffer(buffer,lighting);mesh.updateData(buffer,undefined,{flipY:false});updateDataCount++;
  (mesh.material as any).alphaMode=edges?Constants.ALPHA_LAYER_ACCUMULATE:Constants.ALPHA_COMBINE;setOutlineEnabled(edges);scene.clearColor=edges?transparent:beige;await waitFrames(2);if(requested!==appearanceGeneration)return;appearanceSettledGeneration=requested;
  document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach(b=>b.classList.toggle("active",b.dataset.mode===mode));
  (document.querySelector<HTMLInputElement>("#azimuth")!).value=String(light.azimuth);(document.querySelector<HTMLInputElement>("#elevation")!).value=String(light.elevation);(document.querySelector<HTMLInputElement>("#amount")!).value=String(light.amount);
}
async function setMode(next:Mode){if(!["original","lighting","outline","combined"].includes(next))throw new Error(`Unknown mode ${next}`);if(pendingTimer){clearTimeout(pendingTimer);pendingTimer=undefined;}await applyAppearance(next);}
async function setLight(next:Partial<typeof light>){if(pendingTimer){clearTimeout(pendingTimer);pendingTimer=undefined;}light={...light,...next};light.azimuth=Math.max(-180,Math.min(180,light.azimuth));light.elevation=Math.max(-80,Math.min(80,light.elevation));light.amount=Math.max(0,Math.min(1,light.amount));await applyAppearance(mode);}
async function setOutlineStrength(value:number){outlineStrength=Math.max(0,Math.min(1,value));appearanceGeneration++;const requested=appearanceGeneration;await waitFrames(2);if(requested!==appearanceGeneration)return;appearanceSettledGeneration=requested;}
function scheduleLight(){if(pendingTimer)clearTimeout(pendingTimer);pendingTimer=window.setTimeout(()=>{pendingTimer=undefined;void setLight({azimuth:Number((document.querySelector<HTMLInputElement>("#azimuth")!).value),elevation:Number((document.querySelector<HTMLInputElement>("#elevation")!).value),amount:Number((document.querySelector<HTMLInputElement>("#amount")!).value)}).catch(cause=>{error=String(cause);status.textContent=`Renderer error: ${error}`;});},90);}
async function probeAlpha(){(mesh.material as any).alphaMode=Constants.ALPHA_LAYER_ACCUMULATE;setOutlineEnabled(false);scene.clearColor=transparent;await waitFrames(3);const gl=(engine as any)._gl as WebGLRenderingContext;gl.finish();const w=engine.getRenderWidth(),h=engine.getRenderHeight(),pixels=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);let min=255,max=0;for(let i=3;i<pixels.length;i+=4){min=Math.min(min,pixels[i]);max=Math.max(max,pixels[i]);}alphaUsable=min===0&&max>0;if(!alphaUsable)throw new Error(`Scene alpha unavailable (min=${min}, max=${max})`);}
function snapshot(){camera.getViewMatrix();const actual=camera.globalPosition.asArray(),wanted=active?expected(active):null,maxPositionError=wanted?Math.max(...actual.map((v,i)=>Math.abs(v-wanted[i]))):null,direction=active?new Vector3(active.target[0]-actual[0],active.target[1]-actual[1],active.target[2]-actual[2]).normalize():null;return{ready:window.__gsInspect.ready,mode,light:{...light,direction:lightDirection()},pose:active,poseGeneration,appearance:{generation:appearanceGeneration,settledGeneration:appearanceSettledGeneration,updateDataCount,pendingDebounce:pendingTimer!==undefined,alphaUsable,alphaMode:(mesh.material as any)?.alphaMode,outlineStrength,compositorSamples:outline.samples,defaultFramebufferSamples,handRows:input.sidecar.mask.handRows,bodyRowsUnchanged:input.sidecar.mask.bodyRowsWithoutNormals,sourceSurfaceDrawn:false,invariantChecks,lastChangedRgbBytes,geometryAlphaInvariant:true},camera:{actual,expected:wanted,target:active?.target??null,fovDegrees:camera.fov*180/Math.PI,up:camera.upVector.asArray(),maxPositionError,forwardDotTarget:direction?Vector3.Dot(camera.getForwardRay().direction.normalize(),direction):null},error};}

window.__gsInspect={ready:false,setPose,setVariant(value:string){if(value!=="candidate"&&value!=="baseline")throw new Error(`Unavailable variant ${value}`);},setMode,setLight,setOutlineStrength,async captureFrame(){
  if(pendingTimer!==undefined||appearanceSettledGeneration!==appearanceGeneration)throw new Error("Appearance update is not settled");const pg=poseGeneration,ag=appearanceGeneration,selectedMode=mode;
  const internal=mesh as any;if(internal._gpuMode)throw new Error("Expected pinned CPU-worker Gaussian sort path");let frames=0;
  const waitFor=(check:()=>boolean)=>new Promise<void>((resolve,reject)=>{const observer=scene.onAfterRenderObservable.add(()=>{frames++;if(pg!==poseGeneration||ag!==appearanceGeneration||selectedMode!==mode){scene.onAfterRenderObservable.remove(observer);reject(new Error("Pose or appearance changed during capture"));return;}try{if(check()){scene.onAfterRenderObservable.remove(observer);resolve();return;}}catch(e){scene.onAfterRenderObservable.remove(observer);reject(e);return;}if(frames>360){scene.onAfterRenderObservable.remove(observer);reject(new Error("Current-camera sort proof timed out"));}});});
  await waitFor(()=>internal._canPostToWorker===true);camera.getViewMatrix();const info=internal._cameraViewInfos.get(camera.uniqueId);if(!info)throw new Error("Current-camera sort record missing");const before=info.sortRequestId;internal._postToWorker(true);const requested=info.sortRequestId;if(!(requested>before))throw new Error("Final-pose sort was not submitted");const requestedPosition=info.sortCameraPosition.asArray();if(Math.max(...requestedPosition.map((v:number,i:number)=>Math.abs(v-camera.globalPosition.asArray()[i])))>=.0001)throw new Error("Sort request uses a different camera position");
  await waitFor(()=>info.splatIndexBufferSet&&info.sortAppliedId===requested&&info.sortRequestId===requested&&internal._canPostToWorker&&!internal._sortIsDirty&&!internal._forcedSortPending);await waitFor(()=>true);if(pg!==poseGeneration||ag!==appearanceGeneration||appearanceSettledGeneration!==ag)throw new Error("State changed before readback");const gl=(engine as any)._gl as WebGLRenderingContext;if(!gl?.finish)throw new Error("WebGL finish unavailable");gl.finish();return{generation:pg,appearanceGeneration:ag,appearanceUpdateCount:updateDataCount,mode:selectedMode,afterRenderFrames:frames,perCameraSortProven:true,cameraId:camera.uniqueId,sortRequestBefore:before,sortRequestedId:requested,sortAppliedId:info.sortAppliedId,sortRequestedPosition:requestedPosition,depthSortSettled:true,gpuComplete:true,snapshot:snapshot()};
},snapshot};

document.querySelectorAll<HTMLButtonElement>("[data-pose]").forEach(b=>b.addEventListener("click",()=>setPose(b.dataset.pose!)));
document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach(b=>b.addEventListener("click",()=>void setMode(b.dataset.mode as Mode).catch(cause=>{error=String(cause);status.textContent=`Renderer error: ${error}`;})));
for(const id of ["azimuth","elevation","amount"])document.querySelector(`#${id}`)?.addEventListener("input",scheduleLight);
engine.runRenderLoop(()=>scene.render());addEventListener("resize",()=>engine.resize());
void(async()=>{try{const ply=Uint8Array.from(atob(input.ply),c=>c.charCodeAt(0));immutable=await GaussianSplattingMesh.ConvertPLYToSplatAsync(ply.buffer);if(immutable.byteLength!==input.vertices*32)throw new Error("Unexpected immutable splat stride");mesh=new GaussianSplattingMesh("M010 immutable geometry",null,scene,true);mesh.updateData(immutable.slice(0),undefined,{flipY:false});updateDataCount++;setPose("body_az000");await scene.whenReadyAsync();await probeAlpha();await applyAppearance("combined");window.__gsInspect.ready=true;status.textContent="Ready — hand lighting only; body appearance is baked";}catch(cause){error=String(cause);status.textContent=`Renderer error: ${error}`;console.error(cause);}})();
