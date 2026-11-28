import type { CaveSurfaceRole, CaveVolumeLayer, CompiledMesh, MaterialId } from "./contracts.ts";

const MAX_SAMPLES = 2_000_000;
const MAX_CHAMBERS = 32, MAX_RIFTS = 16, MAX_RIFT_POINTS = 128;
const UV_DENSITY = 1.25;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const fail = (message: string): never => { throw new Error(`CaveVolume: ${message}`); };
type Vec3 = [number, number, number];
type SurfacePoint = { position: Vec3; normal: Vec3 };

const hash = (seed: number, x: number, y: number, z: number) => { let h = (seed | 0) ^ Math.imul(x, 374761393) ^ Math.imul(y, 1103515245) ^ Math.imul(z, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const smooth = (value: number) => value * value * (3 - 2 * value);
function noise3(seed: number, x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), tx = smooth(x - ix), ty = smooth(y - iy), tz = smooth(z - iz);
  const at = (dx: number, dy: number, dz: number) => hash(seed, ix + dx, iy + dy, iz + dz) * 2 - 1;
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return mix(mix(mix(at(0,0,0), at(1,0,0), tx), mix(at(0,1,0), at(1,1,0), tx), ty), mix(mix(at(0,0,1), at(1,0,1), tx), mix(at(0,1,1), at(1,1,1), tx), ty), tz);
}
const vector = (value: unknown): value is Vec3 => Array.isArray(value) && value.length === 3 && value.every(finite);

export function validateCaveVolume(layer: CaveVolumeLayer): void {
  if (!layer || layer.type !== "cave-volume") fail("type must be cave-volume");
  if (!layer.domain || !vector(layer.domain.min) || !vector(layer.domain.max) || layer.domain.min.some((value, axis) => value >= layer.domain.max[axis])) fail("domain must have finite increasing bounds");
  if (!finite(layer.voxelSize) || layer.voxelSize <= 0 || layer.voxelSize > 5) fail("voxelSize must be >0..5");
  if (!finite(layer.chunkSize) || layer.chunkSize < layer.voxelSize || layer.chunkSize > 100) fail("chunkSize must be between voxelSize and 100");
  const counts = layer.domain.max.map((value, axis) => Math.ceil((value - layer.domain.min[axis]) / layer.voxelSize) + 1);
  if (counts.reduce((product, value) => product * value, 1) > MAX_SAMPLES) fail(`sample count must not exceed ${MAX_SAMPLES}`);
  if (!Array.isArray(layer.chambers) || !Array.isArray(layer.rifts) || (!layer.chambers.length && !layer.rifts.length)) fail("at least one chamber or rift is required");
  if (layer.chambers.length > MAX_CHAMBERS || layer.rifts.length > MAX_RIFTS) fail(`features must not exceed ${MAX_CHAMBERS} chambers or ${MAX_RIFTS} rifts`);
  const ids = new Set<string>();
  for (const chamber of layer.chambers) {
    if (!chamber || typeof chamber.id !== "string" || !chamber.id || ids.has(chamber.id)) fail("feature ids must be unique non-empty strings"); ids.add(chamber.id);
    if (!vector(chamber.center) || !vector(chamber.halfSize) || chamber.halfSize.some(value => value <= 0) || !finite(chamber.roundness) || chamber.roundness < 0 || chamber.roundness > Math.min(...chamber.halfSize) || (chamber.yaw !== undefined && !finite(chamber.yaw))) fail(`chamber ${chamber.id} is invalid`);
  }
  for (const rift of layer.rifts) {
    if (!rift || typeof rift.id !== "string" || !rift.id || ids.has(rift.id)) fail("feature ids must be unique non-empty strings"); ids.add(rift.id);
    if (!Array.isArray(rift.path) || rift.path.length < 2 || rift.path.length > MAX_RIFT_POINTS || !rift.path.every(vector) || !vector(rift.radii) || rift.radii.some(value => value <= 0)) fail(`rift ${rift.id} is invalid`);
  }
  if (layer.blend !== undefined && (!finite(layer.blend) || layer.blend < 0 || layer.blend > 10)) fail("blend must be 0..10");
  if (layer.warp !== undefined && (!finite(layer.warp.amplitude) || layer.warp.amplitude < 0 || layer.warp.amplitude > layer.voxelSize * 2 || !finite(layer.warp.scale) || layer.warp.scale <= 0 || layer.warp.scale > 100)) fail("warp amplitude/scale is invalid");
  for (const material of Object.values(layer.materials ?? {})) if (material !== undefined && (!Number.isInteger(material) || material < 1 || material > 5)) fail("materials must be non-empty material ids");
}

function roundedBox(point: Vec3, center: Vec3, halfSize: Vec3, roundness: number, yaw = 0): number {
  const dx = point[0] - center[0], dz = point[2] - center[2], c = Math.cos(yaw), s = Math.sin(yaw), local: Vec3 = [dx * c + dz * s, point[1] - center[1], -dx * s + dz * c];
  const q = local.map((value, axis) => Math.abs(value) - Math.max(0, halfSize[axis] - roundness)) as Vec3;
  return Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)) + Math.min(Math.max(q[0], q[1], q[2]), 0) - roundness;
}
function riftDistance(point: Vec3, path: Vec3[], radii: Vec3): number {
  let best = Infinity;
  for (let index = 0; index + 1 < path.length; index++) {
    const a = path[index], b = path[index + 1], p = point.map((value, axis) => value / radii[axis]) as Vec3, aa = a.map((value, axis) => value / radii[axis]) as Vec3, bb = b.map((value, axis) => value / radii[axis]) as Vec3;
    const d = bb.map((value, axis) => value - aa[axis]) as Vec3, length = d.reduce((sum, value) => sum + value * value, 0), t = length ? Math.max(0, Math.min(1, d.reduce((sum, value, axis) => sum + value * (p[axis] - aa[axis]), 0) / length)) : 0;
    best = Math.min(best, Math.hypot(...p.map((value, axis) => value - aa[axis] - d[axis] * t)) - 1);
  }
  return best * Math.min(...radii);
}
const smoothMin = (a: number, b: number, radius: number) => { if (!Number.isFinite(a)) return b; if (!Number.isFinite(b)) return a; if (!radius) return Math.min(a, b); const h = Math.max(0, Math.min(1, .5 + .5 * (b - a) / radius)); return b + (a - b) * h - radius * h * (1 - h); };

/** Negative is authored air; positive is solid rock. */
export function sampleCaveAir(layer: CaveVolumeLayer, x: number, y: number, z: number, seed: number): number {
  let px = x, pz = z;
  if (layer.warp?.amplitude) { const scale = layer.warp.scale; px += noise3(seed ^ 0x4f1bbcdc, x / scale, y / scale, z / scale) * layer.warp.amplitude; pz += noise3(seed ^ 0x68bc21eb, x / scale + 19.7, y / scale - 7.3, z / scale + 4.1) * layer.warp.amplitude; }
  const point: Vec3 = [px, y, pz], blend = layer.blend ?? 0; let field = Infinity;
  for (const chamber of layer.chambers) field = smoothMin(field, roundedBox(point, chamber.center, chamber.halfSize, chamber.roundness, chamber.yaw), blend);
  for (const rift of layer.rifts) field = smoothMin(field, riftDistance(point, rift.path, rift.radii), blend);
  return field;
}

function gradient(layer: CaveVolumeLayer, point: Vec3, seed: number): Vec3 {
  const e = layer.voxelSize * .2, axis = (dx: number, dy: number, dz: number) => sampleCaveAir(layer, point[0] + dx, point[1] + dy, point[2] + dz, seed) - sampleCaveAir(layer, point[0] - dx, point[1] - dy, point[2] - dz, seed);
  const value: Vec3 = [axis(e,0,0), axis(0,e,0), axis(0,0,e)], length = Math.hypot(...value) || 1;
  return [-value[0] / length, -value[1] / length, -value[2] / length]; // rock into air
}

/** Compiles one scalar cavity boundary into deterministic XZ chunk/role meshes. */
export function compileCaveVolume(layer: CaveVolumeLayer, seed: number): CompiledMesh[] {
  validateCaveVolume(layer);
  const counts = layer.domain.max.map((value, axis) => Math.ceil((value - layer.domain.min[axis]) / layer.voxelSize)) as Vec3;
  const coords = (axis: number, index: number) => Math.min(layer.domain.max[axis], layer.domain.min[axis] + index * layer.voxelSize);
  const nx = counts[0] + 1, ny = counts[1] + 1, nz = counts[2] + 1, values = new Float64Array(nx * ny * nz), node = (x: number, y: number, z: number) => (z * ny + y) * nx + x;
  // Keep authored zero planes away from lattice vertices; this avoids duplicate
  // or near-zero tetra faces while moving the surface by <0.1% of one voxel.
  const isoBias = layer.voxelSize * 1e-3;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) values[node(x,y,z)] = sampleCaveAir(layer, coords(0,x), coords(1,y), coords(2,z), seed) - isoBias;
  const cornerBits: Vec3[] = [[0,0,0],[1,0,0],[0,1,0],[1,1,0],[0,0,1],[1,0,1],[0,1,1],[1,1,1]], tetra = [[0,1,3,7],[0,3,2,7],[0,2,6,7],[0,6,4,7],[0,4,5,7],[0,5,1,7]];
  const edgePoints = new Map<string, SurfacePoint>(), groups = new Map<string, { role: CaveSurfaceRole; material: MaterialId; cx: number; cz: number; triangles: SurfacePoint[][] }>();
  const intersection = (ids: number[], points: Vec3[], fields: number[], a: number, b: number) => {
    const ia = ids[a], ib = ids[b], key = ia < ib ? `${ia}:${ib}` : `${ib}:${ia}`, saved = edgePoints.get(key); if (saved) return saved;
    const t = fields[a] / (fields[a] - fields[b]), position = points[a].map((value, axis) => value + (points[b][axis] - value) * t) as Vec3, result = { position, normal: gradient(layer, position, seed) }; edgePoints.set(key, result); return result;
  };
  const emit = (triangle: SurfacePoint[]) => {
    const a = triangle[0].position, b = triangle[1].position, c = triangle[2].position, u = b.map((v,i)=>v-a[i]) as Vec3, v = c.map((q,i)=>q-a[i]) as Vec3, cross: Vec3 = [u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]], average = triangle.reduce((sum,p)=>sum.map((value,axis)=>value+p.normal[axis]/3) as Vec3,[0,0,0] as Vec3);
    if (cross[0]*average[0]+cross[1]*average[1]+cross[2]*average[2] > 0) [triangle[1], triangle[2]] = [triangle[2], triangle[1]]; // LH face follows rock->air normal
    const role: CaveSurfaceRole = average[1] > .45 ? "floor" : average[1] < -.45 ? "ceiling" : "wall", material = layer.materials?.[role] ?? 1, centroidX = (a[0]+b[0]+c[0])/3, centroidZ = (a[2]+b[2]+c[2])/3, cx = Math.floor((centroidX-layer.domain.min[0])/layer.chunkSize), cz = Math.floor((centroidZ-layer.domain.min[2])/layer.chunkSize), key = `${role}:${material}:${cx}:${cz}`;
    const group = groups.get(key) ?? { role, material, cx, cz, triangles: [] }; group.triangles.push(triangle); groups.set(key, group);
  };
  for (let z=0;z<counts[2];z++) for (let y=0;y<counts[1];y++) for (let x=0;x<counts[0];x++) {
    const ids=cornerBits.map(([dx,dy,dz])=>node(x+dx,y+dy,z+dz)), points=cornerBits.map(([dx,dy,dz])=>[coords(0,x+dx),coords(1,y+dy),coords(2,z+dz)] as Vec3), fields=ids.map(id=>values[id]);
    for (const vertices of tetra) { const inside=vertices.filter(i=>fields[i]<0), outside=vertices.filter(i=>fields[i]>=0); if (!inside.length||!outside.length) continue; const cut: SurfacePoint[]=[]; for(const a of inside) for(const b of outside) cut.push(intersection(ids,points,fields,a,b));
      if(cut.length===3) emit(cut); else if(cut.length===4){ const centre=cut.reduce((sum,p)=>sum.map((v,i)=>v+p.position[i]/4) as Vec3,[0,0,0] as Vec3), n=cut[0].normal, helper:Vec3=Math.abs(n[1])<.9?[0,1,0]:[1,0,0], tangent:Vec3=[n[1]*helper[2]-n[2]*helper[1],n[2]*helper[0]-n[0]*helper[2],n[0]*helper[1]-n[1]*helper[0]], bitangent:Vec3=[n[1]*tangent[2]-n[2]*tangent[1],n[2]*tangent[0]-n[0]*tangent[2],n[0]*tangent[1]-n[1]*tangent[0]]; cut.sort((p,q)=>Math.atan2(p.position.reduce((s,v,i)=>s+(v-centre[i])*bitangent[i],0),p.position.reduce((s,v,i)=>s+(v-centre[i])*tangent[i],0))-Math.atan2(q.position.reduce((s,v,i)=>s+(v-centre[i])*bitangent[i],0),q.position.reduce((s,v,i)=>s+(v-centre[i])*tangent[i],0))); emit([cut[0],cut[1],cut[2]]); emit([cut[0],cut[2],cut[3]]); }
    }
  }
  const meshes: CompiledMesh[]=[];
  for (const group of groups.values()) { const mesh:CompiledMesh={id:`${layer.id}-${group.role}-${group.cx}-${group.cz}-${group.material}`,layerId:layer.id,material:group.material,surfaceRole:group.role,cameraOccluder:group.role!=="floor",positions:[],normals:[],uvs:[],colors:[],indices:[]}, lookup=new Map<string,number>();
    for(const triangle of group.triangles) for(const point of triangle){ const key=point.position.map(v=>v.toFixed(8)).join(":")+":"+point.normal.map(v=>v.toFixed(6)).join(":"), saved=lookup.get(key); if(saved!==undefined){mesh.indices.push(saved);continue;} const index=mesh.positions.length/3;lookup.set(key,index);mesh.indices.push(index);mesh.positions.push(...point.position);mesh.normals.push(...point.normal); const [px,py,pz]=point.position, [nx,,nz]=point.normal; mesh.uvs.push((group.role==="wall"?(Math.abs(nx)>Math.abs(nz)?pz:px):px)/UV_DENSITY,(group.role==="wall"?py:pz)/UV_DENSITY); const shade=.88+hash(seed,Math.round(px*17),Math.round(py*17),Math.round(pz*17))*.12;mesh.colors.push(shade,shade,shade,1); }
    meshes.push(mesh);
  }
  return meshes.sort((a,b)=>a.id.localeCompare(b.id));
}
