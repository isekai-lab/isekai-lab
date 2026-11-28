/** Rigid dual-quaternion skinning. Quaternion order is x,y,z,w. */
export type V3 = [number, number, number];
export type Q4 = [number, number, number, number];
export type DQ = { real: Q4; dual: Q4 };
export const identityQ = (): Q4 => [0, 0, 0, 1];
export const add = (a: V3, b: V3): V3 => [a[0]+b[0],a[1]+b[1],a[2]+b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
export const dotQ = (a: Q4,b: Q4) => a.reduce((s,x,i)=>s+x*b[i],0);
export function mul(a: Q4,b: Q4): Q4 {
  const [x,y,z,w]=a,[u,v,t,s]=b;
  return [w*u+x*s+y*t-z*v,w*v-x*t+y*s+z*u,w*t+x*v-y*u+z*s,w*s-x*u-y*v-z*t];
}
export const conjugate=(q:Q4):Q4=>[-q[0],-q[1],-q[2],q[3]];
export function unit(q:Q4):Q4 { const n=Math.hypot(...q);if(!Number.isFinite(n)||n<1e-12)throw Error('Invalid quaternion');return q.map(x=>x/n) as Q4; }
export function axisAngle(axis:V3, radians:number):Q4 {const n=Math.hypot(...axis);if(n<1e-12)throw Error('Zero axis');const s=Math.sin(radians/2)/n;return[axis[0]*s,axis[1]*s,axis[2]*s,Math.cos(radians/2)];}
export function eulerDegrees(x=0,y=0,z=0):Q4 {const r=Math.PI/180;return unit(mul(mul(axisAngle([1,0,0],x*r),axisAngle([0,1,0],y*r)),axisAngle([0,0,1],z*r)));}
export function rotate(q:Q4,p:V3):V3 {const r=mul(mul(q,[...p,0]),conjugate(q));return[r[0],r[1],r[2]];}
export function fromRigid(rotation:Q4,translation:V3):DQ {const r=unit(rotation),d=mul([...translation,0],r);return{real:r,dual:d.map(x=>x*.5) as Q4};}
export function normalizeDQ(q:DQ):DQ {
  const n=Math.hypot(...q.real);if(!Number.isFinite(n)||n<1e-12)throw Error('Invalid blended rotation');
  const real=q.real.map(x=>x/n) as Q4,dual=q.dual.map(x=>x/n) as Q4;
  const projection=dotQ(real,dual);return{real,dual:dual.map((x,i)=>x-projection*real[i]) as Q4};
}
export function blend(transforms:DQ[],indices:ArrayLike<number>,weights:ArrayLike<number>):DQ {
  const real:Q4=[0,0,0,0],dual:Q4=[0,0,0,0];let ref:Q4|undefined,sum=0;
  for(let i=0;i<weights.length;i++){const w=weights[i];if(!Number.isFinite(w)||w<0)throw Error('Skin weights must be finite and nonnegative');if(w===0)continue;const t=transforms[indices[i]];if(!t)throw Error('Missing bone');ref??=t.real;const sign=dotQ(ref,t.real)<0?-1:1;sum+=w;for(let c=0;c<4;c++){real[c]+=w*sign*t.real[c];dual[c]+=w*sign*t.dual[c];}}
  if(Math.abs(sum-1)>1e-5)throw Error('Skin weights must sum to one');return normalizeDQ({real,dual});
}
export function transform(q:DQ,p:V3):V3 {const t=mul(q.dual,conjugate(q.real));return add(rotate(q.real,p),[2*t[0],2*t[1],2*t[2]]);}

/** Packed splat rotation is the physical x,y,z,w quaternion.
 * Babylon's internal _makeSplat negates w to compensate its covariance matrix
 * convention; copying that implementation detail here would rotate the
 * physical ellipsoid in the wrong direction when skinning. */
export function decodeRenderRotation(bytes:Uint8Array,offset:number):Q4 {
  return unit([(bytes[offset+1]-127.5)/127.5,(bytes[offset+2]-127.5)/127.5,(bytes[offset+3]-127.5)/127.5,(bytes[offset]-127.5)/127.5]);
}
export function encodeRenderRotation(q:Q4,bytes:Uint8Array,offset:number):void {
  const n=unit(q),v=[n[3],n[0],n[1],n[2]];for(let c=0;c<4;c++)bytes[offset+c]=Math.max(0,Math.min(255,Math.round(v[c]*127.5+127.5)));
}

export type Bone={id:string;parent:number;position:V3};
export type Pose={rotations:Record<string,V3>;rootTranslation:V3};
export type EvaluatedRig={positions:V3[];rotations:Q4[];skin:DQ[]};
export function evaluateBones(bones:Bone[],pose:Pose):EvaluatedRig {
  const positions:V3[]=[],rotations:Q4[]=[],skin:DQ[]=[];
  bones.forEach((b,i)=>{if(b.parent>=i)throw Error('Bones must be parent first');const local=eulerDegrees(...(pose.rotations[b.id]??[0,0,0]));
    if(b.parent<0){rotations[i]=local;positions[i]=add(b.position,pose.rootTranslation);}else{rotations[i]=unit(mul(rotations[b.parent],local));positions[i]=add(positions[b.parent],rotate(rotations[b.parent],sub(b.position,bones[b.parent].position)));}
    skin[i]=fromRigid(rotations[i],sub(positions[i],rotate(rotations[i],b.position)));
  });return{positions,rotations,skin};
}
