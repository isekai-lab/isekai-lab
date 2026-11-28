import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import test from 'node:test';

const demo = new URL('../../work/material-nn-shader/demo-001/', import.meta.url);
const html = readFileSync(new URL('index.html', demo), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const helper = script.slice(script.indexOf('function composePixels('), script.indexOf('function pixels('));
const compose = vm.runInNewContext(`${helper}; composePixels`, { Uint8ClampedArray });
const palette = [[91,57,41],[231,180,139]];
const raw = new Uint8ClampedArray([10,20,30,128, 100,100,100,255]);
const styled = new Uint8ClampedArray([50,80,110,0, 200,200,200,7]);
const material = new Uint8ClampedArray([...palette[0],255,...palette[1],255]);
const render = (amount, focus=-1) => Array.from(compose(raw,styled,material,amount,focus,palette));

test('packaged comparison uses exact endpoints and preserves original alpha', () => {
  assert.deepEqual(render(0), Array.from(raw));
  assert.deepEqual(render(1), [50,80,110,128,200,200,200,255]);
  assert.deepEqual(render(.5), [30,50,70,128,150,150,150,255]);
  assert.deepEqual(render(-1), render(0));
  assert.deepEqual(render(2), render(1));
});

test('material focus dims only the other material and retains both alpha values', () => {
  assert.deepEqual(render(1,0), [50,80,110,128,48,48,48,255]);
  assert.deepEqual(render(0,1), [2,5,7,128,100,100,100,255]);
});

test('repeated comparisons do not mutate cached source images', () => {
  const a=Array.from(raw), b=Array.from(styled), m=Array.from(material);
  render(.3,0); render(.9,1); render(0);
  assert.deepEqual(Array.from(raw),a);
  assert.deepEqual(Array.from(styled),b);
  assert.deepEqual(Array.from(material),m);
});

test('offline artifact compiles and connects the tested helper to its controller', () => {
  new vm.Script(script);
  assert.match(script,/st\.data\.set\(composePixels\(ra\.data/);
  assert.match(script,/if\(token!==requestToken\)return/);
  assert.doesNotMatch(html,/<script[^>]+src=|\bfetch\s*\(|XMLHttpRequest|https?:\/\//i);
  assert.match(html,/id="strength"[^>]*value="100"/);
  for(const [i,label] of ['髪','肌','布','革','金属','鱗','翼膜','角'].entries()) {
    assert.ok(html.includes(`<option value="${i}">${label}</option>`));
  }
});

test('embedded report, source snapshot and delivered checkpoint agree', () => {
  const from=script.indexOf('const D=')+8;
  const to=script.indexOf(',P=',from);
  const data=JSON.parse(script.slice(from,to));
  assert.deepEqual(data.views.map(v=>v.id),['000','045','090','135','180','225','270','315']);
  assert.equal(data.refs.length,5);
  assert.equal(data.restorations.length,8);
  assert.ok(data.judged.length>=4);
  assert.equal(data.report.model_config.adopted_render_gain,.38);
  const report=JSON.parse(readFileSync(new URL('report.json',demo),'utf8'));
  const config=JSON.parse(readFileSync(new URL('model-config.json',demo),'utf8'));
  assert.deepEqual(data.report,report);
  assert.deepEqual(config.hashes,report.hashes);
  const sha=url=>createHash('sha256').update(readFileSync(url)).digest('hex');
  assert.equal(sha(new URL('checkpoint.pt',demo)),report.hashes.checkpoint_sha256);
  assert.equal(sha(new URL('train-source.py',demo)),report.hashes.trainer_source_sha256);
  assert.equal(sha(new URL('train.py',import.meta.url)),report.hashes.trainer_source_sha256);
});
