/** Deterministic, canonical sword splat assets.  +Y is blade direction; grip is origin. */
export type Vec3 = readonly [number, number, number];
export type Quaternion = readonly [number, number, number, number];
export type SwordId = "aurora" | "ember";
export type Splat = { position: Vec3; scale: Vec3; rotation: Quaternion; color: readonly [number, number, number, number]; sourceIndex: number };
export type SwordDefinition = { id: SwordId; assetVersion: string; title: string; description: string; splats: Splat[] };

const normalize = (q: Quaternion): Quaternion => { const n = Math.hypot(...q); return [q[0] / n, q[1] / n, q[2] / n, q[3] / n]; };
const axisAngle = (axis: Vec3, radians: number): Quaternion => { const n = Math.hypot(...axis), s = Math.sin(radians / 2) / n; return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(radians / 2)]; };
const multiply = (a: Quaternion, b: Quaternion): Quaternion => [a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1], a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0], a[3]*b[2]+a[0]*b[1]-a[1]*b[0], a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
const q = (x = 0, y = 0, z = 0): Quaternion => normalize(multiply(multiply(axisAngle([1,0,0], x), axisAngle([0,1,0], y)), axisAngle([0,0,1], z)));
const push = (out: Splat[], position: Vec3, scale: Vec3, rotation: Quaternion, color: Splat["color"]) => out.push({ position, scale, rotation: normalize(rotation), color, sourceIndex: out.length });

function grip(out: Splat[], color: Splat["color"], guardColor: Splat["color"], twist: number) {
  for (let i = 0; i < 10; i++) { const y = -.085 + i * .017; const a = i * 1.7 + twist; push(out, [.012*Math.cos(a), y, .012*Math.sin(a)], [.018,.013,.018], q(0, 0, Math.PI / 2), color); }
  for (let i = -4; i <= 4; i++) push(out, [i*.021,.105,0], [.018,.012,.026], q(0,0,0), guardColor);
  push(out,[0,-.105,0],[.032,.027,.032],q(),guardColor);
}
function aurora(): SwordDefinition {
  const out:Splat[]=[]; grip(out,[42,70,91,245],[226,180,80,250],.2);
  for(let row=0;row<25;row++) { const y=.13+row*.021, width=.038*(1-row/29); for(let lane=-1;lane<=1;lane++) { const x=lane*width*.72, z=((row+lane)%2)*.006-.003; push(out,[x,y,z],[.024, .018, .010],q(0,0,lane*.12), lane===0?[189,239,250,248]:[107,183,221,235]); } }
  push(out,[0,.665,0],[.02,.038,.012],q(),[231,250,255,248]);
  return {id:"aurora",assetVersion:"sword-aurora-v1",title:"Aurora Needle",description:"A cool, narrow ceremonial blade with a gold crossguard.",splats:out};
}
function ember(): SwordDefinition {
  const out:Splat[]=[]; grip(out,[84,45,31,250],[104,55,28,250],1.1);
  for(let row=0;row<22;row++) { const y=.13+row*.024, width=.052*(1-row/26); for(let lane=-1;lane<=1;lane++) { const x=lane*width*.7 + (row%2?-.003:.003), z=lane*.006; push(out,[x,y,z],[.027,.021,.014],q(0,0,lane*.2), lane===0?[255,182,74,248]:[190,68,37,242]); } }
  for(let i=0;i<5;i++) push(out,[(i-2)*.012,.64+Math.abs(i-2)*-.006,0],[.019,.026,.014],q(0,0,(i-2)*.15),[255,225,126,250]);
  return {id:"ember",assetVersion:"sword-ember-v1",title:"Ember Falchion",description:"A warmer, broader notched blade with a dark wrapped grip.",splats:out};
}
/** Authored silhouette scale, shared by both designs; it is not source normalization. */
export const authoredScale = .6;
const authored = (definition:SwordDefinition):SwordDefinition => ({...definition,assetVersion:`sword-${definition.id}-v2`,splats:definition.splats.map(s=>({...s,position:[s.position[0]*authoredScale,s.position[1]*authoredScale,s.position[2]*authoredScale] as Vec3,scale:[s.scale[0]*authoredScale,s.scale[1]*authoredScale,s.scale[2]*authoredScale] as Vec3}))});
export const swordDefinitions = (): SwordDefinition[] => [authored(aurora()), authored(ember())];
export const swordDefinition = (id: SwordId) => swordDefinitions().find(value => value.id === id)!;
