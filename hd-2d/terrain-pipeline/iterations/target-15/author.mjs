import{readFile,writeFile}from'node:fs/promises';import{resolve}from'node:path';import{sampleCaveAir}from'../../src/cave-volume.ts';
const here=import.meta.dirname,spec=JSON.parse(await readFile(resolve(here,'../target-14/cave-integrated.agent.json'),'utf8')),cave=spec.layers.find(l=>l.type==='cave-volume'),base=structuredClone(cave),seed=spec.seed;
const R=[Math.sin(2),Math.cos(2)],F=[-Math.cos(2),Math.sin(2)],yaw=Math.atan2(R[1],R[0]),round=n=>+n.toFixed(5),point=(u,y,d)=>[round(21+R[0]*u+F[0]*d),round(y),round(17+R[1]*u+F[1]*d)];
const rand=n=>{const v=Math.sin(n*17.127+seed)*43758.5453;return v-Math.floor(v);};
cave.viewCores=[
 {id:'view-main-interior',path:[spec.sceneView.perspective.position,[49,-5,75]],radii:[1.65,1.15,1.65]},
 {id:'view-altar',path:[spec.sceneView.perspective.position,[16.5,4.05,20.5]],radii:[.8,.65,.8]},
 {id:'view-bridge',path:[spec.sceneView.perspective.position,[26.3,1.95,14.9]],radii:[.8,.65,.8]},
 {id:'view-distant-opening',path:[[28.5,3,32],[40,-.3,53],[51,-7,83]],radii:[3.4,1.8,3.4]},
];
cave.surfaceRelief={scale:.75,floorAmplitude:.18,wallAmplitude:.35,ceilingAmplitude:.45,ridged:.6,protection:.35};
const volumes=[],anchors=[];
const box=(id,u,cy,d,hu,hy,hd,angle,roundness=.22)=>{const v={id,center:point(u,cy,d),halfSize:[round(hu),round(hy),round(hd)],roundness:Math.min(roundness,hu,hy,hd),yaw:round(angle)};volumes.push(v);return v;};
function roofAt(u,d){const p=point(u,0,d);let last=20;for(let y=19.75;y>=6;y-=.25){if(sampleCaveAir(base,p[0],y,p[2],seed)<-.02){let lo=y,hi=last;for(let i=0;i<12;i++){const m=(lo+hi)/2;if(sampleCaveAir(base,p[0],m,p[2],seed)<0)lo=m;else hi=m;}return(lo+hi)/2;}last=y;}return null;}
// Hanging groups have overlapping root / broken middle / smaller tip in the SAME rock field.
const sites=[[-13,13],[-4,17],[7,17],[16,20],[-18,24],[-10,28],[0,28],[12,31],[21,32],[-16,39],[-6,43],[5,45],[16,47],[-12,54]];
for(const[i,[su,sd]]of sites.entries()){
 const u=su+(rand(i+1)-.5)*1.1,d=sd+(rand(i+51)-.5)*1.4,roof=roofAt(u,d);if(roof===null||roof<8)continue;
 const drop=1.15+rand(i+12)*.55,overlap=1.25,hu=1.25+rand(i+21)*.65,hd=.75+rand(i+31)*.5,angle=yaw+(rand(i+41)-.5)*1.0,rootBottom=roof-drop;
 const root=box(`roof-${i}-root`,u,roof+(overlap-drop)/2,d,hu,(overlap+drop)/2,hd,angle,.25);
 const midDrop=.9+rand(i+61)*.65,midTop=rootBottom+1.05,midBottom=rootBottom-midDrop,du=(rand(i+71)-.5)*.55,dd=(rand(i+81)-.5)*.5;
 box(`roof-${i}-broken`,u+du,(midTop+midBottom)/2,d+dd,hu*.66,(midTop-midBottom)/2,hd*.75,angle+.18,.18);
 if(i%3!==1){const tipTop=midBottom+1.0,tipBottom=midBottom-.55-rand(i+91)*.55;box(`roof-${i}-tip`,u+du+.16,(tipTop+tipBottom)/2,d+dd-.12,hu*.4,(tipTop-tipBottom)/2,hd*.48,angle-.12,.15);}
 anchors.push({id:root.id,roof,rootTop:roof+overlap,sourceAnchorValue:sampleCaveAir(base,...point(u,roof+.65,d),seed)});
}
// Wall knuckles attach where authored air first meets solid, rather than scattering free props.
for(const[j,d]of[8,18,29,40,53].entries())for(const side of[-1,1]){
 const y=3.7+rand(150+j*3+side)*2.5;let wall=null;
 for(let u=6;u<32;u+=.4){const p=point(side*u,y,d);if(sampleCaveAir(base,...p,seed)>.15){wall=u;break;}}
 if(wall===null)continue;const hu=1.0+rand(210+j)*.5,hy=.65+rand(220+j*2+side)*.55,hd=.8+rand(230+j)*.55;
 const root=box(`wall-${j}-${side}-rib`,side*(wall+hu-.7),y,d,hu,hy,hd,yaw+(rand(240+j)-.5)*.55,.20);
 if(j%2===0)box(`wall-${j}-${side}-chip`,side*(wall-.35),y-.28,d+.25,hu*.62,hy*.66,hd*.65,yaw-.2,.16);
 anchors.push({id:root.id,sourceAnchorValue:sampleCaveAir(base,...root.center,seed)});
}
cave.rockVolumes=volumes;spec.appearance.stoneStyle='bonded';spec.name='洞窟15 · 眺望コアと小さな岩の重なり';
await writeFile(resolve(here,'cave-detail.agent.json'),JSON.stringify(spec)+'\n');
await writeFile(resolve(here,'geology-design.json'),JSON.stringify({viewCores:cave.viewCores,relief:cave.surfaceRelief,volumes,anchors,counts:{volumes:volumes.length,roofRoots:anchors.filter(a=>a.id.startsWith('roof')).length,wallRoots:anchors.filter(a=>a.id.startsWith('wall')).length},note:'Common solid boundary only, no sceneprops. Routes, watermask, camera/object descriptors fixed14.'},null,2)+'\n');
console.log(JSON.stringify({volumes:volumes.length,anchors:anchors.length,cores:cave.viewCores.length,relief:cave.surfaceRelief}));
