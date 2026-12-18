import assert from 'node:assert/strict';
import {layoutAdapter} from '../src/layout.mjs';
import {mapFormat} from '../src/pin-map.mjs';
import {auditCopper} from '../src/copper.mjs';
import {checkProcess,routingComparison} from '../src/fabrication.mjs';
import {connectorOptions} from '../src/connectors.mjs';
import {generateAdapter} from '../src/generate-adapter.mjs';

// Recover a contact matrix only from end positions, layers and drilled holes.
// This independent pass deliberately ignores net names, rows and route IDs.
// The separate copper audit also catches shorts inside a segment or pad.
function geometricMatrix(layout){
  const parent=new Map(),key=(layer,x,y)=>layer+'@'+x+','+y;
  function find(k){
    if(!parent.has(k))parent.set(k,k);
    if(parent.get(k)!==k)parent.set(k,find(parent.get(k)));
    return parent.get(k);
  }
  const join=(u,v)=>parent.set(find(v),find(u));
  const pads=layout.components.flatMap(c=>c.pads);
  for(const p of [...pads,...layout.vias])join(key(1,p.x,p.y),key(2,p.x,p.y));
  for(const t of layout.tracks)join(key(t.layer,t.x1,t.y1),key(t.layer,t.x2,t.y2));
  const roots=pads.map(p=>find(key(1,p.x,p.y))),pairs=[];
  for(let i=0;i<roots.length;i++)for(let j=i+1;j<roots.length;j++)if(roots[i]===roots[j])pairs.push([i,j]);
  return pairs;
}

let seed=23047057;
const rand=n=>((seed=Math.imul(seed,1664525)+1013904223>>>0)>>>7)%n;
const randomPins=k=>{
  const ids=Array.from({length:k},(_,i)=>i+1);
  for(let j=k-1;j>0;j--){const c=rand(j+1);[ids[c],ids[j]]=[ids[j],ids[c]];}
  return ids;
};
const pick=n=>{
  const opts=connectorOptions(n);
  return opts[rand(opts.length)].id+(rand(2)?':top':':bottom');
};
function* mappings(a,b,order=[],taken=new Set()){
  if(order.length===a){if(taken.size)yield order;return;}
  yield* mappings(a,b,[...order,null],taken);
  for(let k=1;k<=b;k++)if(!taken.has(k))yield* mappings(a,b,[...order,k],new Set([...taken,k]));
}
const summary={exhaustive:0,orientations:0,stress:0,rebuilt:0,unconnected:0,minGapMil:Infinity};
function verify(order,outputs,opts,rebuild=false){
  const map={format:mapFormat,order,outputs},b=layoutAdapter(map,opts);
  const expected=order.flatMap((target,i)=>target===null?[]:[[i,order.length+target-1]]);
  assert.deepEqual(geometricMatrix(b),expected);
  const iso=order.length+outputs-2*expected.length;
  const audit=auditCopper(b,map);
  assert.equal(audit.connected,expected.length);assert.equal(audit.isolated?.length??0,iso);
  summary.unconnected+=iso;
  summary.minGapMil=Math.min(audit.clearanceMil,summary.minGapMil);
  checkProcess(b,audit);routingComparison(b,layoutAdapter(map,{...opts,reference:true}));
  if(rebuild){
    const g=generateAdapter(map,opts);
    assert.deepEqual(g.written.copper,audit);assert.equal(g.written.pins,order.length+outputs);
    summary.rebuilt++;
  }
}
for(let a=2;a<=5;a++)for(let b=2;b<=5;b++)for(const order of mappings(a,b)){
  summary.exhaustive++;
  for(const x of ['top','bottom'])for(const y of ['top','bottom']){
    verify(order,b,{connectors:{J51:'header:'+x,J52:'header:'+y},traceWidth:28});
    summary.orientations++;
  }
}
for(let i=0;i<9000;i++){
  const a=2+rand(15),b=2+rand(15),k=1+rand(Math.min(a,b)),aa=randomPins(a),bb=randomPins(b),order=Array(a).fill(null);
  for(let q=0;q<k;q++)order[aa[q]-1]=bb[q];
  verify(order,b,{connectors:{J51:pick(a),J52:pick(b)},traceWidth:[12,20,28][rand(3)]},i%48===0);
  summary.stress++;
}
assert.equal(summary.orientations,4*summary.exhaustive);
assert.equal(summary.rebuilt,188);
console.log(JSON.stringify(summary,null,2));
