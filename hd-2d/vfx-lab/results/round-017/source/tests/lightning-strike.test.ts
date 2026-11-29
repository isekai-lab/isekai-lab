import test from 'node:test';
import assert from 'node:assert/strict';
import { LIGHTNING_STRIKE_SAMPLES, LIGHTNING_TARGET, lightningChannels, lightningSpark, lightningStrikeState } from '../src/lightning-strike.ts';

test('lightning strike is finite, deterministic, and has a dark gap before its restrike',()=>{
 assert.ok(LIGHTNING_STRIKE_SAMPLES.length<=32);
 assert.deepEqual(lightningChannels(31415),lightningChannels(31415));
 const channels=lightningChannels(31415),last=<T>(items:T[])=>items.at(-1)!;
 assert.deepEqual(last(channels.main),LIGHTNING_TARGET.feet);
 assert.deepEqual(last(channels.leader),{x:LIGHTNING_TARGET.head.x+.04,y:1.62,z:LIGHTNING_TARGET.head.z});
 assert.deepEqual(channels.secondary[0],{x:LIGHTNING_TARGET.head.x-.18,y:.92,z:.06});
 assert.deepEqual(last(channels.secondary),LIGHTNING_TARGET.feet);
 assert.equal(lightningStrikeState(0).contacted,false);
 assert.equal(lightningStrikeState(.715).reaction,0);
 assert.ok(lightningStrikeState(.735).main>0);
 assert.equal(lightningStrikeState(.82).main,0);
 assert.equal(lightningStrikeState(.82).restrike,0);
 assert.ok(lightningStrikeState(.85).restrike>0);
 assert.equal(lightningStrikeState(3).main,0);
 assert.ok(lightningStrikeState(.735).localArcs.some(arc=>arc.active));
 assert.ok(lightningStrikeState(.85).sparks.some(spark=>spark.active));
 assert.ok(lightningStrikeState(.98).localArcs.every(arc=>!arc.active));
 assert.deepEqual(lightningSpark(31415,4,.88),lightningSpark(31415,4,.88));
 assert.equal(lightningSpark(31415,0,.70).active,false);
 assert.equal(lightningSpark(31415,0,1.1).active,false);
});
