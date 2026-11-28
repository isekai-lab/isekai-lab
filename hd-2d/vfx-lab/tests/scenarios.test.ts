import test from 'node:test';
import assert from 'node:assert/strict';
import { entries } from '../src/catalog.ts';
import { scenarios,scenarioFor } from '../src/scenarios.ts';
test('every catalog spell has its own scenario rather than falling back to another spell',()=>{
 assert.deepEqual(Object.keys(scenarios).sort(),entries.map(x=>x.id).sort());
 assert.equal(new Set(Object.values(scenarios).map(x=>x.title)).size,entries.length);
 for(const entry of entries){const story=scenarioFor(entry.id);assert.equal(story,scenarios[entry.id]);assert.ok(story.intent&&story.shape&&story.motion);assert.ok(story.beats.length>=4);assert.ok(story.beats.every((b,i,a)=>Number.isFinite(b.time)&&b.time>=0&&b.time<=3&&(!i||b.time>a[i-1].time)));}
});
