import assert from 'node:assert/strict';
import {readFileSync, statSync} from 'node:fs';
import vm from 'node:vm';

const path = process.argv[2] || 'hd-2d/character-lab/work/material-nn-shader/ai-projection-001/index.html';
const html = readFileSync(path, 'utf8');
const start = html.indexOf('<script id="payload"');
assert.ok(start >= 0);
const bodyStart = html.indexOf('>', start) + 1;
const bodyEnd = html.indexOf('</script>', bodyStart);
const payloadText = html.slice(bodyStart, bodyEnd), data = JSON.parse(payloadText);
const codeStart = html.indexOf('<script>', bodyEnd) + 8;
const codeEnd = html.indexOf('</script>', codeStart);
assert.ok(codeStart > bodyEnd && codeEnd > codeStart);

class Element {
  constructor(id) {
    Object.assign(this, {id, value:'', textContent:'', checked:false, hidden:false, children:[], width:256, height:256});
    if (id === 'hair' || id === 'cape') this.width = 512;
    this.context = {calls:[], imageSmoothingEnabled:true, clearRect(...v){this.calls.push(['clearRect', ...v])}, drawImage(...v){this.calls.push(['drawImage', ...v])}};
  }
  append(value) {this.children.push(value)}
  getContext() {return this.context}
}
const ids = ['payload','angle','play','stop','diagnostics','diagnostic-box','status','error','naive','baked','white','coverage','hair','cape','zoom-title','metrics','provenance','prompt',...Object.keys(data.static_images)];
const elements = new Map(ids.map(id => [id,new Element(id)]));
elements.get('payload').textContent = payloadText;
elements.get('diagnostic-box').hidden = true;
class ImageStub {
  static hold = new Set(); static pending = [];
  set src(value) {this._src=value; if (ImageStub.hold.has(value)) ImageStub.pending.push(this); else queueMicrotask(()=>this.onload())}
  get src() {return this._src}
  static release(value) {const matched=this.pending.filter(v=>v.src===value); this.pending=this.pending.filter(v=>v.src!==value); matched.forEach(v=>queueMicrotask(()=>v.onload()))}
}
const timers=new Map(); let nextTimer=1;
const context={document:{getElementById(id){assert.ok(elements.has(id),`missing element ${id}`);return elements.get(id)},createElement(kind){return new Element(kind)}},Image:ImageStub,console,Promise,queueMicrotask,setInterval(fn){const id=nextTimer++;timers.set(id,fn);return id},clearInterval(id){timers.delete(id)}};
vm.createContext(context); vm.runInContext(html.slice(codeStart,codeEnd),context);
const settle=async()=>{for(let i=0;i<4;i++)await new Promise(resolve=>setImmediate(resolve))};
const select=async angle=>{elements.get('angle').value=String(angle);elements.get('angle').onchange({target:elements.get('angle')});await settle()};
const last=id=>elements.get(id).context.calls.filter(v=>v[0]==='drawImage').at(-1);
await settle();
assert.equal(data.angles.length,80);assert.equal(data.orbit.length,72);assert.equal(new Set(data.angles).size,80);
assert.equal(elements.get('angle').children.length,80);
assert.equal(elements.get('angle').value,'45');
for(const angle of data.angles){await select(angle);const frame=data.frames[String(angle)];for(const key of ['naive','baked','white','coverage'])assert.equal(last(key)[1].src,frame.images[key]);for(const key of ['hair','cape']){const calls=elements.get(key).context.calls.filter(v=>v[0]==='drawImage').slice(-2);assert.equal(calls[0][1].src,frame.images.naive);assert.equal(calls[1][1].src,frame.images.baked);assert.deepEqual(calls[0].slice(2,6),frame.crops[key]);assert.equal(elements.get(key).context.imageSmoothingEnabled,false)}}
await select(22.5);elements.get('play').onclick();assert.equal(timers.size,1);[...timers.values()][0]();await settle();assert.equal(elements.get('angle').value,'25');elements.get('stop').onclick();assert.equal(timers.size,0);
await select(355);elements.get('play').onclick();[...timers.values()][0]();await settle();assert.equal(elements.get('angle').value,'0');elements.get('stop').onclick();assert.equal(timers.size,0);
elements.get('diagnostics').checked=true;elements.get('diagnostics').onchange();assert.equal(elements.get('diagnostic-box').hidden,false);
ImageStub.hold.add(data.frames['90'].images.baked);
// Fresh VM cache is unnecessary: use a new image URL for the deliberately slow frame.
const slow=data.frames['90'].images.baked+'#slow';
vm.runInContext(`data.frames['90'].images.baked=${JSON.stringify(slow)}`,context);ImageStub.hold.add(slow);
await select(90);await select(95);assert.equal(last('baked')[1].src,data.frames['95'].images.baked);ImageStub.release(slow);await settle();assert.equal(last('baked')[1].src,data.frames['95'].images.baked);assert.ok(elements.get('status').textContent.startsWith('95°'));
for(const [id,src]of Object.entries(data.static_images))assert.equal(elements.get(id).src,src);
assert.ok(elements.get('metrics').textContent.length>0);assert.ok(elements.get('provenance').textContent.includes('sha256'));
assert.equal(html.includes('fetch('),false);assert.equal(/file:\/\/|\/Users\//.test(html),false);assert.ok(statSync(path).size<10*1024*1024);
console.log('projection_paint actual inline viewer: PASS (80 frames, zooms, play/stop, stale requests, offline bindings)');
