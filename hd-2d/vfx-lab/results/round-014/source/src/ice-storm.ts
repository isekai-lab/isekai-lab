import { clamp01, hash } from './math.ts';

export const ICE_STORM_TIMES={gatherStart:.006,nucleus:.20,compressionStart:.32,compressionPeak:.49,launch:.52,impact:.60,assembleEnd:.78,holdEnd:.94,rupture:1.0,peak:1.04,fragmentEnd:1.9,fadeEnd:2.7} as const;
export const ICE_STORM_START={x:-2.42,y:.36,z:-.20} as const;
export const ICE_STORM_TARGET={x:-.35,y:.20,z:-.20} as const;
export const ICE_STORM_GATHER_COUNT=16,ICE_STORM_CELL_COUNT=10,ICE_STORM_CRACK_COUNT=10,ICE_STORM_FROST_COUNT=36;
export const ICE_STORM_HULL_CENTER={x:ICE_STORM_TARGET.x,y:.025,z:ICE_STORM_TARGET.z} as const;
const CELL_PART_START=22,CRACK_PART_START=32,FROST_PART_START=42;
const smooth=(a:number,b:number,t:number)=>{const p=clamp01((t-a)/(b-a));return p*p*(3-2*p);};
type Point3={x:number;y:number;z:number};
const yBoundary=(seed:number,boundary:number)=>boundary===0?-1:boundary===2?1:.015+(hash(seed+1181,boundary)-.5)*.055;
const thetaBoundary=(seed:number,boundary:number)=>{const wrapped=boundary%5,theta=-Math.PI*.52+wrapped*Math.PI*2/5+(hash(seed+1187,wrapped)-.5)*.12;return boundary===5?theta+Math.PI*2:theta;};
const ringY=(seed:number,yEdge:number,thetaEdge:number)=>yEdge===0?-1.55:yEdge===2?1.49+(hash(seed+1207,thetaEdge%5)-.5)*.14:ICE_STORM_HULL_CENTER.y+(hash(seed+1211,thetaEdge%5)-.5)*.24;
const hullPoint=(seed:number,yEdge:number,thetaEdge:number,inner=false):Point3=>{const yn=yBoundary(seed,yEdge),theta=thetaBoundary(seed,thetaEdge),wrappedTheta=thetaEdge%5,cross=.68+.32*Math.cos(yn*Math.PI*.5),bulge=.95+hash(seed+1193,yEdge*11+wrappedTheta)*.1,x=1.2*cross*Math.cos(theta)*bulge,y=ringY(seed,yEdge,thetaEdge),z=.92*cross*Math.sin(theta)*(1.03+(hash(seed+1199,yEdge*11+wrappedTheta)-.5)*.1),inset=inner?.79:1,yInset=inner?.9:1;return{x:ICE_STORM_HULL_CENTER.x+x*inset,y:ICE_STORM_HULL_CENTER.y+(y-ICE_STORM_HULL_CENTER.y)*yInset,z:ICE_STORM_HULL_CENTER.z+z*inset};};
const hullApex=(seed:number,inner=false):Point3=>{const x=ICE_STORM_HULL_CENTER.x+(hash(seed+1217,0)-.5)*.16,z=ICE_STORM_HULL_CENTER.z+(hash(seed+1229,0)-.5)*.14;return inner?{x:ICE_STORM_HULL_CENTER.x+(x-ICE_STORM_HULL_CENTER.x)*.65,y:1.61,z:ICE_STORM_HULL_CENTER.z+(z-ICE_STORM_HULL_CENTER.z)*.65}:{x,y:1.8+(hash(seed+1230,0)-.5)*.08,z};};
const mixPoint=(a:Point3,b:Point3,t:number):Point3=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t});
const bilinear=(p0:Point3,p1:Point3,p2:Point3,p3:Point3,u:number,v:number)=>mixPoint(mixPoint(p0,p1,u),mixPoint(p3,p2,u),v);
export function iceStormHullCellGeometry(seed:number,index:number){
 const band=Math.floor(index/5),sector=index%5,outerCorners=[hullPoint(seed,band,sector),hullPoint(seed,band,sector+1),hullPoint(seed,band+1,sector+1),hullPoint(seed,band+1,sector)],innerCorners=[hullPoint(seed,band,sector,true),hullPoint(seed,band,sector+1,true),hullPoint(seed,band+1,sector+1,true),hullPoint(seed,band+1,sector,true)],outer=band===1?[outerCorners[0]!,outerCorners[1]!,outerCorners[2]!,hullApex(seed),outerCorners[3]!]:outerCorners,inner=band===1?[innerCorners[0]!,innerCorners[1]!,innerCorners[2]!,hullApex(seed,true),innerCorners[3]!]:innerCorners,world=[...outer,...inner],count=outer.length,closedCenter=world.reduce((sum,p)=>({x:sum.x+p.x/world.length,y:sum.y+p.y/world.length,z:sum.z+p.z/world.length}),{x:0,y:0,z:0}),positions=world.flatMap(p=>[p.x-closedCenter.x,p.y-closedCenter.y,p.z-closedCenter.z]),indices:number[]=[];
 for(let i=1;i<count-1;i++){indices.push(0,i,i+1,count,count+i+1,count+i);}for(let i=0;i<count;i++){const next=(i+1)%count;indices.push(i,count+i,count+next,i,count+next,next);}
 const surfacePoint=(u:number,v:number)=>{const p=bilinear(outerCorners[0]!,outerCorners[1]!,outerCorners[2]!,outerCorners[3]!,u,v),dx=p.x-ICE_STORM_HULL_CENTER.x,dy=p.y-ICE_STORM_HULL_CENTER.y,dz=p.z-ICE_STORM_HULL_CENTER.z,length=Math.hypot(dx,dy,dz)||1;return{x:p.x-closedCenter.x+dx/length*.012,y:p.y-closedCenter.y+dy/length*.012,z:p.z-closedCenter.z+dz/length*.012};},junction=surfacePoint(.5,.52),crackBranches=[[surfacePoint(.12,.18),surfacePoint(.3,.34),junction,surfacePoint(.7,.7),surfacePoint(.86,.84)],[junction,surfacePoint(.3,.7),surfacePoint(.18,.82)],[junction,surfacePoint(.72,.4),surfacePoint(.88,.28)]];
 return {index,band,sector,closedCenter,positions,indices,outerCorners,outerPolygon:outer,crackPath:crackBranches[0]!,crackBranches};
}

export function iceStormTrajectory(time:number){
 const u=clamp01((time-ICE_STORM_TIMES.launch)/(ICE_STORM_TIMES.impact-ICE_STORM_TIMES.launch));
 const flight=time>=ICE_STORM_TIMES.launch&&time<ICE_STORM_TIMES.impact;
 return {x:ICE_STORM_START.x+(ICE_STORM_TARGET.x-ICE_STORM_START.x)*u,y:ICE_STORM_START.y,z:ICE_STORM_START.z,progress:u,inFlight:flight,impacted:time>=ICE_STORM_TIMES.impact,velocity:{x:(ICE_STORM_TARGET.x-ICE_STORM_START.x)/(ICE_STORM_TIMES.impact-ICE_STORM_TIMES.launch),y:0,z:0}};
}
export function iceStormGatherSample(time:number,seed:number,index:number){
 const start=ICE_STORM_TIMES.gatherStart+hash(seed+811,index)*.075,duration=.15+hash(seed+823,index)*.105,age=time-start,u=clamp01(age/duration),active=age>=0&&age<=duration,angle=hash(seed+827,index)*Math.PI*2,radius=.18+hash(seed+829,index)*.36;
 const inward=1-u*u;
 return {start,duration,age,u,active,life:active?(1-u)*(1-u*.25):0,position:{x:ICE_STORM_START.x+Math.cos(angle)*radius*inward,y:ICE_STORM_START.y+(hash(seed+831,index)-.5)*.34*inward,z:ICE_STORM_START.z+Math.sin(angle)*radius*.65*inward}};
}
export function iceStormPhase(time:number){
 return time<ICE_STORM_TIMES.gatherStart?'idle':time<ICE_STORM_TIMES.compressionStart?'nucleus-forming':time<ICE_STORM_TIMES.launch?'compression':time<ICE_STORM_TIMES.impact?'flight':time<ICE_STORM_TIMES.assembleEnd?'enclosure-assembling':time<ICE_STORM_TIMES.holdEnd?'enclosed':time<ICE_STORM_TIMES.rupture?'cracking':time<ICE_STORM_TIMES.fragmentEnd?'shattered':'fade';
}
export function iceStormCellSample(time:number,seed:number,index:number){
 const closedCenter=iceStormHullCellGeometry(seed,index).closedCenter;
 const angle=index*Math.PI*2/ICE_STORM_CELL_COUNT+(hash(seed+1231,index)-.5)*.32,vertical=(index%5-2)*.3+(hash(seed+1237,index)-.5)*.24,distance=1.35+hash(seed+1249,index)*.55,incoming={x:Math.cos(angle)*distance,y:vertical,z:Math.sin(angle)*distance};
 const raw=clamp01((time-ICE_STORM_TIMES.impact)/(ICE_STORM_TIMES.assembleEnd-ICE_STORM_TIMES.impact)),assemble=raw*raw*(3-2*raw),assembleRate=time>ICE_STORM_TIMES.impact&&time<ICE_STORM_TIMES.assembleEnd?6*raw*(1-raw)/(ICE_STORM_TIMES.assembleEnd-ICE_STORM_TIMES.impact):0;
 const outwardRaw={x:closedCenter.x-ICE_STORM_HULL_CENTER.x,y:closedCenter.y-ICE_STORM_HULL_CENTER.y,z:closedCenter.z-ICE_STORM_HULL_CENTER.z},outwardLength=Math.hypot(outwardRaw.x,outwardRaw.y,outwardRaw.z)||1,outwardClamped={x:outwardRaw.x/outwardLength,y:Math.max(-.32,outwardRaw.y/outwardLength),z:outwardRaw.z/outwardLength},outwardClampedLength=Math.hypot(outwardClamped.x,outwardClamped.y,outwardClamped.z)||1,outward={x:outwardClamped.x/outwardClampedLength,y:outwardClamped.y/outwardClampedLength,z:outwardClamped.z/outwardClampedLength},speed=9.4+hash(seed+1259,index)*2.6,lift=.25+hash(seed+1277,index)*.55;
 const initialVelocity={x:outward.x*speed,y:outward.y*speed+lift,z:outward.z*speed},ruptureAge=Math.max(0,time-ICE_STORM_TIMES.rupture),drag=5.5,travel=(1-Math.exp(-drag*ruptureAge))/drag,gravity=10,assemblingPosition={x:closedCenter.x+incoming.x*(1-assemble),y:closedCenter.y+incoming.y*(1-assemble),z:closedCenter.z+incoming.z*(1-assemble)};
 const position=time<ICE_STORM_TIMES.rupture?assemblingPosition:{x:closedCenter.x+initialVelocity.x*travel,y:closedCenter.y+initialVelocity.y*travel-.5*gravity*ruptureAge*ruptureAge,z:closedCenter.z+initialVelocity.z*travel};
 const velocity=time<ICE_STORM_TIMES.assembleEnd?{x:-incoming.x*assembleRate,y:-incoming.y*assembleRate,z:-incoming.z*assembleRate}:time<ICE_STORM_TIMES.rupture?{x:0,y:0,z:0}:{x:initialVelocity.x*Math.exp(-drag*ruptureAge),y:initialVelocity.y*Math.exp(-drag*ruptureAge)-gravity*ruptureAge,z:initialVelocity.z*Math.exp(-drag*ruptureAge)};
 const crack=smooth(ICE_STORM_TIMES.holdEnd,.98,time)*.35+smooth(.98,ICE_STORM_TIMES.rupture,time)*.65,fade=time<ICE_STORM_TIMES.rupture?1:1-smooth(1.25,ICE_STORM_TIMES.fragmentEnd,time),life=time<ICE_STORM_TIMES.impact?0:time<ICE_STORM_TIMES.assembleEnd?assemble:fade;
 const closedRotation={x:0,y:0,z:0},incomingRotation={x:incoming.z*.55,y:incoming.x*.42,z:incoming.y*.38},spin={x:(hash(seed+1297,index)-.5)*5.2,y:(hash(seed+1301,index)-.5)*6.4,z:(hash(seed+1303,index)-.5)*5.6};
 const rotation=time<ICE_STORM_TIMES.rupture?{x:incomingRotation.x+(closedRotation.x-incomingRotation.x)*assemble,y:incomingRotation.y+(closedRotation.y-incomingRotation.y)*assemble,z:incomingRotation.z+(closedRotation.z-incomingRotation.z)*assemble}:{x:closedRotation.x+spin.x*ruptureAge,y:closedRotation.y+spin.y*ruptureAge,z:closedRotation.z+spin.z*ruptureAge};
 return {sourceHullId:`ice-hull-${index}`,partId:CELL_PART_START+index,index,phase:iceStormPhase(time),closedCenter,position,velocity,initialVelocity,rotation,assemble,crack,active:life>0,life};
}
export function iceStormCrackSample(time:number,seed:number,index:number){
 const cell=iceStormCellSample(time,seed,index),pre=smooth(ICE_STORM_TIMES.holdEnd,.98,time)*.35+smooth(.98,ICE_STORM_TIMES.rupture,time)*.65,after=smooth(ICE_STORM_TIMES.rupture,1.012,time)*(1-smooth(1.08,1.14,time))*.68,amount=Math.max(pre*(1-smooth(ICE_STORM_TIMES.rupture,1.035,time)),after);
 return {sourceHullId:cell.sourceHullId,partId:CRACK_PART_START+index,index,phase:cell.phase,closedCenter:cell.closedCenter,position:cell.position,velocity:cell.velocity,crack:amount,active:amount>0,life:amount};
}
export function iceStormFrostSample(time:number,seed:number,index:number){
 const start=ICE_STORM_TIMES.rupture+hash(seed+1409,index)*.04,duration=.32+hash(seed+1423,index)*.48,age=time-start,u=clamp01(age/duration),active=age>=0&&age<duration,angle=index*Math.PI*2/ICE_STORM_FROST_COUNT+(hash(seed+1427,index)-.5)*.5,speed=4.8+hash(seed+1429,index)*5.1,origin={x:ICE_STORM_HULL_CENTER.x+(hash(seed+1433,index)-.5)*1.6,y:ICE_STORM_HULL_CENTER.y-1.25+hash(seed+1439,index)*2.7,z:ICE_STORM_HULL_CENTER.z+(hash(seed+1447,index)-.5)*1.25},flightAge=Math.max(0,age),rise=.8+hash(seed+1451,index)*3.2,velocity={x:Math.cos(angle)*speed,y:rise-8.5*flightAge,z:Math.sin(angle)*speed};
 return {sourceHullId:`ice-hull-${index%ICE_STORM_CELL_COUNT}`,partId:FROST_PART_START+index,index,start,duration,age,u,active,life:active?(1-u)*(.42+(index%6===0?.38:.22)):0,position:{x:origin.x+Math.cos(angle)*speed*flightAge,y:origin.y+rise*flightAge-4.25*flightAge*flightAge,z:origin.z+Math.sin(angle)*speed*flightAge},velocity};
}
export function iceStormState(time:number,seed=31415){
 const gather=Array.from({length:ICE_STORM_GATHER_COUNT},(_,index)=>iceStormGatherSample(time,seed,index)),cells=Array.from({length:ICE_STORM_CELL_COUNT},(_,index)=>iceStormCellSample(time,seed,index)),cracks=Array.from({length:ICE_STORM_CRACK_COUNT},(_,index)=>iceStormCrackSample(time,seed,index)),frost=Array.from({length:ICE_STORM_FROST_COUNT},(_,index)=>iceStormFrostSample(time,seed,index));
 const nucleus=smooth(.08,ICE_STORM_TIMES.nucleus,time)*(1-smooth(.515,ICE_STORM_TIMES.launch,time)),compression=smooth(ICE_STORM_TIMES.compressionStart,ICE_STORM_TIMES.compressionPeak,time)*(1-smooth(.515,ICE_STORM_TIMES.launch,time)),enclosure=smooth(ICE_STORM_TIMES.impact,ICE_STORM_TIMES.assembleEnd,time)*(1-smooth(ICE_STORM_TIMES.rupture,1.12,time)),freeze=smooth(ICE_STORM_TIMES.impact,ICE_STORM_TIMES.assembleEnd,time)*(1-smooth(ICE_STORM_TIMES.rupture,1.04,time)),reaction=smooth(ICE_STORM_TIMES.rupture,1.04,time)*(1-smooth(1.18,1.52,time));
 return {phase:iceStormPhase(time),nucleus,compression,enclosure,storm:Math.max(enclosure,reaction),freeze,reaction,trajectory:iceStormTrajectory(time),gather,cells,cracks,frost,hull:{center:ICE_STORM_HULL_CENTER,cellCount:ICE_STORM_CELL_COUNT,closed:time>=ICE_STORM_TIMES.assembleEnd&&time<ICE_STORM_TIMES.rupture,fit:{minimumY:-1.55,maximumY:1.84,outerRadiusX:1.2,outerRadiusZ:.92}},renderContract:{alphaModes:{glints:1,cells:2},gather:{count:ICE_STORM_GATHER_COUNT,finite:true},cells:{count:ICE_STORM_CELL_COUNT,finite:true,closedMeshes:true,sharedHullSeams:true,integratedRoof:true,samePiecesThroughRupture:true},cracks:{count:ICE_STORM_CRACK_COUNT,finite:true,sourceLinked:true,onHullSurface:true},frost:{count:ICE_STORM_FROST_COUNT,finite:true,sourceLinked:true}}};
}
export const ICE_STORM_EVIDENCE_SAMPLES=[0,.02,.08,.12,.20,.32,.44,.49,.515,.52,.535,.55,.56,.58,.595,.60,.608,.625,.68,.78,.86,.94,.98,1.0,1.04,1.08,1.16,1.65,2.25,3] as const;
