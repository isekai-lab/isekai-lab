import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const root=process.cwd();
const dir=path.join(root,'hd-2d/character-lab/work/material-nn-shader/two-pass-001');
const sha=data=>createHash('sha256').update(data).digest('hex');
const html=fs.readFileSync(path.join(dir,'index.html'),'utf8');
const provenance=JSON.parse(fs.readFileSync(path.join(dir,'provenance.json'),'utf8'));
assert.equal(sha(html),provenance.parent_delivery.index_sha256);
for(const [file,hash] of Object.entries(provenance.parent_delivery.embedded_sources))assert.equal(sha(fs.readFileSync(path.join(root,file))),hash,file);
assert.equal(sha(fs.readFileSync(path.join(dir,'candidate-001/checkpoint.pt'))),provenance.candidate_checkpoint_sha256);
assert.equal(sha(fs.readFileSync(path.join(dir,'delivery-source.py'))),provenance.parent_delivery.source_sha256);

const make=()=>({value:'',checked:false,hidden:false,src:'',textContent:'',children:[],append(x){this.children.push(x)},removeAttribute(k){delete this[k]}});
const ids=['angle','play','proxy','raw','paint','line','combined','rawline','r4','teacher','missingTeacher','teacherLabel','state'];
const elements=Object.fromEntries(ids.map(id=>[id,make()]));
let timerId=0;
const timers=new Map();
const context={document:{getElementById:id=>{assert.ok(elements[id],id);return elements[id]},createElement:make},setInterval:fn=>{const id=++timerId;timers.set(id,fn);return id},clearInterval:id=>timers.delete(id)};
vm.createContext(context);
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
vm.runInContext(script+';globalThis.framesForTest=F;',context);
const frames=context.framesForTest;
assert.equal(frames.length,16);
assert.equal(elements.angle.children.length,16);
assert.equal(elements.angle.value,'0');
let teacherCount=0;
const tags=['000','022p5','045','067p5','090','112p5','135','157p5','180','202p5','225','247p5','270','292p5','315','337p5'];
for(let i=0;i<frames.length;i++){
  const frame=frames[i];
  elements.angle.value=String(i);elements.angle.onchange();
  for(const k of ['raw','paint','line','rawline','r4'])assert.equal(elements[k].src,frame[k]);
  assert.equal(elements.combined.src,frame.combined);
  assert.equal(elements.teacher.hidden,!frame.trained);
  assert.equal(elements.missingTeacher.hidden,frame.trained);
  for(const [k,file] of Object.entries({raw:`candidate-001/views/raw-${tags[i]}.png`,paint:`candidate-001/views/paint-${tags[i]}.png`,line:`line-review-001/views/line-${tags[i]}.png`,combined:`line-review-001/views/combined-${tags[i]}.png`,combined_proxy:`line-review-001/views/combined-proxy-${tags[i]}.png`,rawline:`line-review-001/views/raw-line-${tags[i]}.png`,r4:`candidate-001/views/r4-${tags[i]}.png`})){
    assert.equal(sha(Buffer.from(frame[k].split(',')[1],'base64')),sha(fs.readFileSync(path.join(dir,file))),k+' '+tags[i]);
  }
  if(frame.teacher){teacherCount++;assert.equal(elements.teacher.src,frame.teacher);const teacherFile=path.join(root,`hd-2d/character-lab/work/nn-render/cycle-002/teacher/teacher-${tags[i]}.png`);assert.equal(sha(Buffer.from(frame.teacher.split(',')[1],'base64')),sha(fs.readFileSync(teacherFile)));}
  elements.proxy.checked=true;elements.proxy.onchange();assert.equal(elements.combined.src,frame.combined_proxy);assert.equal(elements.line.src,frame.line);
  elements.proxy.checked=false;elements.proxy.onchange();
}
assert.equal(teacherCount,4);
assert.equal(sha(Buffer.from(frames[0].teacher.split(',')[1],'base64')),'bcdd7f731bb0f9aa0c0e75aac443e95bcc0ffdd89ab9146312790171c118ad5f');
// Playback must continue from the angle the user selected, then stop cleanly.
elements.angle.value='8';elements.angle.onchange();elements.play.onclick();assert.equal(timers.size,1);
[...timers.values()][0]();assert.equal(elements.angle.value,'9');assert.equal(elements.combined.src,frames[9].combined);
elements.play.onclick();assert.equal(timers.size,0);
assert.ok(!/(?:https?:\/\/|XMLHttpRequest|WebSocket|fetch\s*\()/.test(html));
assert.ok(!/<(?:img|script)\b[^>]*src=["'](?!data:)/.test(html));
assert.ok(!html.includes('/Users/'));
const result={stage:'parent final delivery',frames:16,teachers:4,embedded_images_verified:Object.keys(provenance.parent_delivery.embedded_sources).length,view_and_proxy_switches:'all16 passed',playback_from_manual_selection:'passed',stop:'passed',checkpoint_hash:'matched',source_hash:'matched',single_html_offline:true,front_teacher:'exact admitted S0-v2',browser_visual_qa:'not performed; host unavailable',scope:'Node controller execution with DOM/timer stubs and artifact hashes; actual browser layout not verified'};
fs.writeFileSync(path.join(dir,'delivery-validation.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
