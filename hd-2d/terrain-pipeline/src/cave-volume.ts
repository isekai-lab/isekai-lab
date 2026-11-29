import type { CaveRockMass, CaveSurfaceRole, CaveVolumeLayer, CaveWalkway, CompiledMesh, MaterialId } from "./contracts.ts";

const MAX_SAMPLES = 2_000_000;
const MAX_CHAMBERS = 32, MAX_RIFTS = 16, MAX_RIFT_POINTS = 128;
const MAX_ROCK_MASSES = 16, MAX_ROCK_POINTS = 32;
const MAX_WALKWAYS = 16, MAX_WALKWAY_POINTS = 32, MAX_MASS_SECTION_POINTS = 12;
const UV_DENSITY = 1.25;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const fail = (message: string): never => { throw new Error(`CaveVolume: ${message}`); };
type Vec3 = [number, number, number];
type Vec2 = [number, number];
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
const vector2 = (value: unknown): value is Vec2 => Array.isArray(value) && value.length === 2 && value.every(finite);

function orient(a: Vec2, b: Vec2, c: Vec2): number { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }
function onSegment(a: Vec2, b: Vec2, point: Vec2): boolean { return Math.abs(orient(a, b, point)) < 1e-10 && point[0] >= Math.min(a[0], b[0]) - 1e-10 && point[0] <= Math.max(a[0], b[0]) + 1e-10 && point[1] >= Math.min(a[1], b[1]) - 1e-10 && point[1] <= Math.max(a[1], b[1]) + 1e-10; }
function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const abC = orient(a,b,c), abD = orient(a,b,d), cdA = orient(c,d,a), cdB = orient(c,d,b);
  if (((abC > 0 && abD < 0) || (abC < 0 && abD > 0)) && ((cdA > 0 && cdB < 0) || (cdA < 0 && cdB > 0))) return true;
  return (Math.abs(abC) < 1e-10 && onSegment(a,b,c)) || (Math.abs(abD) < 1e-10 && onSegment(a,b,d)) || (Math.abs(cdA) < 1e-10 && onSegment(c,d,a)) || (Math.abs(cdB) < 1e-10 && onSegment(c,d,b));
}
function validSimplePolygon(points: Vec2[]): boolean {
  if (points.length < 3 || points.length > MAX_ROCK_POINTS || !points.every(vector2)) return false;
  let area = 0; for (let index = 0; index < points.length; index++) { const a = points[index], b = points[(index + 1) % points.length]; if (Math.hypot(b[0]-a[0],b[1]-a[1]) < 1e-8) return false; area += a[0]*b[1]-a[1]*b[0]; }
  if (Math.abs(area) < 1e-8) return false;
  for (let a = 0; a < points.length; a++) for (let b = a + 1; b < points.length; b++) {
    if (b === a + 1 || (a === 0 && b === points.length - 1)) continue;
    if (segmentsIntersect(points[a], points[(a+1)%points.length], points[b], points[(b+1)%points.length])) return false;
  }
  return true;
}

export function validateCaveVolume(layer: CaveVolumeLayer): void {
  if (!layer || layer.type !== "cave-volume") fail("type must be cave-volume");
  if (!layer.domain || !vector(layer.domain.min) || !vector(layer.domain.max) || layer.domain.min.some((value, axis) => value >= layer.domain.max[axis])) fail("domain must have finite increasing bounds");
  if (!finite(layer.voxelSize) || layer.voxelSize <= 0 || layer.voxelSize > 5) fail("voxelSize must be >0..5");
  if (!finite(layer.chunkSize) || layer.chunkSize < layer.voxelSize || layer.chunkSize > 100) fail("chunkSize must be between voxelSize and 100");
  const counts = layer.domain.max.map((value, axis) => Math.ceil((value - layer.domain.min[axis]) / layer.voxelSize) + 1);
  if (counts.reduce((product, value) => product * value, 1) > MAX_SAMPLES) fail(`sample count must not exceed ${MAX_SAMPLES}`);
  if (!Array.isArray(layer.chambers) || !Array.isArray(layer.rifts) || (!layer.chambers.length && !layer.rifts.length)) fail("at least one chamber or rift is required");
  if (layer.chambers.length > MAX_CHAMBERS || layer.rifts.length > MAX_RIFTS) fail(`features must not exceed ${MAX_CHAMBERS} chambers or ${MAX_RIFTS} rifts`);
  if (layer.rockMasses !== undefined && (!Array.isArray(layer.rockMasses) || layer.rockMasses.length > MAX_ROCK_MASSES)) fail(`rockMasses must be an array with at most ${MAX_ROCK_MASSES} masses`);
  if (layer.walkways !== undefined && (!Array.isArray(layer.walkways) || layer.walkways.length > MAX_WALKWAYS)) fail(`walkways must be an array with at most ${MAX_WALKWAYS} paths`);
  const ids = new Set<string>();
  for (const chamber of layer.chambers) {
    if (!chamber || typeof chamber.id !== "string" || !chamber.id || ids.has(chamber.id)) fail("feature ids must be unique non-empty strings"); ids.add(chamber.id);
    if (!vector(chamber.center) || !vector(chamber.halfSize) || chamber.halfSize.some(value => value <= 0) || !finite(chamber.roundness) || chamber.roundness < 0 || chamber.roundness > Math.min(...chamber.halfSize) || (chamber.yaw !== undefined && !finite(chamber.yaw))) fail(`chamber ${chamber.id} is invalid`);
  }
  for (const rift of layer.rifts) {
    if (!rift || typeof rift.id !== "string" || !rift.id || ids.has(rift.id)) fail("feature ids must be unique non-empty strings"); ids.add(rift.id);
    if (!Array.isArray(rift.path) || rift.path.length < 2 || rift.path.length > MAX_RIFT_POINTS || !rift.path.every(vector) || !vector(rift.radii) || rift.radii.some(value => value <= 0)) fail(`rift ${rift.id} is invalid`);
  }
  for (const mass of layer.rockMasses ?? []) {
    if (!mass || typeof mass.id !== "string" || !mass.id || ids.has(mass.id)) fail("feature ids must be unique non-empty strings"); ids.add(mass.id);
    const halfThickness = (mass.top - mass.bottom) / 2, bevel = mass.bevel ?? 0, expand = mass.baseExpand ?? 0;
    if (!Array.isArray(mass.footprint) || !validSimplePolygon(mass.footprint)) fail(`rockMass ${mass.id} footprint must be a nondegenerate simple polygon with 3..${MAX_ROCK_POINTS} points`);
    if (!finite(mass.bottom) || !finite(mass.top) || mass.top <= mass.bottom) fail(`rockMass ${mass.id} requires finite top > bottom`);
    if (!finite(bevel) || bevel < 0 || bevel > Math.min(5, halfThickness)) fail(`rockMass ${mass.id} bevel is invalid`);
    if (!finite(expand) || expand < 0 || expand > 6) fail(`rockMass ${mass.id} baseExpand must be 0..6`);
    if (mass.section !== undefined) {
      if (!Array.isArray(mass.section) || mass.section.length < 2 || mass.section.length > MAX_MASS_SECTION_POINTS) fail(`rockMass ${mass.id} section must contain 2..${MAX_MASS_SECTION_POINTS} points`);
      for (let index = 0; index < mass.section.length; index++) { const knot = mass.section[index]; if (!knot || !finite(knot.at) || knot.at < 0 || knot.at > 1 || (index > 0 && knot.at <= mass.section[index-1].at) || !finite(knot.offset) || knot.offset < -12 || knot.offset > 12) fail(`rockMass ${mass.id} section must have strictly increasing finite at values and offsets in -12..12`); }
      if (mass.section[0].at !== 0 || mass.section[mass.section.length-1].at !== 1) fail(`rockMass ${mass.id} section endpoints must be exactly 0 and 1`);
    }
  }
  for (const walkway of layer.walkways ?? []) {
    if (!walkway || typeof walkway.id !== "string" || !walkway.id || ids.has(walkway.id)) fail("feature ids must be unique non-empty strings"); ids.add(walkway.id);
    if (!Array.isArray(walkway.points) || walkway.points.length < 2 || walkway.points.length > MAX_WALKWAY_POINTS || !walkway.points.every(vector)) fail(`walkway ${walkway.id} points must contain 2..${MAX_WALKWAY_POINTS} finite points`);
    for (let index = 0; index + 1 < walkway.points.length; index++) if (Math.hypot(walkway.points[index+1][0]-walkway.points[index][0], walkway.points[index+1][2]-walkway.points[index][2]) < 1e-8) fail(`walkway ${walkway.id} must have nonzero XZ segments`);
    if (!finite(walkway.width) || walkway.width <= 0 || walkway.width > 20) fail(`walkway ${walkway.id} width must be >0..20`);
    if (walkway.laneWidth !== undefined && (!finite(walkway.laneWidth) || walkway.laneWidth <= 0 || walkway.laneWidth > walkway.width)) fail(`walkway ${walkway.id} laneWidth must be >0 and <= width`);
    if (!finite(walkway.headroom) || walkway.headroom <= 0 || walkway.headroom > 10) fail(`walkway ${walkway.id} headroom must be >0..10`);
    if (walkway.surface !== "terrain" && walkway.surface !== "clearance") fail(`walkway ${walkway.id} surface must be terrain or clearance`);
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
function polygonDistance(point: Vec2, polygon: Vec2[]): number {
  let distanceSquared = Infinity, inside = false;
  for (let index = 0, prior = polygon.length - 1; index < polygon.length; prior = index++) {
    const a = polygon[prior], b = polygon[index], dx = b[0] - a[0], dz = b[1] - a[1], length = dx*dx + dz*dz, t = length ? Math.max(0, Math.min(1, ((point[0]-a[0])*dx + (point[1]-a[1])*dz) / length)) : 0, qx = point[0]-a[0]-dx*t, qz = point[1]-a[1]-dz*t;
    distanceSquared = Math.min(distanceSquared, qx*qx + qz*qz);
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < (b[0]-a[0]) * (point[1]-a[1]) / (b[1]-a[1]) + a[0]) inside = !inside;
  }
  return Math.sqrt(distanceSquared) * (inside ? -1 : 1);
}
function rockMassDistance(point: Vec3, mass: CaveRockMass): number {
  const height = mass.top - mass.bottom, halfHeight = height / 2, centreY = (mass.top + mass.bottom) / 2, at = Math.max(0, Math.min(1, (point[1] - mass.bottom) / height)), down = 1 - at, expansion = (mass.baseExpand ?? 0) * down + (mass.section ? massSectionOffset(mass.section, at) : 0), bevel = mass.bevel ?? 0;
  const horizontal = polygonDistance([point[0], point[2]], mass.footprint) - expansion + bevel, vertical = Math.abs(point[1] - centreY) - (halfHeight - bevel), ox = Math.max(horizontal, 0), oy = Math.max(vertical, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(horizontal, vertical), 0) - bevel;
}
function massSectionOffset(section: NonNullable<CaveRockMass["section"]>, at: number): number {
  let index = 0; while (index + 1 < section.length - 1 && at > section[index+1].at) index++;
  const a = section[index], b = section[index+1], raw = (at - a.at) / (b.at - a.at), t = Math.max(0, Math.min(1, raw)), eased = smooth(t);
  return a.offset + (b.offset - a.offset) * eased;
}
function walkwaySample(point: Vec3, walkway: CaveWalkway): { horizontal: number; height: number } {
  let bestDistance = Infinity, bestHeight = walkway.points[0][1];
  for (let index = 0; index + 1 < walkway.points.length; index++) { const a = walkway.points[index], b = walkway.points[index+1], dx = b[0]-a[0], dz = b[2]-a[2], length = dx*dx+dz*dz, t = Math.max(0, Math.min(1, ((point[0]-a[0])*dx+(point[2]-a[2])*dz)/length)), qx = point[0]-a[0]-dx*t, qz = point[2]-a[2]-dz*t, distance = Math.hypot(qx,qz); if (distance < bestDistance) { bestDistance = distance; bestHeight = a[1]+(b[1]-a[1])*t; } }
  return { horizontal: bestDistance - walkway.width / 2, height: bestHeight };
}
const smoothMin = (a: number, b: number, radius: number) => { if (!Number.isFinite(a)) return b; if (!Number.isFinite(b)) return a; if (!radius) return Math.min(a, b); const h = Math.max(0, Math.min(1, .5 + .5 * (b - a) / radius)); return b + (a - b) * h - radius * h * (1 - h); };

/** Negative is authored air; positive is solid rock. */
export function sampleCaveAir(layer: CaveVolumeLayer, x: number, y: number, z: number, seed: number): number {
  let px = x, pz = z;
  if (layer.warp?.amplitude) { const scale = layer.warp.scale; px += noise3(seed ^ 0x4f1bbcdc, x / scale, y / scale, z / scale) * layer.warp.amplitude; pz += noise3(seed ^ 0x68bc21eb, x / scale + 19.7, y / scale - 7.3, z / scale + 4.1) * layer.warp.amplitude; }
  const point: Vec3 = [px, y, pz], blend = layer.blend ?? 0; let field = Infinity;
  for (const chamber of layer.chambers) field = smoothMin(field, roundedBox(point, chamber.center, chamber.halfSize, chamber.roundness, chamber.yaw), blend);
  for (const rift of layer.rifts) field = smoothMin(field, riftDistance(point, rift.path, rift.radii), blend);
  if (layer.rockMasses?.length) for (const mass of layer.rockMasses) field = Math.max(field, -rockMassDistance(point, mass));
  if (layer.walkways?.length) {
    const authoredPoint: Vec3 = [x,y,z];
    for (const walkway of layer.walkways) if (walkway.surface === "terrain") { const route = walkwaySample(authoredPoint, walkway), support = Math.max(route.horizontal, y - route.height); field = Math.max(field, -support); }
    for (const walkway of layer.walkways) { const route = walkwaySample(authoredPoint, walkway), clearance = Math.max(route.horizontal, Math.abs(y - (route.height + walkway.headroom / 2)) - walkway.headroom / 2); field = Math.min(field, clearance); }
  }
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
