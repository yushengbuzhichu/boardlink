import assert from 'node:assert/strict';
import {layoutAdapter} from '../src/layout.mjs';
import {auditCopper} from '../src/copper.mjs';
import {checkProcess,routingComparison} from '../src/fabrication.mjs';

function* permutations(a,k=0){
  if(k===a.length){yield a;return;}
  for(let i=k;i<a.length;i++){
    [a[k],a[i]]=[a[i],a[k]];
    yield* permutations(a,k+1);
    [a[k],a[i]]=[a[i],a[k]];
  }
}
// Independent certificate for feasibility in the two ordered-layer model.
function descendingTriple(a){
  for(let i=0;i<a.length;i++)for(let j=0;j<i;j++)for(let k=0;k<j;k++)
    if(a[k]>a[j]&&a[j]>a[i])return true;
  return false;
}
const rows=[];
let seed=9793261;
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
for(let n=2;n<=16;n++){
  const a=Array.from({length:n},(_,i)=>i+1);
  function* stress(){
    yield [...a].reverse();
    yield a;
    for(let k=0;k<998;k++){
      for(let i=n-1;i>0;i--){
        const j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j],a[i]];
      }
      yield a;
    }
  }
  const row={pins:n,set:n<=8?'all':'stress',cases:0,noVias:0,maxVias:0,minGapMil:Infinity,oldVias:0,newVias:0,matchedBound:0};
  for(const order of n<=8?permutations(a):stress()){
    // Use maximum width for worst-case clearance, minimum width for continuity.
    for(const traceWidth of [28,12]){
      const layout=layoutAdapter(order,{traceWidth});
      const result=auditCopper(layout,order);
      checkProcess(layout,result);
      if(traceWidth===28){
        const reference=layoutAdapter(order,{traceWidth,reference:true});
        const compare=routingComparison(layout,reference);
        row.oldVias+=reference.vias.length;row.newVias+=result.viaCount;
        if(result.viaCount===compare.channelLowerBound)row.matchedBound++;
      }
      assert.equal(result.connected,n);
      assert.equal(result.viaCount>0,descendingTriple(order));
      row.minGapMil=Math.min(row.minGapMil,result.clearanceMil);
      row.maxVias=Math.max(row.maxVias,result.viaCount);
      if(!result.viaCount&&traceWidth===28)row.noVias++;
    }
    row.cases++;
  }
  rows.push(row);
}
const exhaustive=rows.slice(0,7).reduce((s,r)=>s+r.cases,0);
assert.equal(exhaustive,46232);
console.log(JSON.stringify({scope:'geometric verification only',widthsMil:[28,12],exhaustive,
  stress:rows.slice(7).reduce((s,r)=>s+r.cases,0),rows},null,2));
