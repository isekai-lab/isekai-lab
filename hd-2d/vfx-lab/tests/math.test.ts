import test from 'node:test'; import assert from 'node:assert/strict';
import { effectLife, FIRE_ORB_IMPACT_TIME, FIRE_ORB_TARGET, fireOrbTrajectory, hash, particleSample, pulse } from '../src/math.ts';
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
test('fire orb speed never decreases through the final 0.15 seconds', () => {
  const dt=.01,speeds:number[]=[];
  for(let t=FIRE_ORB_IMPACT_TIME-.15;t<FIRE_ORB_IMPACT_TIME-.0001;t+=dt){
    const a=fireOrbTrajectory(t),b=fireOrbTrajectory(Math.min(FIRE_ORB_IMPACT_TIME,t+dt));
    speeds.push(Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)/dt);
  }
  for(let i=1;i<speeds.length;i++) assert.ok(speeds[i]>=speeds[i-1]-1e-9,`${speeds[i]} fell below ${speeds[i-1]}`);
});
