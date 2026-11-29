import { hash } from './math.ts';

export type StrikePoint={x:number;y:number;z:number};
export const LIGHTNING_STRIKE_SAMPLES=[0,.04,.20,.30,.42,.58,.68,.715,.72,.735,.76,.79,.82,.85,.88,.98,1.12,1.45,2.25,3] as const;
export const LIGHTNING_TARGET={head:{x:-.35,y:1.15,z:0},shoulders:{x:-.35,y:.32,z:0},feet:{x:-.35,y:-1.42,z:0}} as const;
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const smooth=(a:number,b:number,x:number)=>{const p=clamp((x-a)/(b-a));return p*p*(3-2*p);};
const window=(a:number,b:number,fade:number,t:number)=>smooth(a,a+fade,t)*(1-smooth(b-fade,b,t));
const point=(x:number,y:number,z:number):StrikePoint=>({x,y,z});

function jagged(seed:number,start:StrikePoint,end:StrikePoint,steps:number,spread:number):StrikePoint[]{
 const out:StrikePoint[]=[];
 for(let i=0;i<=steps;i++){if(i===0){out.push(point(start.x,start.y,start.z));continue;}if(i===steps){out.push(point(end.x,end.y,end.z));continue;}const u=i/steps,w=Math.sin(Math.PI*u),side=(hash(seed,i)-.5)*spread*w,depth=(hash(seed+41,i)-.5)*spread*w;out.push(point(start.x+(end.x-start.x)*u+side,start.y+(end.y-start.y)*u,start.z+(end.z-start.z)*u+depth));}
 return out;
}
export function lightningChannels(seed:number){
 const head=LIGHTNING_TARGET.head,feet=LIGHTNING_TARGET.feet;
 const top=point(-.08+(hash(seed,1)-.5)*.32,3.25,.10+(hash(seed,2)-.5)*.45);
 const main=jagged(seed+101,top,head,10,.36).concat(jagged(seed+157,head,feet,8,.18).slice(1));
 const leader=jagged(seed+211,top,point(head.x+.04,1.62,head.z),6,.22);
 const secondary=jagged(seed+317,point(head.x-.18,.92,.06),feet,6,.14);
 const branches=[
  jagged(seed+401,main[2]!,point(main[2]!.x-.62,2.36,main[2]!.z+.32),3,.13),
  jagged(seed+433,main[4]!,point(main[4]!.x+.55,1.88,main[4]!.z-.46),3,.12),
  jagged(seed+467,main[8]!,point(main[8]!.x-.42,.94,main[8]!.z+.38),3,.10),
 ];
 const ground=[
  jagged(seed+503,feet,point(feet.x+.68,-1.425,feet.z-.31),4,.10),
  jagged(seed+557,feet,point(feet.x-.55,-1.425,feet.z+.42),4,.09),
  jagged(seed+601,feet,point(feet.x+.24,-1.425,feet.z+.71),4,.09),
 ];
 const body=[
  jagged(seed+701,point(head.x,head.y,head.z-.27),point(head.x+.22,.10,head.z-.30),4,.055),
  jagged(seed+733,point(head.x-.12,.62,head.z-.29),point(feet.x,feet.y,feet.z-.22),5,.05),
  jagged(seed+769,point(head.x+.30,.22,head.z-.27),point(head.x-.18,-.72,head.z-.25),4,.045),
 ];
 return {main,leader,secondary,branches,ground,body};
}
export function lightningSpark(seed:number,index:number,time:number){
 const origin=index%3===0?LIGHTNING_TARGET.head:index%3===1?LIGHTNING_TARGET.feet:LIGHTNING_TARGET.shoulders;
 const start=.72+(index%4)*.008,duration=.26+(index%3)*.035,age=time-start,active=age>=0&&age<=duration,u=clamp(age/duration),angle=hash(seed+811,index)*Math.PI*2,side=.16+hash(seed+853,index)*.55;
 return {position:point(origin.x+Math.cos(angle)*side*u,origin.y+(.16+hash(seed+887,index)*.46)*u-.9*u*u,origin.z+Math.sin(angle)*side*u),scale:(1-u)*(.45+hash(seed+919,index)*.65),active};
}
export function lightningStrikeState(time:number,seed=31415){
 const cast=window(.04,.30,.055,time),contact=window(.42,.58,.05,time),leader=window(.58,.70,.035,time),main=window(.72,.80,.012,time),restrike=window(.84,.885,.010,time),crawl=window(.73,1.12,.035,time),ground=window(.72,.96,.02,time);
 const reaction=main*.92+restrike*.48;
 return {time,seed,cast,contact,leader,main,restrike,crawl,ground,reaction,contacted:main>0||restrike>0,light:main*2.65+restrike*1.25,channels:{main:main>0,secondary:restrike>0,leader:leader>0},target:LIGHTNING_TARGET};
}
