import { Color4, Engine, FreeCamera, GaussianSplattingMesh, Scene, Vector3 } from "@babylonjs/core";

type Input = { label: string; ply: string; vertices: number; sha256: string };
type Pose = { id: string; purpose: string; target: [number, number, number]; radius: number; fovDegrees: number; azimuth: number; elevation: number };
declare global { interface Window { __gsInspectInputs: { baseline: Input; candidate?: Input }; __gsInspectProtocol: { poses: Pose[] }; __gsInspect: { ready: boolean; setPose: (id: string) => void; setVariant: (value: "baseline" | "candidate") => void; captureFrame: () => Promise<unknown>; snapshot: () => unknown } } }

const canvas = document.querySelector<HTMLCanvasElement>("#canvas")!;
const status = document.querySelector<HTMLElement>("#status")!;
const label = document.querySelector<HTMLElement>("#label")!;
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: false });
const scene = new Scene(engine); scene.useRightHandedSystem = true; scene.clearColor = new Color4(0.84, 0.82, 0.77, 1);
const camera = new FreeCamera("fixed-inspection-camera", Vector3.Zero(), scene); camera.minZ = 0.01; camera.speed = 0.04; camera.inertia = 0; camera.attachControl(canvas, true);
const meshes: Partial<Record<"baseline" | "candidate", GaussianSplattingMesh>> = {};
let variant: "baseline" | "candidate" = "baseline", active: Pose | null = null, error: string | null = null, poseGeneration = 0;
const radians = (value: number) => value * Math.PI / 180;
function expected(pose: Pose) { const a = radians(pose.azimuth), e = radians(pose.elevation), t = pose.target; return [t[0] + pose.radius * Math.cos(e) * Math.sin(a), t[1] + pose.radius * Math.sin(e), t[2] + pose.radius * Math.cos(e) * Math.cos(a)]; }
function setPose(id: string) {
  const pose = window.__gsInspectProtocol.poses.find((value) => value.id === id); if (!pose) throw new Error(`Unknown pose ${id}`);
  poseGeneration++; active = pose; const point = expected(pose); const direction = new Vector3(pose.target[0] - point[0], pose.target[1] - point[1], pose.target[2] - point[2]);
  camera.position.set(point[0], point[1], point[2]); camera.fov = radians(pose.fovDegrees);
  // At exact poles a Y-up view basis is singular; use Z-up only there, then look at the frozen target.
  camera.upVector.copyFrom(Math.abs(Vector3.Dot(direction.normalize(), Vector3.Up())) > 0.98 ? Vector3.Forward() : Vector3.Up());
  camera.setTarget(new Vector3(...pose.target)); camera.getViewMatrix();
  label.textContent = `${pose.id}: ${pose.purpose}`;
}
function setVariant(next: "baseline" | "candidate") { if (!meshes[next]) throw new Error(`Unavailable variant ${next}`); variant = next; for (const key of ["baseline", "candidate"] as const) meshes[key]?.setEnabled(key === next); document.querySelectorAll<HTMLButtonElement>("[data-variant]").forEach((button) => button.classList.toggle("active", button.dataset.variant === next)); }
window.__gsInspect = { ready:false,setPose,setVariant,async captureFrame() {
  const generation=poseGeneration, selected=variant;
  const mesh=meshes[selected] as unknown as {
    _gpuMode?:boolean; _canPostToWorker:boolean; _sortIsDirty:boolean; _forcedSortPending:boolean;
    _cameraViewInfos:Map<number,{sortRequestId:number;sortAppliedId:number;splatIndexBufferSet:boolean;sortCameraPosition:Vector3}>;
    _postToWorker:(forced:boolean)=>void;
  };
  if(!mesh || mesh._gpuMode) throw new Error("Expected pinned CPU-worker Gaussian sort path");
  let frames=0;
  const waitFor=(check:()=>boolean)=>new Promise<void>((resolve,reject)=>{
    const observer=scene.onAfterRenderObservable.add(()=>{
      frames++;
      if(generation!==poseGeneration || selected!==variant){scene.onAfterRenderObservable.remove(observer);reject(new Error("Pose or variant changed during capture"));return;}
      try {if(check()){scene.onAfterRenderObservable.remove(observer);resolve();return;}}
      catch(error){scene.onAfterRenderObservable.remove(observer);reject(error);return;}
      if(frames>360){scene.onAfterRenderObservable.remove(observer);reject(new Error("Current-camera sort proof timed out"));}
    });
  });
  await waitFor(()=>mesh._canPostToWorker===true);
  camera.getViewMatrix();
  const info=mesh._cameraViewInfos.get(camera.uniqueId);
  if(!info) throw new Error("Current-camera sort record missing");
  const before=info.sortRequestId;
  mesh._postToWorker(true);
  const requested=info.sortRequestId;
  if(!(requested>before)) throw new Error("Final-pose sort was not submitted");
  const requestedPosition=info.sortCameraPosition.asArray();
  if(Math.max(...requestedPosition.map((v,i)=>Math.abs(v-camera.globalPosition.asArray()[i])))>=0.0001) throw new Error("Sort request uses a different camera position");
  await waitFor(()=>info.splatIndexBufferSet && info.sortAppliedId===requested && info.sortRequestId===requested && mesh._canPostToWorker && !mesh._sortIsDirty && !mesh._forcedSortPending);
  await waitFor(()=>true);
  if(info.sortAppliedId!==requested || info.sortRequestId!==requested) throw new Error("Sort changed before readback");
  const gl=(engine as unknown as {_gl?:{finish?:()=>void}})._gl;
  if(!gl?.finish) throw new Error("WebGL finish unavailable");
  gl.finish();
  return {generation,afterRenderFrames:frames,perCameraSortProven:true,cameraId:camera.uniqueId,sortRequestBefore:before,sortRequestedId:requested,sortAppliedId:info.sortAppliedId,sortRequestedPosition:requestedPosition,depthSortSettled:true,gpuComplete:true,snapshot:window.__gsInspect.snapshot()};
},snapshot(){camera.getViewMatrix();const actual=camera.globalPosition.asArray(),wanted=active?expected(active):null,maxPositionError=wanted?Math.max(...actual.map((v,i)=>Math.abs(v-wanted[i]))):null,direction=active?new Vector3(active.target[0]-actual[0],active.target[1]-actual[1],active.target[2]-actual[2]).normalize():null,forwardDotTarget=direction?Vector3.Dot(camera.getForwardRay().direction.normalize(),direction):null;return {ready:window.__gsInspect.ready,variant,pose:active,poseGeneration,camera:{actual,expected:wanted,target:active?.target??null,fovDegrees:camera.fov*180/Math.PI,up:camera.upVector.asArray(),maxPositionError,forwardDotTarget},error}}};
document.querySelectorAll<HTMLButtonElement>("[data-pose]").forEach((button) => button.addEventListener("click", () => setPose(button.dataset.pose!))); document.querySelectorAll<HTMLButtonElement>("[data-variant]").forEach((button) => button.addEventListener("click", () => setVariant(button.dataset.variant as "baseline" | "candidate")));
engine.runRenderLoop(() => scene.render()); addEventListener("resize", () => engine.resize());
void (async () => { try { for (const key of ["baseline", "candidate"] as const) { const input = window.__gsInspectInputs[key]; if (!input) continue; const mesh = new GaussianSplattingMesh(key, null, scene, true); mesh.setEnabled(false); meshes[key] = mesh; const bytes = Uint8Array.from(atob(input.ply), char => char.charCodeAt(0)); await mesh.loadDataAsync(await GaussianSplattingMesh.ConvertPLYToSplatAsync(bytes.buffer)); } setVariant("baseline"); setPose(window.__gsInspectProtocol.poses[0].id); await scene.whenReadyAsync(); window.__gsInspect.ready = true; status.textContent = "Ready — fixed diagnostic views"; } catch (cause) { error = String(cause); status.textContent = `Renderer error: ${error}`; console.error(cause); } })();
