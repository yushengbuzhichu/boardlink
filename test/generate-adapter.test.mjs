import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateAdapter} from '../src/generate-adapter.mjs';
import {writeNative,decode} from '../src/native-records.mjs';
import {auditNative} from '../src/audit-native.mjs';
import {snapshot} from '../src/eda.mjs';

test('2 至 16 针写出后重读器件库、两端全部引脚、板框和分层铜体',()=>{
  for(let n=2;n<=16;n++){
    const input=Array.from({length:n},(_,i)=>n-i);
    const board=generateAdapter(input,{traceWidth:n%2?12:28});
    assert.equal(board.written.copper.connected,n);
    assert.equal(board.written.pins,2*n);assert.equal(board.written.schematicWires,n);
    assert.equal(board.written.tracks,board.layout.tracks.length);
    assert.equal(board.written.copper.viaCount,board.layout.vias.length);
    assert.deepEqual(board.written.copper,board.audit);
    assert.equal(Object.keys(board.files).length,5);
    const pcb=decode(board.files['pcb/PCB1.epcb2']);
    assert.equal(pcb.find(d=>d.type==='FOOTPRINT').items.filter(r=>r.type==='PAD').length,n);
  }
});

test('相同设计编号与走线重复生成时工程和器件身份仍独立，原文件不准覆盖',async()=>{
  const a=generateAdapter([3,1,2]),b=generateAdapter([3,1,2]);
  assert.equal(a.code,b.code);assert.deepEqual(a.layout,b.layout);
  assert.notEqual(a.code,generateAdapter([3,1,2],{traceWidth:22}).code);
  assert.notEqual(a.code,generateAdapter([2,3,1]).code);
  assert.notEqual(a.files[a.entry],b.files[b.entry]);
  const docs=board=>decode(board.files['pcb/PCB1.epcb2']).map(d=>d.uuid);
  assert.equal(new Set([...docs(a),...docs(b)]).size,12);
  const dir=await mkdtemp(join(tmpdir(),'bl-write-')),dest=join(dir,'board');
  const index=await writeNative(dest,a),before=await snapshot(index);
  assert.equal(Object.keys(before.files).length,5);
  for(const [name,text] of Object.entries(a.files))assert.equal(await readFile(join(dest,name),'utf8'),text);
  await assert.rejects(()=>writeNative(dest,b),{code:'EEXIST'});
  await assert.rejects(()=>writeNative(join(dir,'unsafe'),{...a,files:{...a.files,'../other':''}}),/文件名/);
  assert.deepEqual(await snapshot(index),before);
});

test('不信任内存统计，记录级故障注入可识别错层、漏孔、符号关联错误、错网和断线',()=>{
  const order=[4,3,2,1],b=generateAdapter(order);
  for(const [key,trigger,change] of [
    ['pcb','"type":"VIA"',()=>null],
    ['pcb','"type":"LINE"',v=>v.layerId=3-v.layerId],
    ['pcb','"type":"PAD_NET"',v=>v.padNet='WRONG'],
    ['pcb','"type":"COMPONENT"',v=>v.attrs['Channel ID']='OTHER'],
    ['pcb','"type":"STRING"',v=>v.layerId=1],
    ['sch','"type":"COMPONENT"',v=>v.partId='bad'],
    ['sch','"type":"LINE"',v=>v.endX++],
    ['sch','"type":"PIN"',v=>v.x++]
  ]){
    const x=structuredClone(b),f=key==='pcb'?'pcb/PCB1.epcb2':'sch/Interface/P1.esch2';
    let hit=false;
    x.files[f]=x.files[f].split('\n').map(line=>{
      if(hit||!line.includes(trigger))return line;
      hit=true;
      const i=line.indexOf('||'),v=JSON.parse(line.slice(i+2,-1));
      return change(v)===null?null:line.slice(0,i+2)+JSON.stringify(v)+'|';
    }).filter(line=>line!==null).join('\n');
    assert.ok(hit);assert.throws(()=>auditNative(x,order,20));
  }
});
