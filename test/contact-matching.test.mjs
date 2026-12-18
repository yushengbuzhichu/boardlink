import test from 'node:test';
import assert from 'node:assert/strict';
import {coverContacts} from '../src/contact-matching.mjs';

// Independent enumerator visits partial injections (including unconnected
// contacts), without dummies, dual values, or the production matching code.
function oracle(a,b,edges){
  const winners=[],used=new Set(),mapping=[];
  let best=Infinity;
  function go(i,total){
    if(total>best)return;
    if(i===a.length){
      if(b.some((need,j)=>need&&!used.has(j)))return;
      if(total<best){winners.length=0;best=total;}
      winners.push([...mapping]);return;
    }
    if(!a[i]){mapping.push(null);go(i+1,total);mapping.pop();}
    edges[i].forEach((cost,j)=>{
      if(cost===null||used.has(j))return;
      used.add(j);mapping.push(j);go(i+1,total+cost);mapping.pop();used.delete(j);
    });
  }
  go(0,0);
  return {best,winners};
}
function check(a,b,cost){
  const manual=oracle(a,b,cost),result=coverContacts(a,b,cost);
  assert.equal(result.feasible,Number.isFinite(manual.best));
  if(!result.feasible){
    const w=result.witness;
    assert.ok(w&&w.required.length>w.available.length);
    const need=w.side==='A'?a:b,target=w.side==='A'?b:a;
    assert.ok(w.required.every(i=>need[i]));
    const available=target.flatMap((_,j)=>w.required.some(i=>
      (w.side==='A'?cost[i][j]:cost[j][i])!==null)?[j]:[]);
    assert.deepEqual(new Set(available),new Set(w.available));return;
  }
  assert.equal(result.cost,manual.best);
  assert.ok(manual.winners.some(rows=>rows.every((v,i)=>result.chosen[i]===v)));
  result.optionsA.forEach((tags,i)=>assert.deepEqual(new Set(tags),new Set(manual.winners.map(x=>x[i]))));
  result.optionsB.forEach((tags,j)=>assert.deepEqual(new Set(tags),new Set(manual.winners.map(x=>{
    const i=x.indexOf(j);return i<0?null:i;
  }))));
}
test('独立穷举 3×3 全部边集及两侧必接集，核对所有最优边和每份缺口证书',()=>{
  const three=mask=>[1,2,4].map(bit=>!!(mask&bit));
  for(let mask=0;mask<512;mask++){
    const edges=three(0).map((_,i)=>three(0).map((_,j)=>mask&(1<<(i*3+j))?1:null));
    for(let a=0;a<8;a++)for(let b=0;b<8;b++)check(three(a),three(b),edges);
  }
});
test('不同针数、零成本与多种权重，独立核对 1200 组不等长的可选连接',()=>{
  let seed=7357;
  const next=m=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return (seed>>>8)%m;};
  for(let t=0;t<1200;t++){
    const side=()=>Array.from({length:next(6)},()=>next(2)===1);
    const a=side(),b=side();
    check(a,b,a.map(()=>b.map(()=>next(3)?next(4):null)));
  }
  assert.throws(()=>coverContacts([true],[true],[[1.2]]),/矩阵/);
});
