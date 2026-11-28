import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const [specArg,meshArg,reportArg]=process.argv.slice(2);
const spec=JSON.parse(await readFile(resolve(specArg))),compiled=JSON.parse(await readFile(resolve(meshArg))),cave=spec.layers.find(l=>l.type==='cave-volume');
const meshes=Object.values(compiled.meshes).filter(m=>m.layerId===cave.id),edges=new Map(),vertices=new Map(),parent=[];
const find=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;};
const node=p=>{const key=p.map(v=>v.toFixed(6)).join(':');if(!vertices.has(key)){const id=vertices.size;vertices.set(key,id);parent.push(id);}return vertices.get(key);};
let degenerate=0,triangles=0;const roles={floor:0,wall:0,ceiling:0};
for(const m of meshes){for(let i=0;i<m.normals.length;i+=3)assert.ok(Math.abs(Math.hypot(...m.normals.slice(i,i+3))-1)<1e-6);
 for(let i=0;i<m.indices.length;i+=3){triangles++;roles[m.surfaceRole]++;const points=m.indices.slice(i,i+3).map(j=>m.positions.slice(j*3,j*3+3)),ids=points.map(node);
  if(new Set(ids).size<3)degenerate++;
  for(let e=0;e<3;e++){const a=ids[e],b=ids[(e+1)%3],key=a<b?`${a}:${b}`:`${b}:${a}`;edges.set(key,(edges.get(key)??0)+1);parent[find(a)]=find(b);}
 }
}
const open=[...edges.values()].filter(n=>n===1).length,over=[...edges.values()].filter(n=>n>2).length,components=new Set(parent.map((_,i)=>find(i))).size;
const report={status:'passed',scope:'Actual cavity meshes combined across role/material/chunk boundaries; architecture/water excluded.',triangles,roles,uniqueGeometricVertices:vertices.size,openEdges:open,nonmanifoldEdges:over,degenerateTriangles:degenerate,connectedSurfaceComponents:components};
try{assert.equal(degenerate,0);assert.equal(open,0);assert.equal(over,0);assert.equal(components,1);}catch(error){report.status='failed';report.error=error.message;}
await writeFile(resolve(reportArg),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));if(report.status!=='passed')process.exitCode=1;
