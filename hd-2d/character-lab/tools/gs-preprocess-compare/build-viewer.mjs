import {build} from "esbuild";
import {createHash} from "node:crypto";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {basename,resolve} from "node:path";

const here=import.meta.dirname;
const usage="node build-viewer.mjs --original x.ply --a x.ply --b x.ply --b-receipt receipt.json --protocol protocol.json --out-dir fresh-dir";
const args=Object.create(null);
for(let i=2;i<process.argv.length;i+=2){if(!process.argv[i]?.startsWith("--")||!process.argv[i+1])throw new Error(usage);args[process.argv[i].slice(2)]=process.argv[i+1];}
for(const name of ["original","a","b","b-receipt","protocol","out-dir"])if(!args[name])throw new Error(usage);
const hash=data=>createHash("sha256").update(data).digest("hex");
function parsePly(data){
  const marker=Buffer.from("end_header"),end=data.indexOf(marker);if(end<0)throw new Error("Missing PLY header end");
  const header=data.subarray(0,end).toString("ascii");if(!header.startsWith("ply\nformat binary_little_endian 1.0"))throw new Error("Expected binary little-endian PLY");
  const vertices=Number(header.match(/element vertex (\d+)/)?.[1]);
  const fields=header.split("\n").filter(x=>x.startsWith("property float ")).map(x=>x.slice(15));
  const start=end+marker.length+(data[end+marker.length]===10?1:0),stride=fields.length*4;
  if(!Number.isSafeInteger(vertices)||data.length-start!==vertices*stride)throw new Error("Invalid PLY payload size");
  for(const field of ["x","y","z","f_dc_0","f_dc_1","f_dc_2","opacity","scale_0","scale_1","scale_2","rot_0","rot_1","rot_2","rot_3"])if(!fields.includes(field))throw new Error(`Missing ${field}`);
  return{vertices,fields,start,stride};
}
function grayCopy(data,parsed){
  const gray=Buffer.from(data),value=(.65-.5)/.28209479177387814;
  const colorOffsets=["f_dc_0","f_dc_1","f_dc_2"].map(x=>parsed.fields.indexOf(x)*4);
  for(let row=0;row<parsed.vertices;row++)for(const offset of colorOffsets)gray.writeFloatLE(value,parsed.start+row*parsed.stride+offset);
  let nonColorBytesChanged=0;const colors=new Set(colorOffsets.flatMap(offset=>[offset,offset+1,offset+2,offset+3]));
  for(let row=0;row<parsed.vertices;row++)for(let offset=0;offset<parsed.stride;offset++)if(!colors.has(offset)&&data[parsed.start+row*parsed.stride+offset]!==gray[parsed.start+row*parsed.stride+offset])nonColorBytesChanged++;
  if(nonColorBytesChanged)throw new Error("Gray diagnostic changed non-RGB bytes");
  return{data:gray,grayRgb:[.65,.65,.65],nonColorBytesChanged};
}
async function loadInput(path,label,coverage){
  const data=await readFile(resolve(path)),parsed=parsePly(data),gray=grayCopy(data,parsed);
  if(coverage.totalVertices!==parsed.vertices||coverage.processedVertices!==parsed.vertices||coverage.exclusions!==0)throw new Error(`${label} coverage is not full model`);
  return{label,rawPly:data.toString("base64"),grayPly:gray.data.toString("base64"),vertices:parsed.vertices,sha256:hash(data),bytes:data.length,processedVertices:coverage.processedVertices,exclusions:coverage.exclusions,sourceName:basename(path),grayProof:{grayRgb:gray.grayRgb,nonColorBytesChanged:gray.nonColorBytesChanged,grayPlySha256:hash(gray.data)}};
}
const bReceipt=JSON.parse(await readFile(resolve(args["b-receipt"]),"utf8")),bCoverage=bReceipt.export;
const originalData=await readFile(resolve(args.original)),aData=await readFile(resolve(args.a));
const originalCount=parsePly(originalData).vertices,aCount=parsePly(aData).vertices;
const original=await loadInput(args.original,"元のGS",{processedVertices:originalCount,totalVertices:originalCount,exclusions:0});
const flatReconstruct=await loadInput(args.a,"A · 線なし画像からGS化",{processedVertices:aCount,totalVertices:aCount,exclusions:0});
const colorFit=await loadInput(args.b,"B · 元GSの形を固定して色合わせ",bCoverage);
const protocol=JSON.parse(await readFile(resolve(args.protocol),"utf8"));
if(protocol.totalEvaluationFrames!==63||protocol.poses.length!==17||protocol.rawModes.raw.length!==17||protocol.rawModes.gray.length!==4)throw new Error("Expected frozen 63-frame M013 protocol");
const inputs={original,"flat-reconstruct":flatReconstruct,"fixed-geometry-colorfit":colorFit};
const bundle=await build({entryPoints:[resolve(here,"viewer.ts")],bundle:true,write:false,format:"iife",platform:"browser",target:"es2022",minify:true});
const safeBundle=bundle.outputFiles[0].text.replaceAll("</script","<\\/script");
const buttons=protocol.poses.map(p=>`<button data-pose="${p.id}" title="${p.purpose}">${p.id}</button>`).join("");
const publicInputs=Object.fromEntries(Object.entries(inputs).map(([key,value])=>[key,{...value,sourceName:undefined,grayProof:undefined}]));
const license=await readFile(resolve(here,"../../../../node_modules/@babylonjs/core/license.md"),"utf8");
const cards=Object.values(inputs).map(x=>`<p><b>${x.label}</b><br>${x.vertices.toLocaleString()} splats · processed ${x.processedVertices.toLocaleString()}/${x.vertices.toLocaleString()} · exclusions ${x.exclusions}<br><code>${x.sha256}</code></p>`).join("");
const html=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; worker-src blob:; connect-src 'none'"><title>M013 全身GS比較</title><style>*{box-sizing:border-box}body{margin:0;background:#20252d;color:#f5efe5;font:14px/1.4 system-ui;overflow-x:hidden}header{padding:12px 14px 4px}h1{font-size:19px;margin:0}.layout{display:grid;grid-template-columns:minmax(0,1fr) 310px;gap:12px;padding:8px 14px 14px}.stage{height:calc(100vh - 230px);min-height:420px;position:relative}canvas{display:block;width:100%;height:100%;background:#d6d1c5;border-radius:8px;touch-action:none}#status{position:absolute;top:8px;left:8px;background:#20252ddd;padding:4px 7px;border-radius:4px}.controls{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0}button{background:#394455;color:#fff;border:1px solid #718095;border-radius:4px;padding:6px;cursor:pointer;font:11px system-ui}button.active{background:#176d63}#poses{max-height:118px;overflow:auto}#readout,aside{overflow-wrap:anywhere;word-break:break-word}code{font-size:10px;color:#cbd5df}small{color:#c4ccd5}@media(max-width:720px){.layout{grid-template-columns:1fr}.stage{height:58vh;min-height:340px}}</style></head><body><header><h1>M013 全身GS・前処理比較</h1><small>照明・輪郭・部位マスク・形状フォールバックを加えない生のGS表示です。ドラッグ、ピンチ、ホイールで実カメラを周回し、視点ボタンで固定撮影位置へ戻ります。</small></header><div class="layout"><main><div class="controls"><button class="active" data-variant="original">元のGS</button><button data-variant="flat-reconstruct">A 線なし画像からGS化</button><button data-variant="fixed-geometry-colorfit">B 元GSの形を固定して色合わせ</button><button class="active" data-mode="raw">元の色</button><button data-mode="gray">全身単色で形状確認</button></div><div class="stage"><canvas id="canvas"></canvas><div id="status">6つの全身GSを読み込み中…</div></div><div id="readout"></div><div class="controls" id="poses">${buttons}</div></main><aside><p>同じ監査済み線なし4方向図をA/Bへ使った探索比較です。Aの形状差には、入力で生じた小さな輪郭変更も含まれます。Bは全点のDC RGBだけを変え、元GSの形状と不透明度を固定しています。</p>${cards}<p>processed N/N は処理対象の範囲であり、見た目の成功を意味しません。</p></aside></div><script>window.__gsCompareInputs=${JSON.stringify(publicInputs)};window.__gsCompareProtocol=${JSON.stringify(protocol)};</script><script>${safeBundle}</script><template id="third-party-notices">Babylon.js — Apache-2.0\n${license}</template></body></html>`;
const out=resolve(args["out-dir"]);await mkdir(out);await writeFile(resolve(out,"viewer.html"),html);await writeFile(resolve(out,"protocol.json"),JSON.stringify(protocol,null,2)+"\n");
const receipt={status:"built",viewerSha256:hash(html),protocolSha256:hash(await readFile(resolve(args.protocol))),variants:Object.fromEntries(Object.entries(inputs).map(([key,value])=>[key,{label:value.label,vertices:value.vertices,sha256:value.sha256,bytes:value.bytes,processedVertices:value.processedVertices,exclusions:value.exclusions,sourceName:value.sourceName,grayProof:value.grayProof}])),rawRuntimeLighting:false,rawRuntimeOutline:false,oneActiveWholeModelPerFrame:true};
await writeFile(resolve(out,"build-receipt.json"),JSON.stringify(receipt,null,2)+"\n");console.log(JSON.stringify({out,viewerSha256:receipt.viewerSha256,frames:protocol.totalEvaluationFrames,variants:Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.vertices]))}));
