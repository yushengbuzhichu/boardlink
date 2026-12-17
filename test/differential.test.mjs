import {test} from 'node:test';
import assert from 'node:assert/strict';
import {judge} from '../src/engine.mjs';
import {inspectSystem,solveHarness,applyPlan} from '../src/system.mjs';
const pin=(number,net,role,service='field')=>({number,net,role,required:true,service});
const port=ref=>({ref,pins:[pin('3','A','diff+'),pin('4','B','diff-'),pin('5','C','gnd')]});
const link=(id,from,to)=>({id,from,to,wires:['3','4','5'].map(a=>({id:a,a,b:a,locked:a==='5'}))});
const setup=()=>({title:'工位总线',schema:'boardlink-system/1',boards:[
  {id:'A',name:'主站',ports:[port('OUT')]},{id:'B',name:'中间站',ports:[port('IN'),port('OUT')]},
  {id:'C',name:'末端站',ports:[port('IN')]}],harnesses:[link('W','A/OUT','B/IN'),link('X','B/OUT','C/IN')]});
test('differential roles compare physical legs without guessing A or B naming conventions',()=>{
  const a=pin('1','A','diff+'),b=pin('3','B','diff+');
  assert.equal(judge(a,b)[0].level,'pass');
  assert.equal(judge(a,{...b,role:'diff-'})[0].code,'PAIR_REVERSED');
  for(const role of ['tx','rx','in','out','gnd','supply','load'])assert.equal(judge(a,{...b,role})[0].level,'conflict');
  assert.equal(judge(a,{...b,net:''})[0].level,'pending');
});
test('whole-system graph catches an even number of swaps hidden at the far end',()=>{
  const s=setup();
  assert.equal(inspectSystem(s).status,'pass');
  for(const h of s.harnesses){h.wires[0].b='4';h.wires[1].b='3';}
  const r=inspectSystem(s);
  assert.equal(r.status,'conflict');assert.deepEqual(r.findings.map(f=>f.code),['PAIR_REVERSED','PAIR_REVERSED']);
  assert.ok(r.networks.some(n=>['A/OUT.3','B/IN.4','C/IN.3'].every(id=>n.pins.includes(id))));
  assert.equal(solveHarness(s,'X').feasible,0);
  s.harnesses[0]=setup().harnesses[0];
  const plan=solveHarness(s,'X');
  assert.deepEqual([plan.bestCount,plan.minMoves],[1,2]);
  assert.equal(inspectSystem(applyPlan(s,plan)).status,'pass');
});
test('miswired power, service crossover, lone and single-ended contacts cannot certify a differential trunk',()=>{
  const old=setup();
  old.boards[0].ports[0].pins[0].voltage=[0,5];
  assert.throws(()=>inspectSystem(old),/不能沿用/);
  for(const role of ['load','supply','tx','in','gnd']){
    const s=setup();s.boards[2].ports[0].pins[0].role=role;
    assert.ok(inspectSystem(s).findings.some(f=>f.code==='PAIR_MIXED'));
  }
  const s=setup();
  s.boards[2].ports[0].pins[0].service='other';
  assert.ok(inspectSystem(s).findings.some(f=>f.code==='SERVICE_MISMATCH'));
  for(const unit of s.boards.slice(1))for(const p of unit.ports)p.pins[0].role='passive';
  assert.ok(inspectSystem(s).findings.some(f=>f.code==='PAIR_ENDPOINT'));
});
