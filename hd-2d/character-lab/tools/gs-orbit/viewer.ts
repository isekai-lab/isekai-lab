import { ArcRotateCamera, Color4, Engine, GaussianSplattingMesh, Scene, Vector3 } from "@babylonjs/core";

type Input = { label: string; ply: string; vertices: number; sha256: string };
type Pose = { id: string; azimuth: number; elevation: number; role: "source-reference" | "evaluation" | "new-reference-candidate" };

declare global {
  interface Window {
    __gsOrbitInputs: { baseline: Input; candidate?: Input };
    __gsOrbitProtocol: { radius: number; fovDegrees: number; poses: Pose[] };
    __gsOrbit: {
      ready: boolean;
      setPose: (id: string) => void;
      setAzimuthElevation: (azimuth: number, elevation: number) => void;
      setVariant: (variant: "baseline" | "candidate") => void;
      snapshot: () => unknown;
    };
  }
}

const canvas = document.querySelector<HTMLCanvasElement>("#canvas")!;
const status = document.querySelector<HTMLElement>("#status")!;
const azimuthInput = document.querySelector<HTMLInputElement>("#azimuth")!;
const elevationInput = document.querySelector<HTMLInputElement>("#elevation")!;
const readout = document.querySelector<HTMLElement>("#readout")!;
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: false });
const scene = new Scene(engine);
scene.useRightHandedSystem = true;
scene.clearColor = new Color4(0.84, 0.82, 0.77, 1);
const camera = new ArcRotateCamera("orbit-camera", 0, Math.PI / 2, window.__gsOrbitProtocol.radius, Vector3.Zero(), scene);
camera.fov = window.__gsOrbitProtocol.fovDegrees * Math.PI / 180;
camera.minZ = 0.01;
camera.lowerRadiusLimit = 1;
camera.upperRadiusLimit = 6;
camera.panningSensibility = 0;
camera.wheelDeltaPercentage = 0.01;
camera.attachControl(canvas, true);

const meshes: Partial<Record<"baseline" | "candidate", GaussianSplattingMesh>> = {};
let variant: "baseline" | "candidate" = "baseline";
let azimuth = 0;
let elevation = 0;
let error: string | null = null;
const toRadians = (degrees: number) => degrees * Math.PI / 180;
const normalAzimuth = (degrees: number) => ((degrees % 360) + 360) % 360;

function expectedPosition(a: number, e: number) {
  const radius = window.__gsOrbitProtocol.radius;
  const az = toRadians(a), el = toRadians(e);
  return [radius * Math.cos(el) * Math.sin(az), radius * Math.sin(el), radius * Math.cos(el) * Math.cos(az)];
}

function setCamera(a: number, e: number) {
  azimuth = normalAzimuth(a);
  elevation = Math.max(-80, Math.min(80, e));
  // Babylon ArcRotate's alpha zero is +X.  The frozen convention makes azimuth zero +Z,
  // so alpha=90°-azimuth; beta=90°-elevation gives positive elevation above the target.
  camera.alpha = Math.PI / 2 - toRadians(azimuth);
  camera.beta = Math.PI / 2 - toRadians(elevation);
  camera.radius = window.__gsOrbitProtocol.radius;
  camera.inertialAlphaOffset = 0;
  camera.inertialBetaOffset = 0;
  camera.inertialRadiusOffset = 0;
  azimuthInput.value = String(Math.round(azimuth));
  elevationInput.value = String(Math.round(elevation));
  readout.textContent = `az ${azimuth.toFixed(0)}° · el ${elevation.toFixed(0)}° · ${variant}`;
}

function setVariant(next: "baseline" | "candidate") {
  if (!meshes[next]) throw new Error(`Variant is unavailable: ${next}`);
  variant = next;
  for (const key of ["baseline", "candidate"] as const) meshes[key]?.setEnabled(key === variant);
  document.querySelectorAll<HTMLButtonElement>("[data-variant]").forEach((button) => button.classList.toggle("active", button.dataset.variant === variant));
  readout.textContent = `az ${azimuth.toFixed(0)}° · el ${elevation.toFixed(0)}° · ${variant}`;
}

const api: Window["__gsOrbit"] = window.__gsOrbit = {
  ready: false,
  setPose(id) {
    const pose = window.__gsOrbitProtocol.poses.find((entry) => entry.id === id);
    if (!pose) throw new Error(`Unknown fixed pose: ${id}`);
    setCamera(pose.azimuth, pose.elevation);
  },
  setAzimuthElevation(a, e) { setCamera(a, e); },
  setVariant,
  snapshot() {
    // Force ArcRotateCamera to recompute after a programmatic alpha/beta change before recording its real position.
    camera.getViewMatrix();
    const actual = camera.globalPosition.asArray();
    const expected = expectedPosition(azimuth, elevation);
    const maxPositionError = Math.max(...actual.map((value, index) => Math.abs(value - expected[index])));
    const fixedPose = window.__gsOrbitProtocol.poses.find((pose) => pose.azimuth === azimuth && pose.elevation === elevation)?.id ?? null;
    return { ready: api.ready, variant, azimuth, elevation, fixedPose, camera: { actual, expected, maxPositionError, target: [0, 0, 0], radius: camera.radius, fovDegrees: camera.fov * 180 / Math.PI }, error };
  },
};

azimuthInput.addEventListener("input", () => setCamera(Number(azimuthInput.value), elevation));
elevationInput.addEventListener("input", () => setCamera(azimuth, Number(elevationInput.value)));
document.querySelectorAll<HTMLButtonElement>("[data-pose]").forEach((button) => button.addEventListener("click", () => api.setPose(button.dataset.pose!)));
document.querySelectorAll<HTMLButtonElement>("[data-variant]").forEach((button) => button.addEventListener("click", () => setVariant(button.dataset.variant as "baseline" | "candidate")));
engine.runRenderLoop(() => scene.render());
addEventListener("resize", () => engine.resize());
setCamera(0, 0);

void (async () => {
  try {
    for (const key of ["baseline", "candidate"] as const) {
      const input = window.__gsOrbitInputs[key];
      if (!input) continue;
      const mesh = new GaussianSplattingMesh(key, null, scene, true);
      mesh.setEnabled(false);
      meshes[key] = mesh;
      const bytes = Uint8Array.from(atob(input.ply), (char) => char.charCodeAt(0));
      await mesh.loadDataAsync(await GaussianSplattingMesh.ConvertPLYToSplatAsync(bytes.buffer));
    }
    setVariant("baseline");
    await scene.whenReadyAsync();
    api.ready = true;
    status.textContent = `Ready: ${window.__gsOrbitInputs.baseline.vertices.toLocaleString()} splats`;
  } catch (cause) {
    error = String(cause);
    status.textContent = `Renderer error: ${error}`;
    console.error(cause);
  }
})();
