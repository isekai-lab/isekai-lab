import {
  ArcRotateCamera, Color3, Color4, DirectionalLight, DynamicTexture, Engine, HemisphericLight, Mesh, MeshBuilder,
  PointLight, Scene, ShadowGenerator, StandardMaterial, Texture, Vector3, VertexBuffer, VertexData,
} from "@babylonjs/core";
import caveFloorAlbedoUrl from "./assets/cave-floor-albedo-v1.png";
import slateAlbedoUrl from "./assets/slate-albedo-v1.png";
import wornStepStoneAlbedoUrl from "./assets/worn-step-stone-albedo-v1.png";

export type CaveLayout = "alcove" | "arch" | "bend";
export type CaveDetail = "blockout" | "final";
export interface CaveStudyMetadata {
  layout: CaveLayout; detail: CaveDetail; static: boolean; mapId: "cave";
  camera: { alpha: number; beta: number; radius: number; target: [number, number, number]; ortho: [number, number, number, number] };
  framing: string; source: "original-procedural-meshes";
}

const layouts = new Set<CaveLayout>(["alcove", "arch", "bend"]);
const color = (hex: string) => Color3.FromHexString(hex);
function material(scene: Scene, name: string, hex: string, roughness = .92) {
  const result = new StandardMaterial(name, scene); result.diffuseColor = color(hex);
  result.specularColor = Color3.Black(); result.roughness = roughness; return result;
}
function vertexMaterial(scene: Scene, name: string, emissive = "#000000") {
  const result = material(scene, name, "#ffffff"); result.emissiveColor = color(emissive); return result;
}
function paintedTexture(scene: Scene, name: string, family: "rock" | "ground" | "wood", seed: number) {
  const size = family === "wood" ? { width: 128, height: 64 } : { width: 128, height: 128 };
  const texture = new DynamicTexture(name, size, scene, false, Texture.NEAREST_SAMPLINGMODE), context = texture.getContext();
  const palette = family === "rock" ? ["#a3a8a7", "#929a9a", "#b2b3ae"] : family === "ground" ? ["#9ca1a0", "#8f9796", "#a7aaa5"] : ["#a89a8b", "#938274", "#b4a393"];
  context.fillStyle = palette[0]; context.fillRect(0, 0, size.width, size.height);
  let state = seed >>> 0; const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
  if (family === "wood") {
    context.lineWidth = 2; context.strokeStyle = palette[1];
    for (let i = 0; i < 5; i += 1) { const y = 8 + random() * 48; context.beginPath(); context.moveTo(-8, y); context.lineTo(28, y + random() * 5 - 2); context.lineTo(72, y - random() * 4); context.lineTo(136, y + random() * 4 - 2); context.stroke(); }
    context.strokeStyle = "#716258"; context.lineWidth = 1; const knotX = 38 + random() * 46, knotY = 20 + random() * 24; context.beginPath(); context.moveTo(knotX - 8, knotY); context.lineTo(knotX, knotY - 3); context.lineTo(knotX + 8, knotY); context.lineTo(knotX, knotY + 3); context.closePath(); context.stroke();
  } else {
    for (let i = 0; i < (family === "rock" ? 8 : 5); i += 1) { context.fillStyle = palette[1 + (i % 2)]; const x = random() * 118, y = random() * 118, w = 13 + random() * 31, h = 5 + random() * 17; context.beginPath(); context.moveTo(x, y); context.lineTo(x + w, y + random() * 5); context.lineTo(x + w * .72, y + h); context.lineTo(x - w * .12, y + h * .62); context.closePath(); context.fill(); }
    context.strokeStyle = family === "rock" ? "#687173" : "#747d7d"; context.lineWidth = 1;
    for (let i = 0; i < (family === "rock" ? 3 : 2); i += 1) { const x = 12 + random() * 102, y = 10 + random() * 94; context.beginPath(); context.moveTo(x, y); context.lineTo(x + random() * 12 - 6, y + 8 + random() * 10); context.lineTo(x + random() * 20 - 10, y + 18 + random() * 16); if (i === 1) context.lineTo(x + random() * 24 - 12, y + 32 + random() * 12); context.stroke(); }
    context.fillStyle = "#c0c1ba"; for (let i = 0; i < 10; i += 1) context.fillRect(Math.floor(random() * 126), Math.floor(random() * 126), 1 + (i % 3 === 0 ? 1 : 0), 1);
  }
  texture.wrapU = Texture.WRAP_ADDRESSMODE; texture.wrapV = Texture.WRAP_ADDRESSMODE; texture.update(false); return texture;
}
function box(scene: Scene, name: string, position: Vector3, size: Vector3, mat: StandardMaterial) {
  const mesh = MeshBuilder.CreateBox(name, { width: size.x, height: size.y, depth: size.z }, scene);
  mesh.position.copyFrom(position); mesh.material = mat; return mesh;
}

/** A low-poly mass authored as ledged rings, with split vertices and broad, flat strata faces. */
function stratifiedRock(scene: Scene, name: string, position: Vector3, rings: Array<[number, number, number, number]>, shades: string[], sides = 7, yaw = 0, texture?: Texture) {
  const vertices: number[] = [], indices: number[] = [], normals: number[] = [], colors: number[] = [], uvs: number[] = [];
  const push = (point: Vector3, shade: Color3, u: number, v: number) => { vertices.push(point.x, point.y, point.z); colors.push(shade.r, shade.g, shade.b, 1); uvs.push(u, v); return vertices.length / 3 - 1; };
  for (let ring = 0; ring < rings.length - 1; ring += 1) {
    const [y0, rx0, rz0, turn0] = rings[ring], [y1, rx1, rz1, turn1] = rings[ring + 1];
    for (let side = 0; side < sides; side += 1) {
      const a0 = turn0 + yaw + side * Math.PI * 2 / sides, a1 = turn0 + yaw + (side + 1) * Math.PI * 2 / sides;
      const b0 = turn1 + yaw + side * Math.PI * 2 / sides, b1 = turn1 + yaw + (side + 1) * Math.PI * 2 / sides;
      const shade = color(shades[(side + ring * 2) % shades.length]), start = vertices.length / 3;
      const u0 = side * .3, u1 = (side + 1) * .3;
      push(new Vector3(Math.cos(a0) * rx0, y0, Math.sin(a0) * rz0), shade, u0, y0 * .3);
      push(new Vector3(Math.cos(a1) * rx0, y0, Math.sin(a1) * rz0), shade, u1, y0 * .3);
      push(new Vector3(Math.cos(b1) * rx1, y1, Math.sin(b1) * rz1), shade, u1, y1 * .3);
      push(new Vector3(Math.cos(b0) * rx1, y1, Math.sin(b0) * rz1), shade, u0, y1 * .3);
      indices.push(start, start + 2, start + 1, start, start + 3, start + 2);
    }
  }
  for (const [ring, reverse] of [[rings[0], false], [rings[rings.length - 1], true]] as const) {
    const [y, rx, rz, turn] = ring, shade = color(shades[reverse ? shades.length - 1 : 0]);
    for (let side = 1; side < sides - 1; side += 1) {
      const ids = [0, side, side + 1].map((index) => { const point = new Vector3(Math.cos(turn + yaw + index * Math.PI * 2 / sides) * rx, y, Math.sin(turn + yaw + index * Math.PI * 2 / sides) * rz); return push(point, shade, point.x * .3, point.z * .3); });
      indices.push(...(reverse ? [ids[0], ids[2], ids[1]] : ids));
    }
  }
  VertexData.ComputeNormals(vertices, indices, normals);
  const data = new VertexData(); data.positions = vertices; data.indices = indices; data.normals = normals; data.colors = colors; data.uvs = uvs;
  const mesh = new Mesh(name, scene); data.applyToMesh(mesh); mesh.position.copyFrom(position);
  const faceMaterial = vertexMaterial(scene, `${name}-planes`); if (texture) faceMaterial.diffuseTexture = texture;
  // The authored ring winding is shared by steep sides and horizontal caps; render both orientations so
  // the oblique game camera always sees a closed mass rather than a hollow shell.
  faceMaterial.backFaceCulling = false; faceMaterial.twoSidedLighting = true;
  mesh.material = faceMaterial; mesh.useVertexColors = true; return mesh;
}

function surfaceStrip(scene: Scene, name: string, first: Vector3[], second: Vector3[], mat: StandardMaterial) {
  const mesh = MeshBuilder.CreateRibbon(name, { pathArray: [first, second], closeArray: false, closePath: false, sideOrientation: Mesh.DOUBLESIDE }, scene);
  mesh.material = mat; return mesh;
}
function assignWorldDistanceFloorUvs(mesh: Mesh, tileSize = 4) {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  if (!positions) throw new Error(`${mesh.name} is missing positions`);
  const uvs: number[] = [];
  for (let index = 0; index < positions.length; index += 3) uvs.push(positions[index] / tileSize, positions[index + 2] / tileSize);
  mesh.setVerticesData(VertexBuffer.UVKind, uvs);
}
function assignWorldDistanceStoneBoxUvs(mesh: Mesh, tileSize = 1.35) {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind), normals = mesh.getVerticesData(VertexBuffer.NormalKind);
  if (!positions || !normals) throw new Error(`${mesh.name} is missing positions or normals`);
  const world = mesh.computeWorldMatrix(true), localPosition = Vector3.Zero(), worldPosition = Vector3.Zero(), worldNormal = Vector3.Zero(), uvs: number[] = [];
  for (let index = 0; index < positions.length; index += 3) {
    localPosition.set(positions[index], positions[index + 1], positions[index + 2]);
    Vector3.TransformCoordinatesToRef(localPosition, world, worldPosition);
    worldNormal.set(normals[index], normals[index + 1], normals[index + 2]); Vector3.TransformNormalToRef(worldNormal, world, worldNormal);
    if (Math.abs(worldNormal.y) >= Math.abs(worldNormal.x) && Math.abs(worldNormal.y) >= Math.abs(worldNormal.z)) uvs.push(worldPosition.x / tileSize, worldPosition.z / tileSize);
    else if (Math.abs(worldNormal.x) >= Math.abs(worldNormal.z)) uvs.push(worldPosition.z / tileSize, worldPosition.y / tileSize);
    else uvs.push(worldPosition.x / tileSize, worldPosition.y / tileSize);
  }
  mesh.setVerticesData(VertexBuffer.UVKind, uvs);
}
function buildRiverAndFloor(scene: Scene, ground: StandardMaterial, bank: StandardMaterial, water: StandardMaterial) {
  const xs = [-10, -7.5, -5, -2.5, 0, 2.5, 5, 7.5, 10];
  const frontZ = [-.58, -.7, -.57, -.76, -.66, -.54, -.73, -.59, -.68], backZ = [.68, .55, .73, .59, .7, .57, .76, .62, .7];
  const front = xs.map((x, i) => new Vector3(x, 0, frontZ[i])), back = xs.map((x, i) => new Vector3(x, 0, backZ[i]));
  const frontFloor = surfaceStrip(scene, "approach-floor", xs.map((x) => new Vector3(x, 0, -8.5)), front, ground);
  const backFloor = surfaceStrip(scene, "shrine-side-floor", back, xs.map((x) => new Vector3(x, 0, 10)), ground);
  assignWorldDistanceFloorUvs(frontFloor); assignWorldDistanceFloorUvs(backFloor);
  const loweredFront = front.map((p) => new Vector3(p.x, -.3, p.z)), loweredBack = back.map((p) => new Vector3(p.x, -.3, p.z));
  const river = surfaceStrip(scene, "recessed-dark-stream", loweredFront, loweredBack, water);
  const faceA = surfaceStrip(scene, "irregular-front-bank", front, loweredFront, bank), faceB = surfaceStrip(scene, "irregular-back-bank", back, loweredBack, bank);
  for (const mesh of [frontFloor, backFloor, river, faceA, faceB]) mesh.receiveShadows = true;
  const glintMat = material(scene, "water-glint", "#3b8592");
  for (const [x, z, width] of [[-3.9, -.03, 1.2], [1.65, .07, .82], [4.55, -.02, 1.05]] as const) {
    const glint = box(scene, "restrained-water-glint", new Vector3(x, -.285, z), new Vector3(width, .012, .035), glintMat); glint.rotation.y = x * .015;
  }
  return [frontFloor, backFloor];
}

function buildBridge(scene: Scene, deck: StandardMaterial, timber: StandardMaterial, metal: StandardMaterial) {
  for (let i = 0; i < 9; i += 1) {
    const plank = box(scene, `weathered-bridge-plank-${i}`, new Vector3(-.3, .38 + (i % 3 === 1 ? .012 : 0), -2.18 + i * .37), new Vector3(1.22 - (i % 4 === 0 ? .07 : 0), .12, .32), deck);
    plank.rotation.y = i % 2 ? .014 : -.018;
  }
  for (const x of [-.72, .12]) box(scene, "bridge-underbeam", new Vector3(x, .26, -.7), new Vector3(.13, .15, 3.35), timber);
  for (const side of [-.86, .26]) {
    for (const z of [-1.95, -.75, .48]) box(scene, "bridge-rail-post", new Vector3(side, .76, z), new Vector3(.105, .82, .105), timber);
    box(scene, "bridge-handrail", new Vector3(side, 1.05, -.72), new Vector3(.1, .1, 2.98), timber).rotation.x = -.012;
  }
  box(scene, "lantern-bracket", new Vector3(.26, 1.22, -1.22), new Vector3(.08, .35, .08), metal);
  box(scene, "lantern-cap", new Vector3(.26, 1.39, -1.22), new Vector3(.22, .07, .22), metal).rotation.y = .18;
  const glass = material(scene, "lantern-amber-glass", "#d88a3d"); glass.emissiveColor = color("#b45c23");
  box(scene, "lantern-glass", new Vector3(.26, 1.29, -1.22), new Vector3(.17, .21, .17), glass);
  const lamp = new PointLight("small-lantern-light", new Vector3(.26, 1.34, -1.22), scene); lamp.diffuse = color("#f0a55a"); lamp.intensity = 2.25; lamp.range = 4.5;
}

function buildStairAndLanding(scene: Scene, tread: StandardMaterial, riser: StandardMaterial, rockTexture?: Texture) {
  for (let i = 0; i < 7; i += 1) {
    const x = -.3 + i * .19, z = 1.42 + i * .49, width = 1.47 - (i % 3 === 1 ? .08 : 0);
    const top = .26 + i * .18;
    const riserBox = box(scene, `worn-stair-riser-${i}`, new Vector3(x, top / 2, z), new Vector3(width, top, .55), riser);
    assignWorldDistanceStoneBoxUvs(riserBox);
    const step = box(scene, `worn-stair-tread-${i}`, new Vector3(x, .22 + i * .18, z - .015), new Vector3(width, .08, .6), tread); step.rotation.y = i % 2 ? .012 : -.009;
    assignWorldDistanceStoneBoxUvs(step);
  }
  stratifiedRock(scene, "landing-rock-support", new Vector3(.87, 0, 5.12), [[0, 1.65, 1.35, .06], [.38, 1.55, 1.28, .12], [.86, 1.36, 1.13, .08], [1.23, 1.22, 1.04, .14]], ["#b5c3c1", "#9eafb0", "#c0ccca", "#899ca0"], 7, 0, rockTexture);
  const landing = box(scene, "worn-shrine-landing", new Vector3(.86, 1.29, 5.08), new Vector3(2.35, .18, 1.48), tread);
  assignWorldDistanceStoneBoxUvs(landing);
}

function buildCrystal(scene: Scene) {
  const vertices: number[] = [], indices: number[] = [], normals: number[] = [], colors: number[] = [];
  const center = new Vector3(1.02, 1.38, 5.38), shades = ["#236e7b", "#3ea5af", "#72d5d8", "#1d5968", "#4fbac1"];
  const base = Array.from({ length: 5 }, (_, i) => new Vector3(center.x + Math.cos(.32 + i * Math.PI * 2 / 5) * .48, center.y, center.z + Math.sin(.32 + i * Math.PI * 2 / 5) * .42));
  const shoulder = base.map((p) => new Vector3(center.x + (p.x - center.x) * .72, center.y + 1.34, center.z + (p.z - center.z) * .72));
  const tip = new Vector3(center.x + .08, center.y + 2.15, center.z - .04);
  const pushFace = (points: Vector3[], shadeHex: string) => {
    const shade = color(shadeHex), start = vertices.length / 3;
    points.forEach((p) => { vertices.push(p.x, p.y, p.z); colors.push(shade.r, shade.g, shade.b, 1); });
    if (points.length === 4) indices.push(start, start + 1, start + 2, start, start + 2, start + 3); else indices.push(start, start + 1, start + 2);
  };
  for (let i = 0; i < 5; i += 1) { const next = (i + 1) % 5; pushFace([base[i], base[next], shoulder[next], shoulder[i]], shades[i]); pushFace([shoulder[i], shoulder[next], tip], shades[(i + 2) % shades.length]); }
  VertexData.ComputeNormals(vertices, indices, normals);
  const data = new VertexData(); data.positions = vertices; data.indices = indices; data.normals = normals; data.colors = colors;
  const crystal = new Mesh("single-cyan-crystal", scene); data.applyToMesh(crystal); crystal.material = vertexMaterial(scene, "crystal-facet-material", "#0b4955"); crystal.useVertexColors = true;
  const glow = new PointLight("mineral-cool-light", new Vector3(1.05, 2.45, 5.02), scene); glow.diffuse = color("#61d8df"); glow.intensity = 2.8; glow.range = 7.5;
}

function buildTraveler(scene: Scene) {
  const cloak = material(scene, "muted-russet-cloak", "#8c4d3b"), dark = material(scene, "traveler-shadow", "#3a2727");
  const body = MeshBuilder.CreateCylinder("small-cloaked-traveler", { height: .78, diameterTop: .27, diameterBottom: .54, tessellation: 6 }, scene); body.position.set(-.3, .47, -2.88); body.material = cloak;
  const hood = MeshBuilder.CreateSphere("traveler-hood", { diameter: .38, segments: 6 }, scene); hood.position.set(-.3, .89, -2.88); hood.scaling.set(1, .9, .88); hood.material = cloak;
  const face = MeshBuilder.CreateSphere("traveler-face-shadow", { diameter: .18, segments: 6 }, scene); face.position.set(-.3, .89, -3.045); face.material = dark;
}

function buildFinalAlcove(scene: Scene) {
  scene.clearColor = new Color4(.012, .026, .035, 1); scene.ambientColor = color("#101c22");
  scene.fogMode = Scene.FOGMODE_LINEAR; scene.fogColor = color("#0b171d"); scene.fogStart = 14; scene.fogEnd = 23;
  scene.imageProcessingConfiguration.exposure = 1.14; scene.imageProcessingConfiguration.contrast = 1.06;
  const rockTextureA = new Texture(slateAlbedoUrl, scene, false, false, Texture.NEAREST_SAMPLINGMODE);
  rockTextureA.name = "embedded-slate-albedo"; rockTextureA.wrapU = Texture.MIRROR_ADDRESSMODE; rockTextureA.wrapV = Texture.MIRROR_ADDRESSMODE;
  // A shared atlas keeps the standalone payload single-copy; ring turns and physical UVs provide the per-mass variation.
  const rockTextureB = rockTextureA, rockTextureC = rockTextureA;
  const groundTexture = new Texture(caveFloorAlbedoUrl, scene, false, false, Texture.NEAREST_SAMPLINGMODE);
  groundTexture.name = "embedded-cave-floor-albedo"; groundTexture.wrapU = Texture.MIRROR_ADDRESSMODE; groundTexture.wrapV = Texture.MIRROR_ADDRESSMODE;
  const stepStoneTexture = new Texture(wornStepStoneAlbedoUrl, scene, false, false, Texture.NEAREST_SAMPLINGMODE);
  stepStoneTexture.name = "embedded-worn-step-stone-albedo"; stepStoneTexture.wrapU = Texture.MIRROR_ADDRESSMODE; stepStoneTexture.wrapV = Texture.MIRROR_ADDRESSMODE;
  const woodTexture = paintedTexture(scene, "painted-wood-grain", "wood", 887);
  const ground = material(scene, "quiet-blue-slate-ground", "#a5b1aa"), bank = material(scene, "damp-bank-cut", "#1d3037");
  ground.diffuseTexture = groundTexture; groundTexture.uScale = 1; groundTexture.vScale = 1;
  const water = material(scene, "recessed-teal-water", "#123a46", .28); water.emissiveColor = color("#071b22");
  const tread = material(scene, "worn-stone-treads", "#aebec1"), riser = material(scene, "stair-shadow-stone", "#84999e");
  tread.diffuseTexture = stepStoneTexture; riser.diffuseTexture = stepStoneTexture; stepStoneTexture.uScale = 1; stepStoneTexture.vScale = 1;
  const floorMeshes = buildRiverAndFloor(scene, ground, bank, water);
  const plankMaterial = material(scene, "weathered-plank-faces", "#75513a"); plankMaterial.diffuseTexture = woodTexture; woodTexture.uScale = 1.5;
  buildBridge(scene, plankMaterial, material(scene, "aged-bridge-timber", "#352824"), material(scene, "blackened-lantern-iron", "#1c2324"));
  buildStairAndLanding(scene, tread, riser, rockTextureA); buildCrystal(scene); buildTraveler(scene);
  const deep = ["#899ca0", "#93a5a7", "#a2b1b1", "#8fa1a4", "#aab7b6"], mid = ["#b5c4c2", "#c2d0cf", "#a8b9b9", "#b9c7c5", "#9fb1b3"];
  // Wall families stay beyond the clear route corridor and expose authored ledges rather than sphere facets.
  stratifiedRock(scene, "left-middle-strata", new Vector3(-3.45, 0, 2.75), [[0, 1.65, 3.05, .1], [1.05, 1.82, 2.92, .16], [2.15, 1.58, 2.7, .08], [3.35, 1.34, 2.35, .19], [4.45, .92, 1.82, .12]], mid, 8, 0, rockTextureA);
  stratifiedRock(scene, "left-alcove-buttress", new Vector3(-2.78, .1, 5.78), [[0, 1, 1.1, .03], [1.2, 1.15, 1.02, .12], [2.6, .95, .88, .04], [4.15, .62, .7, .16]], deep, 7, 0, rockTextureB);
  stratifiedRock(scene, "right-middle-strata", new Vector3(4.3, 0, 2.95), [[0, 1.5, 2.85, .14], [.95, 1.7, 2.72, .06], [2.05, 1.5, 2.42, .17], [3.15, 1.22, 2.1, .09], [4.25, .76, 1.55, .19]], mid, 8, 0, rockTextureB);
  stratifiedRock(scene, "right-alcove-buttress", new Vector3(3.78, .05, 5.8), [[0, 1.02, 1.14, .15], [1.25, 1.16, 1.02, .05], [2.65, .9, .88, .16], [4.05, .58, .66, .08]], deep, 7, 0, rockTextureC);
  stratifiedRock(scene, "far-alcove-wall", new Vector3(.55, -.15, 7.02), [[0, 4.25, 1.1, .02], [1.2, 4.35, 1.05, .08], [2.45, 4, .95, .01], [3.7, 3.7, .83, .09], [4.8, 3.2, .72, .03]], deep, 9, 0, rockTextureC);
  stratifiedRock(scene, "near-left-frame", new Vector3(-7.15, -.05, -2.55), [[0, 1.7, 1.8, .1], [.85, 1.9, 1.68, .18], [1.65, 1.38, 1.4, .08], [2.35, .75, .92, .2]], deep, 7, 0, rockTextureB);
  stratifiedRock(scene, "near-right-frame", new Vector3(7.25, -.05, -2.25), [[0, 1.7, 1.75, .15], [.78, 1.9, 1.62, .05], [1.5, 1.4, 1.32, .16], [2.2, .72, .86, .08]], deep, 7, 0, rockTextureA);
  for (const [name, x, y, z, w, shade] of [["left-ledged-seam", -2.08, 1.52, 3.55, 1.15, "#536368"], ["left-high-seam", -2.36, 3.02, 5.46, .86, "#45575c"], ["right-ledged-seam", 2.82, 1.34, 3.72, .92, "#4a5d61"], ["alcove-cap-seam", .55, 4.12, 6.42, 2.55, "#34494f"]] as const) {
    const seam = box(scene, name, new Vector3(x, y, z), new Vector3(w, .11, .32), material(scene, `${name}-material`, shade)); seam.rotation.z = x < 0 ? -.045 : .035;
  }
  const cleavage = material(scene, "floor-cleavage-shade", "#30444a");
  for (const [x, z, sx, sz] of [[-1.65, -3.45, .62, .24], [1.25, -2.62, .48, .19], [-2.2, 1.1, .7, .22], [2.5, 1.02, .52, .2]] as const) {
    const patch = box(scene, "subtle-floor-cleavage", new Vector3(x, .012, z), new Vector3(sx, .018, sz), cleavage); patch.rotation.y = x * .11;
  }
  const fill = new HemisphericLight("cool-cave-fill", new Vector3(-.25, 1, -.2), scene); fill.diffuse = color("#9ac0c8"); fill.groundColor = color("#18282e"); fill.intensity = .72;
  const key = new DirectionalLight("warm-grazing-key", new Vector3(-.35, -1, .48), scene); key.diffuse = color("#d6a77c"); key.intensity = 1.32;
  const shadows = new ShadowGenerator(1024, key); shadows.usePercentageCloserFiltering = true; shadows.bias = .0025;
  const floorIds = new Set(floorMeshes.map((mesh) => mesh.uniqueId));
  scene.meshes.forEach((mesh) => { mesh.receiveShadows = true; if (!floorIds.has(mesh.uniqueId)) shadows.addShadowCaster(mesh); });
}

// Retain cheap alternatives as blockout evidence; only the selected alcove gets the final authored pass.
function buildBlockout(scene: Scene, layout: CaveLayout) {
  scene.clearColor = new Color4(.018, .036, .055, 1);
  const mid = material(scene, "blockout-step", "#52616a"), wood = material(scene, "blockout-wood", "#7d5842");
  const floor = MeshBuilder.CreateGround("blockout-floor", { width: 13, height: 13 }, scene); floor.position.z = 1.5; floor.material = material(scene, "blockout-ground", "#263842");
  const offset = layout === "alcove" ? 0 : layout === "arch" ? -1.05 : -1.35;
  box(scene, "blockout-bridge", new Vector3(-.3 + offset, .36, -.7), new Vector3(1.25, .18, 2.85), wood);
  for (let i = 0; i < 7; i += 1) box(scene, `blockout-step-${i}`, new Vector3(-.3 + offset + i * .22, .16 + i * .19, 1.35 + i * .52), new Vector3(1.45, .3, .66), mid);
  box(scene, "blockout-landing", new Vector3(.85 + offset, 1.32, 5), new Vector3(2.5, .3, 1.8), mid);
  const crystal = MeshBuilder.CreateCylinder("blockout-crystal", { height: 2, diameterTop: .1, diameterBottom: .8, tessellation: 5 }, scene); crystal.position.set(1 + offset, 2.45, 5.35); crystal.material = material(scene, "blockout-cyan", "#38bdd0");
  buildTraveler(scene);
  stratifiedRock(scene, "blockout-left", new Vector3(-4.2, 0, 3), [[0, 1.7, 3, 0], [2.2, 1.5, 2.7, .1], [4.1, .9, 1.8, 0]], ["#243440", "#405362"], 7);
  stratifiedRock(scene, "blockout-right", new Vector3(4.5, 0, 3.2), [[0, 1.8, 3, .1], [2.3, 1.55, 2.7, 0], [4.2, .9, 1.7, .1]], ["#243440", "#405362"], 7);
  new HemisphericLight("blockout-fill", new Vector3(0, 1, 0), scene).intensity = .65;
}

function addScene(scene: Scene, layout: CaveLayout, detail: CaveDetail, portrait: boolean): CaveStudyMetadata {
  if (detail === "final" && layout === "alcove") buildFinalAlcove(scene); else buildBlockout(scene, layout);
  const alpha = portrait ? -1.49 : -1.34, beta = portrait ? 1.045 : 1.01;
  const target = portrait ? new Vector3(.3, 1.47, 1.55) : new Vector3(.05, 1.5, 1.62);
  return { layout, detail, static: new URLSearchParams(location.search).get("static") === "1", mapId: "cave",
    camera: { alpha, beta, radius: 15.4, target: [target.x, target.y, target.z], ortho: [0, 0, 0, 0] },
    framing: portrait ? "portrait route fit: traveler, full bridge, contiguous stair and complete crystal; side walls intentionally cropped" : "landscape cave crossing: foreground rock layers frame a clear bridge-stair route into the asymmetric crystal alcove",
    source: "original-procedural-meshes" };
}

export function startCaveStudy() {
  const query = new URLSearchParams(location.search), requested = query.get("layout") ?? "alcove";
  const layout: CaveLayout = layouts.has(requested as CaveLayout) ? requested as CaveLayout : "alcove";
  const detail: CaveDetail = query.get("detail") === "blockout" ? "blockout" : "final";
  const canvas = document.querySelector<HTMLCanvasElement>("#cave-study"); if (!canvas) throw new Error("#cave-study is required");
  const portrait = canvas.clientWidth / Math.max(canvas.clientHeight, 1) < .72;
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true }), scene = new Scene(engine);
  const metadata = addScene(scene, layout, detail, portrait), homeTarget = new Vector3(...metadata.camera.target);
  const camera = new ArcRotateCamera("cave-study-camera", metadata.camera.alpha, metadata.camera.beta, metadata.camera.radius, homeTarget, scene); camera.mode = ArcRotateCamera.ORTHOGRAPHIC_CAMERA;
  let zoom = 1;
  const fitFrame = () => {
    const aspect = Math.max(canvas.clientWidth / Math.max(canvas.clientHeight, 1), .1);
    const baseVertical = aspect < .72 ? Math.max(9.35, 4.2 / aspect) : 9.35, vertical = baseVertical * zoom;
    camera.orthoTop = vertical / 2; camera.orthoBottom = -vertical / 2; camera.orthoLeft = -(vertical * aspect) / 2; camera.orthoRight = (vertical * aspect) / 2;
    metadata.camera.alpha = camera.alpha; metadata.camera.beta = camera.beta; metadata.camera.radius = camera.radius;
    metadata.camera.target = [camera.target.x, camera.target.y, camera.target.z]; metadata.camera.ortho = [camera.orthoLeft, camera.orthoRight, camera.orthoBottom, camera.orthoTop];
  };
  fitFrame(); camera.lowerBetaLimit = .82; camera.upperBetaLimit = 1.3; camera.lowerRadiusLimit = 9; camera.upperRadiusLimit = 19; camera.attachControl(canvas, true);
  const reset = () => {
    zoom = 1; camera.inertialAlphaOffset = 0; camera.inertialBetaOffset = 0; camera.inertialRadiusOffset = 0; camera.inertialPanningX = 0; camera.inertialPanningY = 0;
    camera.alpha = portrait ? -1.49 : -1.34; camera.beta = portrait ? 1.045 : 1.01; camera.radius = 15.4; camera.target.copyFrom(homeTarget); fitFrame();
  };
  canvas.addEventListener("wheel", (event) => { event.preventDefault(); zoom = Math.min(1.45, Math.max(.68, zoom * (event.deltaY > 0 ? 1.08 : .92))); fitFrame(); }, { passive: false });
  document.querySelector("#reset-view")?.addEventListener("click", reset); window.addEventListener("resize", () => { engine.resize(); fitFrame(); });
  window.__caveStudyReady = false; window.__caveStudy = { ...metadata, reset }; engine.runRenderLoop(() => scene.render());
  scene.executeWhenReady(() => { fitFrame(); window.__caveStudyReady = true; document.documentElement.dataset.ready = "true"; });
}

declare global { interface Window { __caveStudyReady: boolean; __caveStudy: CaveStudyMetadata & { reset: () => void }; } }
