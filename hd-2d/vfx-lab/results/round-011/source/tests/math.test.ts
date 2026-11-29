import test from 'node:test'; import assert from 'node:assert/strict';
import { effectLife, FIRE_ORB_GATHER_COUNT, FIRE_ORB_IMPACT_TIME, FIRE_ORB_START, FIRE_ORB_TARGET, FIRE_ORB_TIMES, fireOrbBackwashSample, fireOrbBackwashSpec, fireOrbBeat, fireOrbGatherSample, fireOrbGatherSpec, fireOrbStoryState, fireOrbTrajectory, hash, particleSample, pulse } from '../src/math.ts';
import { topLeftFrameBounds } from '../src/sprite-sheet.ts';
test('seeded sample is reproducible and stateless', () => assert.deepEqual(particleSample(1.2, 44, 7), particleSample(1.2, 44, 7)));
test('seed changes deterministic stream', () => assert.notEqual(hash(1, 3), hash(2, 3)));
test('timing envelope begins and ends at zero', () => { assert.equal(pulse(0), 0); assert.equal(pulse(3), 0); assert.ok(pulse(1.5) > .99); });
test('rendered effect lifetime is finite and visible at all evidence phases', () => {
  assert.equal(effectLife(0), 0);
  assert.equal(effectLife(3), 0);
  assert.equal(effectLife(-1), 0);
  assert.equal(effectLife(4), 0);
  for (const time of [.65, 1.25, 2.25]) assert.ok(effectLife(time) > .99);
});
test('8x8 sprite bounds use top-left row-major cells with an inset', () => {
  const first=topLeftFrameBounds(0,8,8,512,512,1);
  assert.deepEqual({index:first.index,column:first.column,row:first.row},{index:0,column:0,row:0});
  assert.ok(first.u0>0 && first.u1<.125);
  assert.ok(first.v0>.875 && first.v1<1);
  const ninth=topLeftFrameBounds(8,8,8,512,512,1);
  assert.deepEqual({column:ninth.column,row:ninth.row},{column:0,row:1});
  assert.ok(ninth.v0>.75 && ninth.v1<.875);
  const last=topLeftFrameBounds(63,8,8,512,512,1);
  assert.deepEqual({column:last.column,row:last.row},{column:7,row:7});
  assert.ok(last.u0>.875 && last.u1<1 && last.v0>0 && last.v1<.125);
});
test('sprite frame indices wrap deterministically', () => {
  assert.equal(topLeftFrameBounds(64,8,8,512,512).index,0);
  assert.equal(topLeftFrameBounds(-1,8,8,512,512).index,63);
});
test('fire orb reaches the actual dummy front at impact', () => {
  const atImpact=fireOrbTrajectory(FIRE_ORB_IMPACT_TIME);
  assert.deepEqual({x:atImpact.x,y:atImpact.y,z:atImpact.z},FIRE_ORB_TARGET);
  assert.equal(atImpact.impacted,true);
  assert.equal(atImpact.inFlight,false);
});
test('fire orb flight is collinear with its horizontal start-target segment', () => {
  for (const time of [FIRE_ORB_TIMES.launch, .535, .56, FIRE_ORB_TIMES.lastFlight, FIRE_ORB_TIMES.impact]) {
    const p=fireOrbTrajectory(time);
    assert.equal(p.y,FIRE_ORB_START.y);
    assert.equal(p.z,FIRE_ORB_START.z);
    assert.ok(p.x>=FIRE_ORB_START.x && p.x<=FIRE_ORB_TARGET.x);
  }
});
test('laser-fast fire orb has nonzero launch speed and never decelerates through contact', () => {
  const dt=.002,speeds:number[]=[];
  assert.ok(FIRE_ORB_TIMES.impact-FIRE_ORB_TIMES.launch<=.1);
  for(let t=FIRE_ORB_TIMES.launch;t<FIRE_ORB_IMPACT_TIME-.0001;t+=dt){
    const a=fireOrbTrajectory(t),b=fireOrbTrajectory(Math.min(FIRE_ORB_IMPACT_TIME,t+dt));
    speeds.push(Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)/dt);
  }
  for(let i=1;i<speeds.length;i++) assert.ok(speeds[i]>=speeds[i-1]-1e-9,`${speeds[i]} fell below ${speeds[i-1]}`);
  assert.ok(speeds[0]!>0);
  const average=(FIRE_ORB_TARGET.x-FIRE_ORB_START.x)/(FIRE_ORB_TIMES.impact-FIRE_ORB_TIMES.launch);
  const r9Average=(FIRE_ORB_TARGET.x-FIRE_ORB_START.x)/.24;
  assert.ok(average>=r9Average*3-1e-12);
});
test('fire orb beat contract separates direct hit, upward spread, and smoke handoff', () => {
  const before=fireOrbBeat(FIRE_ORB_TIMES.lastFlight),hit=fireOrbBeat(FIRE_ORB_TIMES.impactPeak),spread=fireOrbBeat(FIRE_ORB_TIMES.burnPeak),handoff=fireOrbBeat(FIRE_ORB_TIMES.smokePeak);
  assert.equal(before.inFlight,true);
  assert.equal(before.impacted,false);
  assert.ok(hit.flash>.5 && hit.recoil>.5 && hit.eruption===0);
  assert.ok(spread.burn>.9 && spread.smoke<handoff.smoke);
  assert.ok(handoff.smoke>.9 && handoff.handoff>.5 && handoff.burn<spread.burn);
});
test('contact backwash starts fastest, decelerates backward, and ends relative to the new hit',()=>{
 for(let index=0;index<40;index++){
  const spec=fireOrbBackwashSpec(31415,index),before=fireOrbBackwashSample(FIRE_ORB_IMPACT_TIME-.0001,31415,index),first=fireOrbBackwashSample(spec.start,31415,index);
  assert.equal(before.active,false);assert.ok(first.active&&first.velocity.x<0);assert.ok(first.start+first.duration<=FIRE_ORB_IMPACT_TIME+.24);
  assert.deepEqual(first,fireOrbBackwashSample(first.start,31415,index));
  let previous=Math.hypot(first.velocity.x,first.velocity.y,first.velocity.z);
  for(let step=1;step<=8;step++){
   const sample=fireOrbBackwashSample(first.start+first.duration*step/9,31415,index);
   const speed=Math.hypot(sample.velocity.x,sample.velocity.y,sample.velocity.z);
   assert.ok(sample.active&&sample.velocity.x<0);assert.ok(speed<=previous+1e-12);previous=speed;
   for(const n of [...Object.values(sample.position),...Object.values(sample.velocity),sample.start,sample.duration,sample.life])assert.ok(Number.isFinite(n));
  }
  const time=first.start+first.duration*.35,dt=1e-6,sample=fireOrbBackwashSample(time,31415,index),next=fireOrbBackwashSample(time+dt,31415,index);
  for(const axis of ['x','y','z'] as const){const derivative=(next.position[axis]-sample.position[axis])/dt;assert.ok(Math.abs(derivative-sample.velocity[axis])<3e-4,`${axis} analytic velocity disagrees with finite difference`);}
  assert.equal(fireOrbBackwashSample(FIRE_ORB_IMPACT_TIME+.241,31415,index).active,false);
 }
});
test('hand gather is seeded, inward-only, and absent before and after its short pre-seed window',()=>{
 for(let index=0;index<FIRE_ORB_GATHER_COUNT;index++){
  const spec=fireOrbGatherSpec(31415,index),before=fireOrbGatherSample(spec.start-1e-6,31415,index),first=fireOrbGatherSample(spec.start,31415,index),after=fireOrbGatherSample(spec.start+spec.duration+1e-6,31415,index);
  assert.deepEqual(spec,fireOrbGatherSpec(31415,index));assert.equal(before.active,false);assert.equal(after.active,false);assert.equal(before.life,0);assert.equal(after.life,0);assert.ok(spec.start>=.006&&spec.start<=.058);assert.ok(spec.start+spec.duration<=.27);assert.ok(first.active&&first.radius>=.22-1e-12&&first.radius<=.65+1e-12);
  let previous=first.radius;for(let step=1;step<=10;step++){const sample=fireOrbGatherSample(spec.start+spec.duration*step/10,31415,index);assert.ok(sample.active);assert.ok(sample.radius<=previous+1e-12,'gather radius must never reverse');previous=sample.radius;}
  assert.deepEqual(fireOrbGatherSample(spec.start+spec.duration*.5,31415,index),fireOrbGatherSample(spec.start+spec.duration*.5,31415,index));
 }
});
test('seed contracts before launch and the hit stays separate from the upward burst',()=>{
 const seed=fireOrbStoryState(.2),compressed=fireOrbStoryState(.49),flight=fireOrbStoryState(.56),beforeHit=fireOrbStoryState(.595),hit=fireOrbStoryState(.608),burst=fireOrbStoryState(.8);
 assert.ok(seed.envelopes.seed>0&&seed.renderContract.seed.visible);
 assert.ok(compressed.envelopes.seedScale<.2);
 assert.ok(flight.renderContract.flight.visible&&flight.renderContract.flight.straight);
 assert.ok(flight.renderContract.flight.headOuterDiameters.every((diameter,axis)=>diameter<=[1.15,.72,.72][axis]!*.5));
 assert.equal(beforeHit.renderContract.hit.visible,false);assert.equal(hit.renderContract.hit.visible,true);assert.equal(burst.renderContract.hit.visible,false);
 assert.equal(burst.renderContract.burst.visible,true);assert.equal(burst.renderContract.burst.dominantAxis,'y');assert.ok(burst.renderContract.burst.crownY>=2.3);
 for(const time of [0,3]){const idle=fireOrbStoryState(time);assert.equal(idle.phase,'idle');assert.equal(idle.renderContract.seed.visible,false);assert.equal(idle.renderContract.flight.visible,false);assert.equal(idle.renderContract.hit.visible,false);assert.equal(idle.renderContract.burst.visible,false);}
});
