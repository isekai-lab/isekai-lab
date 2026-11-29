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
const roundNumber=Number(round.slice(6));let preservedAttackFrames=0,preservedAftermathFrames=0;
if(roundNumber>=7&&roundNumber<=8){
 const old=before.entries.find(x=>x.id==='fire-orb');
 for(const shot of fire.motionSamples.filter(x=>x.time<=.49)){
  const prior=old.motionSamples.find(x=>x.time===shot.time);assert.ok(prior);assert.equal(shot.sha256,prior.sha256,`preserve launch/contact at ${shot.time}`);preservedAttackFrames++;
 }
 assert.equal(preservedAttackFrames,9,'all nine launch/contact observations must remain present');
 assert.equal(fire.fireShellLayers,2,'default to two burning shells');
 if(roundNumber>=8){assert.equal(fire.fireStorm,true,'default to rotating storm');assert.equal(fire.peakTime,1.15,'exercise active fire and smoke at the recorded peak');}
}
if(roundNumber===9){
 const old=before.entries.find(x=>x.id==='fire-orb');
 for(const time of [.72,.9,1.15,1.55,2.25,3]){const shot=fire.motionSamples.find(x=>x.time===time),prior=old.motionSamples.find(x=>x.time===time);assert.ok(shot&&prior);assert.equal(shot.sha256,prior.sha256,`preserve accepted burn/smoke at ${time}`);preservedAftermathFrames++;}
 assert.equal(fire.flightLayers,2,'default to two flying flame layers');assert.equal(fire.impactBackwash,true,'default to fine impact backwash');
 assert.equal(fire.fireShellLayers,2);assert.equal(fire.fireStorm,true);assert.equal(fire.peakTime,1.15);
}
let storyChecks;
if(roundNumber===11){
 const old=before.entries.find(x=>x.id==='fire-orb');
 const captures=x=>[...x.phases.map((s,i)=>({...s,key:`phase-${i}`})),{...x.sideCapture,key:'side',time:1.25},{...x.peakSideCapture,key:'peak-side',time:x.peakTime},{...x.thumbnailCapture,key:'thumbnail',time:x.peakTime},...x.motionSamples.filter(s=>s.time>=.52).map(s=>({...s,key:`motion-${s.time}`}))];
 const a=captures(old),b=captures(fire);assert.equal(a.length,22);assert.equal(b.length,22);
 for(let i=0;i<a.length;i++){assert.equal(b[i].key,a[i].key);assert.equal(b[i].time,a[i].time);assert.equal(b[i].sha256,a[i].sha256,`preserve fire after launch ${a[i].key}`);preservedAftermathFrames++;}
 assert.equal(fire.motionSamples.length,25);assert.ok(fire.motionSamples.some(s=>s.time===.02));assert.ok(fire.motionSamples.some(s=>s.time===.12));
 const at=(entry,time)=>entry.motionSamples.find(s=>s.time===time).storyState;
 const part=(entry,time,role)=>at(entry,time).parts.find(p=>p.role===role);
 const seed=part(fire,.2,'orb-seed-flame'),prior=part(old,.2,'orb-seed-flame');assert.ok(seed.visibility>0&&seed.isVisible);
 const height=p=>p.bounds.maximumWorld[1]-p.bounds.minimumWorld[1];assert.ok(height(seed)<=height(prior)*.55,'actual seed is about half height or less');
 const core=part(fire,.49,'orb-compression-core');assert.ok(core.isVisible&&core.visibility>0);assert.ok(core.bounds.minimumWorld[1]>.31,'warm core clears palm');
 const early=at(fire,.02),later=at(fire,.08),late=at(fire,.49);assert.equal(early.envelopes.seed,0,'gather can precede seed');
 assert.ok(early.gather.some(s=>s.active),'gather exists before seed');assert.equal(later.gather.length,18);
 const gatherPart=part(fire,.08,'orb-seed-gather');assert.ok(gatherPart.isVisible&&gatherPart.visibility>0);assert.equal(gatherPart.vertices,144);assert.equal(gatherPart.indices,216);assert.equal(gatherPart.alphaMode,1);assert.equal(gatherPart.disableDepthWrite,true);
 let approaching=0;for(let i=0;i<early.gather.length;i++){const a=early.gather[i],b=later.gather[i];if(a.active&&b.active){assert.ok(b.radius<a.radius,'actual recorded particle moves inward');approaching++;}}
 assert.ok(approaching>0);assert.ok(late.gather.every(s=>!s.active),'gather ends before compression');
 storyChecks={recordedSamples:25,preservedPostLaunchCaptures:22,seedHeightRatio:height(seed)/height(prior),coreClearsPalm:true,gatherParticles:18,gatherMeshes:1,gatherVertices:144,gatherIndices:216,particlesObservedApproaching:approaching,limit:'Palette, occlusion and spark readability require image review.'};
}
if(roundNumber===10){
 const times=[0,.08,.2,.36,.44,.49,.515,.52,.535,.55,.56,.58,.595,.6,.608,.625,.68,.8,.94,1.25,1.55,2.25,3];
 assert.deepEqual(fire.motionSamples.map(x=>x.time),times,'all 23 authored story observations');
 assert.equal(fire.peakTime,.8);assert.equal(fire.flightLayers,2);assert.equal(fire.fireShellLayers,2);assert.equal(fire.impactBackwash,true);assert.equal(fire.fireStorm,true);
 // Inspect actual per-sample state rather than accepting descriptive labels.
 const states=fire.motionSamples.map(x=>x.storyState);assert.ok(states.every(Boolean),'every fire frame records its story state');
 const at=t=>states[times.indexOf(t)];
 assert.ok(at(.2).envelopes.seed>0,'upright seed is alive before compression');
 assert.ok(at(.49).envelopes.seedScale<at(.2).envelopes.seedScale,'seed contracts sharply');
 assert.ok(at(.56).renderContract.flight.visible,'tiny projectile is in flight');
 const r9=[1.15,.72,.72],diameters=at(.56).renderContract.flight.headOuterDiameters;
 assert.equal(diameters.length,3);diameters.forEach((d,i)=>assert.ok(d>0&&d<=r9[i]*.5,`head axis ${i} below half R9`));
 assert.equal(at(.56).renderContract.flight.straight,true);
 assert.ok(!at(.595).renderContract.hit.visible,'flash must not precede contact');
 assert.ok(at(.608).renderContract.hit.visible,'explicit short impact is visible');
 assert.ok(!at(.8).renderContract.hit.visible,'flash ends before upward eruption peak');
 assert.ok(at(.8).renderContract.burst.visible);assert.equal(at(.8).renderContract.burst.dominantAxis,'y');
 assert.ok(at(.8).renderContract.burst.crownY>2,'flame crown spreads above the head');
 const visibleParts=t=>at(t).parts.filter(p=>p.isVisible&&p.visibility>0);
 const seed=visibleParts(.2).find(p=>p.role==='orb-seed-flame'),compressed=visibleParts(.49).find(p=>p.role==='orb-seed-flame');
 assert.ok(seed&&compressed);assert.ok(compressed.scaling.every((v,i)=>v<seed.scaling[i]),'actual seed mesh contracts on all axes');
 const core=visibleParts(.49).find(p=>p.role==='orb-compression-core');assert.ok(core,'actual hot compression kernel is visible');
 assert.ok(core.bounds.minimumWorld[1]>.31,'compression kernel clears the reference palm instead of being buried inside it');
 const shells=visibleParts(.56).filter(p=>p.role.startsWith('orb-flight-shell-'));assert.equal(shells.length,2,'both actual projectile shells are visible');
 const outer=shells.find(p=>p.role.endsWith('outer'));outer.scaling.forEach((d,i)=>assert.ok(d<=r9[i]*.5,'actual projectile mesh below half size'));
 assert.ok(!at(.56).parts.some(p=>p.role==='orb-flow'||p.role==='orb-flow-cross'),'old broad head planes removed');
 assert.ok(visibleParts(.608).some(p=>p.role==='orb-hit-flash'),'actual contact flash is visible');
 assert.ok(!visibleParts(.595).some(p=>p.role==='orb-hit-flash'),'actual flash absent before impact');
 const crown=visibleParts(.8).filter(p=>p.role==='orb-impact-flame');assert.ok(crown.length>1);assert.ok(crown.some(p=>p.bounds.maximumWorld[1]>2),'actual flame bounds extend above target head');
 assert.equal(fire.motionSamples[0].sha256,fire.motionSamples.at(-1).sha256,'caster and stage restore at loop endpoints');
 storyChecks={recordedSamples:23,headDiameterRatios:outer.scaling.map((d,i)=>d/r9[i]),seedContracts:true,contactFlashSeparate:true,upwardCrownY:Math.max(...crown.map(p=>p.bounds.maximumWorld[1])),actualPartTransformsAndBounds:'checked; bounds do not certify transparent flame silhouette'};
}
const result={round,baseline,unchangedRecipes:15,imagesExactlyMatched:matched,preservedAttackFrames,preservedAftermathFrames,...(storyChecks?{storyChecks}:{}),fireActualBlendModes:'luminous ALPHA_ADD; smoke ALPHA_COMBINE',fireLuminousRoleFamilies:lum,fireSmokeRoleFamilies:smoke,passed:true};
await writeFile(resolve(root,`results/${round}/other-recipes-checks.json`),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
