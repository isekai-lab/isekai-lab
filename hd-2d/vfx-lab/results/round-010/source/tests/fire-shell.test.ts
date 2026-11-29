import test from 'node:test';
import assert from 'node:assert/strict';
import { fireFlightShellLayout, fireShellFollowOffset, fireShellLayout } from '../src/fire-shell.ts';

test('dual fire shells are finite, nested, and use distinct flow directions',()=>{
 const [inner,outer]=fireShellLayout(2);
 assert.equal(inner.role,'orb-fire-shell-inner');
 assert.equal(outer.role,'orb-fire-shell-outer');
 for(let axis=0;axis<3;axis++) assert.ok(outer.diameters[axis]!>inner.diameters[axis]!);
 assert.ok(inner.flow*outer.flow<0);
 assert.ok([...inner.diameters,...outer.diameters,inner.flow,outer.flow].every(Number.isFinite));
});
test('flight shells are at most half the R9 size on every axis',()=>{
 const shells=fireFlightShellLayout(2),r9=[[.88,.56,.56],[1.15,.72,.72]];
 shells.forEach((shell,index)=>shell.diameters.forEach((diameter,axis)=>assert.ok(diameter<=r9[index]![axis]!*.5)));
});
test('shell follow offset remains finite and matches an unanchored reaction endpoint',()=>{
 const offset=fireShellFollowOffset(.8,.34);
 assert.ok(Math.abs(offset.x-.418)<1e-12);
 assert.ok(Math.abs(offset.y+.1652)<1e-12);
 assert.equal(offset.z,0);
 assert.ok(offset.asArray().every(Number.isFinite));
});
