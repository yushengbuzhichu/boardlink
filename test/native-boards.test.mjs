import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {snapshot,digest} from '../src/eda.mjs';
import {root} from '../src/library.mjs';
import {readNetlist} from '../src/netlist.mjs';

for(const [folder,id,count] of [
  ['system','control-9',18],
  ['system','hub-9',20]
])test('原生校验 · '+id+' 的设计意图、原理图和 PCB 确认 '+count+' 针',async()=>{
  const dir=join(root,'examples',folder);
  const get=async name=>JSON.parse(await readFile(join(dir,name),'utf8'));
  const design=await get('design/'+id+'.json'),sch=await get('netlists/'+id+'.json');
  const evidence=await get('evidence/'+id+'-checks.json');
  assert.equal(evidence.netlistSha256,digest(JSON.stringify(sch)));
  assert.deepEqual(sch,await get('evidence/'+id+'-pcb.json'));
  assert.deepEqual(evidence.proof.before,evidence.proof.after);
  assert.deepEqual(evidence.proof.before,await snapshot(join(dir,'eda',id,'BL-'+id+'.eprj3')));
  assert.ok(evidence.proof.sessionClosed&&evidence.proof.sourceUnchanged&&evidence.proof.consistent);
  assert.equal(evidence.matching,true);
  assert.deepEqual(evidence.schematic,{count:0,passed:true});assert.deepEqual(evidence.pcb,{count:0,passed:true});
  assert.ok(Object.values(evidence.format).every(x=>!x.error&&!x.warning));
  const {components,warnings}=readNetlist(sch);
  assert.deepEqual(warnings,[]);assert.equal(components.length,design.parts.length);
  assert.equal(components.reduce((n,c)=>n+c.pins.length,0),count);
  for(const part of design.parts){
    const c=components.find(x=>x.ref===part.id);
    assert.deepEqual(Object.fromEntries(c.pins.map(p=>[p.number,p.net])),part.pins);
  }
});
