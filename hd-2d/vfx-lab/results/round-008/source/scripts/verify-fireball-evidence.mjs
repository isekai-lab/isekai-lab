import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'..');
const round=process.argv[2]??'round-006',baseline=process.argv[3]??'round-005';
assert.match(round,/^round-\d{3}$/);assert.match(baseline,/^round-\d{3}$/);
const before=JSON.parse(await readFile(resolve(root,`results/${baseline}/evidence.json`),'utf8'));
const after=JSON.parse(await readFile(resolve(root,`results/${round}/evidence.json`),'utf8'));
assert.deepEqual(after.errors,[]);assert.equal(after.entries.length,16);
let matched=0;
for(const entry of after.entries.filter(x=>x.id!=='fire-orb')){
 const old=before.entries.find(x=>x.id===entry.id);assert.ok(old,entry.id);
 assert.equal(entry.peakTime,old.peakTime,`${entry.id}: peak time unchanged`);
 const shots=x=>[...x.phases,x.sideCapture,x.peakSideCapture,x.thumbnailCapture,...x.motionSamples];
 const a=shots(old),b=shots(entry);assert.equal(a.length,b.length,entry.id);
 for(let i=0;i<a.length;i++){assert.equal(a[i].time,b[i].time,`${entry.id} time ${i}`);assert.equal(a[i].sha256,b[i].sha256,`${entry.id} image ${i}`);matched++;}
}
const fire=after.entries.find(x=>x.id==='fire-orb');
assert.ok(fire.fireBlendRoles,'record actual final material modes in the fire entry');
let lum=0,smoke=0;for(const[role,settings]of Object.entries(fire.fireBlendRoles)){
 if(/smoke/.test(role)){assert.equal(settings.alphaMode,2,role);smoke++;}else{assert.equal(settings.alphaMode,1,role);assert.equal(settings.disableDepthWrite,true,role);lum++;}
}
assert.ok(lum&&smoke,'both luminous and smoke roles are recorded');
let preservedAttackFrames=0;
if(Number(round.slice(6))>=7){
 const old=before.entries.find(x=>x.id==='fire-orb');
 for(const shot of fire.motionSamples.filter(x=>x.time<=.49)){
  const prior=old.motionSamples.find(x=>x.time===shot.time);assert.ok(prior);assert.equal(shot.sha256,prior.sha256,`preserve launch/contact at ${shot.time}`);preservedAttackFrames++;
 }
 assert.equal(preservedAttackFrames,9,'all nine launch/contact observations must remain present');
 assert.equal(fire.fireShellLayers,2,'default to two burning shells');
 if(Number(round.slice(6))>=8){assert.equal(fire.fireStorm,true,'default to rotating storm');assert.equal(fire.peakTime,1.15,'exercise active fire and smoke at the recorded peak');}
}
const result={round,baseline,unchangedRecipes:15,imagesExactlyMatched:matched,preservedAttackFrames,fireActualBlendModes:'luminous ALPHA_ADD; smoke ALPHA_COMBINE',fireLuminousRoleFamilies:lum,fireSmokeRoleFamilies:smoke,passed:true};
await writeFile(resolve(root,`results/${round}/other-recipes-checks.json`),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
