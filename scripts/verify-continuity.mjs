import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {analyzeReadings,incomingPlan} from '../src/continuity.mjs';

async function fixture(n){
  const pins=Array.from({length:n},(_,i)=>({number:String(i+1),net:'REF'+i,role:'gnd',required:true}));
  return incomingPlan({schema:'boardlink/1',title:'独立枚举',left:{name:'A',ref:'P',pins},right:{name:'B',ref:'Q',pins},
    wires:pins.map((p,i)=>({a:p.number,b:pins[n-i-1].number}))});
}
function partitions(n,visit){
  const labels=[0];
  function step(max){
    if(labels.length===n){visit(labels);return;}
    for(let k=0;k<=max+1;k++){labels.push(k);step(Math.max(max,k));labels.pop();}
  }
  step(0);
}
function read(plan,labels){
  return plan.tests.map(t=>Number(labels[t.i]===labels[t.j])).join('');
}
function verifyWitness(p,bits,w){
  const open=p.tests[w.open-1];
  assert.equal(bits[w.open-1],'0');
  const component=new Set([open.i]);
  let now=open.i;
  for(const seq of w.chain){
    const edge=p.tests[seq-1];
    assert.equal(bits[seq-1],'1');
    assert.ok(now===edge.i||now===edge.j);
    now=now===edge.i?edge.j:edge.i;
    assert.ok(!component.has(now));component.add(now);
  }
  assert.equal(now,open.j);
}

export async function verifyContinuity(){
  const tiny=await fixture(3),possible=new Set();
  partitions(6,labels=>possible.add(read(tiny,labels)));
  assert.equal(possible.size,203);
  let inconsistent=0,witnesses=0;
  // Every binary vector on the complete 6-point graph. The independent
  // partition listing defines all realizable "steady ideal conductor" states.
  for(let v=0;v<2**15;v++){
    const bits=v.toString(2).padStart(15,'0'),result=analyzeReadings(tiny,bits);
    assert.equal(result.consistent,possible.has(bits));
    if(!result.consistent){
      inconsistent++;assert.ok(result.cycles.length);
      for(const w of result.cycles){verifyWitness(tiny,bits,w);witnesses++;}
    }
  }
  const p=await fixture(5),wanted=p.tests.map(t=>Number(t.connected)).join('');
  const required=new Map(p.screen.map(s=>[s,0]));
  let checked=0,accepted=0;
  partitions(10,labels=>{
    const bits=read(p,labels);checked++;
    const violations=p.screen.filter(s=>bits[s-1]!==wanted[s-1]);
    if(violations.length===1)required.set(violations[0],required.get(violations[0])+1);
    if(violations.length)return;
    accepted++;assert.equal(bits,wanted);
    const partial=[...bits].map((value,i)=>required.has(i+1)?value:'?').join('');
    const result=analyzeReadings(p,partial);
    assert.equal(result.state,'screened');assert.equal(result.status,'pending');assert.equal(result.missing.length,30);
  });
  assert.equal(checked,115975);assert.equal(accepted,1);
  assert.ok([...required.values()].every(n=>n>0));
  return {allBinary:32768,realizable:possible.size,inconsistent,witnesses,
    allPartitions:checked,screen:p.screen.length,total:p.tests.length,accepted,indispensable:required.size};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)console.log(JSON.stringify(await verifyContinuity(),null,2));
