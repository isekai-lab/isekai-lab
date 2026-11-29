import test from 'node:test';
import assert from 'node:assert/strict';
import { ICE_STORM_CELL_COUNT, ICE_STORM_EVIDENCE_SAMPLES, ICE_STORM_FROST_COUNT, ICE_STORM_GATHER_COUNT, ICE_STORM_TIMES, iceStormCellSample, iceStormCrackSample, iceStormFrostSample, iceStormGatherSample, iceStormHullCellGeometry, iceStormState, iceStormTrajectory } from '../src/ice-storm.ts';

const distance=(a:{x:number;y:number;z:number},b:{x:number;y:number;z:number})=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
test('ice needle remains the exact straight constant-speed launch through impact',()=>{
 const dt=.002,speeds:number[]=[];
 for(let t=ICE_STORM_TIMES.launch;t<ICE_STORM_TIMES.impact-.0001;t+=dt){const a=iceStormTrajectory(t),b=iceStormTrajectory(t+dt);assert.equal(a.y,b.y);assert.equal(a.z,b.z);speeds.push((b.x-a.x)/dt);}
 assert.ok(speeds.every(speed=>Math.abs(speed-speeds[0]!)<1e-10));assert.equal(iceStormTrajectory(ICE_STORM_TIMES.impact).impacted,true);
});
test('ice gather remains finite deterministic and the R14 evidence sequence is exact',()=>{
 assert.deepEqual(ICE_STORM_EVIDENCE_SAMPLES,[0,.02,.08,.12,.20,.32,.44,.49,.515,.52,.535,.55,.56,.58,.595,.60,.608,.625,.68,.78,.86,.94,.98,1.0,1.04,1.08,1.16,1.65,2.25,3]);
 for(let i=0;i<ICE_STORM_GATHER_COUNT;i++){const s=iceStormGatherSample(.08,31415,i);assert.deepEqual(s,iceStormGatherSample(.08,31415,i));assert.equal(iceStormGatherSample(s.start-1e-5,31415,i).active,false);assert.equal(iceStormGatherSample(s.start+s.duration+1e-5,31415,i).active,false);}
});
test('ten closed hull cells share seams and each has manifold nonzero volume',()=>{
 assert.equal(ICE_STORM_CELL_COUNT,10);
 for(let i=0;i<ICE_STORM_CELL_COUNT;i++){const geometry=iceStormHullCellGeometry(31415,i),edgeCounts=new Map<string,number>();let volume=0;
  for(let j=0;j<geometry.indices.length;j+=3){const ia=geometry.indices[j]!,ib=geometry.indices[j+1]!,ic=geometry.indices[j+2]!,a=geometry.positions.slice(ia*3,ia*3+3),b=geometry.positions.slice(ib*3,ib*3+3),c=geometry.positions.slice(ic*3,ic*3+3);volume+=(a[0]!*(b[1]!*c[2]!-b[2]!*c[1]!)-a[1]!*(b[0]!*c[2]!-b[2]!*c[0]!)+a[2]!*(b[0]!*c[1]!-b[1]!*c[0]!))/6;for(const [u,v] of [[ia,ib],[ib,ic],[ic,ia]]){const key=u<v?`${u}:${v}`:`${v}:${u}`;edgeCounts.set(key,(edgeCounts.get(key)||0)+1);}}
  assert.ok(Math.abs(volume)>.001);assert.ok([...edgeCounts.values()].every(count=>count===2));assert.equal(geometry.positions.length,geometry.band===1?30:24);assert.equal(geometry.indices.length,geometry.band===1?48:36);
 }
 for(let band=0;band<2;band++)for(let sector=0;sector<5;sector++){const a=iceStormHullCellGeometry(31415,band*5+sector),b=iceStormHullCellGeometry(31415,band*5+(sector+1)%5);assert.ok(distance(a.outerCorners[1]!,b.outerCorners[0]!)<1e-10);assert.ok(distance(a.outerCorners[2]!,b.outerCorners[3]!)<1e-10);}
 for(let sector=0;sector<5;sector++){const a=iceStormHullCellGeometry(31415,sector),b=iceStormHullCellGeometry(31415,5+sector);assert.ok(distance(a.outerCorners[3]!,b.outerCorners[0]!)<1e-10);assert.ok(distance(a.outerCorners[2]!,b.outerCorners[1]!)<1e-10);}
 const upper=Array.from({length:5},(_,sector)=>iceStormHullCellGeometry(31415,5+sector)),apex=upper[0]!.outerPolygon[3]!;assert.ok(apex.y>1.75);assert.ok(upper.every(cell=>cell.outerPolygon.length===5&&distance(cell.outerPolygon[3]!,apex)<1e-10));const seamYs=upper.map(cell=>cell.outerCorners[0]!.y);assert.ok(Math.max(...seamYs)-Math.min(...seamYs)>.05);
});
test('closed hull cross-sections contain representative feet, shoulders, arms, and head',()=>{
 const points=[{x:-.75,y:-1.42,z:-.38},{x:.05,y:-1.42,z:.08},{x:-1.15,y:.25,z:0},{x:.45,y:.25,z:0},{x:-1.02,y:-.3,z:.02},{x:.32,y:-.3,z:.02},{x:-.67,y:1.22,z:-.48},{x:-.03,y:1.22,z:.08}];
 for(const point of points){const band=point.y<=.025?0:1,ring:{x:number;z:number}[]=[];for(let sector=0;sector<5;sector++){const corners=iceStormHullCellGeometry(31415,band*5+sector).outerCorners,t=(point.y-corners[0]!.y)/(corners[3]!.y-corners[0]!.y);ring.push({x:corners[0]!.x+(corners[3]!.x-corners[0]!.x)*t,z:corners[0]!.z+(corners[3]!.z-corners[0]!.z)*t});}const crosses=ring.map((a,i)=>{const b=ring[(i+1)%ring.length]!;return(b.x-a.x)*(point.z-a.z)-(b.z-a.z)*(point.x-a.x);});assert.ok(crosses.every(x=>x>=-1e-9)||crosses.every(x=>x<=1e-9),`point outside hull: ${JSON.stringify(point)}`);}
});
test('the same hull cells assemble, hold, crack, and rupture outward',()=>{
 for(let i=0;i<ICE_STORM_CELL_COUNT;i++){const closed=iceStormCellSample(.78,31415,i),held=iceStormCellSample(.86,31415,i),cracking=iceStormCellSample(.94,31415,i),rupture=iceStormCellSample(1,31415,i),out=iceStormCellSample(1.04,31415,i),clear=iceStormCellSample(1.12,31415,i);assert.equal(closed.sourceHullId,`ice-hull-${i}`);assert.deepEqual(closed.position,held.position);assert.deepEqual(held.position,cracking.position);assert.deepEqual(closed.position,closed.closedCenter);assert.deepEqual(held.velocity,{x:0,y:0,z:0});assert.deepEqual(rupture.position,rupture.closedCenter);assert.deepEqual(rupture.velocity,rupture.initialVelocity);assert.ok(Math.hypot(rupture.initialVelocity.x,rupture.initialVelocity.y,rupture.initialVelocity.z)>9);const radial={x:closed.closedCenter.x+.35,y:closed.closedCenter.y-.025,z:closed.closedCenter.z+.2},travel={x:out.position.x-out.closedCenter.x,y:out.position.y-out.closedCenter.y,z:out.position.z-out.closedCenter.z};assert.ok(radial.x*travel.x+radial.y*travel.y+radial.z*travel.z>0);assert.ok(distance(clear.position,clear.closedCenter)>.7);}
 assert.equal(iceStormCrackSample(.94,31415,0).crack,0);assert.ok(iceStormCrackSample(.98,31415,0).crack>0);assert.equal(iceStormCrackSample(1,31415,0).crack,1);
});
test('frost fines and all aftermath packets are deterministic and finite',()=>{
 assert.equal(ICE_STORM_FROST_COUNT,36);for(let i=0;i<ICE_STORM_FROST_COUNT;i++)assert.deepEqual(iceStormFrostSample(1.08,31415,i),iceStormFrostSample(1.08,31415,i));
 for(const time of [0,.2,.49,.595]){const state=iceStormState(time);assert.equal(state.cells.some(x=>x.active),false);assert.equal(state.cracks.some(x=>x.active),false);assert.equal(state.frost.some(x=>x.active),false);}
 for(const time of [0,2.7,3]){const state=iceStormState(time);assert.equal(state.cells.some(x=>x.active),false);assert.equal(state.cracks.some(x=>x.active),false);assert.equal(state.frost.some(x=>x.active),false);}
 const closed=iceStormState(.86),cracked=iceStormState(.98),peak=iceStormState(1.04);assert.equal(closed.hull.closed,true);assert.ok(cracked.cracks.some(x=>x.active));assert.ok(peak.cells.every(x=>x.active));assert.equal(iceStormState(.98).reaction,0);assert.equal(iceStormState(1).reaction,0);assert.equal(iceStormState(1).freeze,1);assert.ok(peak.reaction>.9);
});
