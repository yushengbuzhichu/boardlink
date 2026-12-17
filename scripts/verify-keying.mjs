// Independent enumeration for small cases. No graph elimination or
// pruning. Retain the full set of minimizing assignments for comparison.
import assert from 'node:assert/strict';
import {solveKeyGraph} from '../src/keying-plan.mjs';

const seed=485031;
let state=seed;
const next=limit=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return Math.floor((state/4294967296)*limit);};
const summary={seed,cases:0,assignments:0,tied:0,separationNeeded:0,zeroRisk:0,maxWidth:0,matched:false};
for(let trial=0;trial<1400;trial++){
  const n=2+next(9),domains=[],edges=[];
  for(let i=0;i<n;i++){
    const mask=trial%7===0?7:1+next(7),panel=next(3),plug=next(3),one=next(5),two=next(5);
    domains.push([0,1,2].filter(k=>mask>>k&1).map(k=>({key:'ABC'[k],
      parts:Number(panel!==k)+Number(plug!==k),cost:(panel!==k?one:0)+(plug!==k?two:0)})));
    for(let j=0;j<i;j++)if(next(10)<trial%10)edges.push([j,i]);
  }
  const values=Array(n).fill(0),choices=domains.reduce((p,d)=>p*d.length,1);
  let best=Infinity,solutions=new Set();
  // One assignment changes at most 20 parts and costs at most 80 units.
  // Radices exceed those upper bounds so the ordering is independent.
  for(let c=0;c<choices;c++){
    let addr=c,parts=0,cost=0,collisions=0;
    for(let i=0;i<n;i++){
      const d=domains[i],k=addr%d.length;addr=Math.floor(addr/d.length);
      values[i]=k;parts+=d[k].parts;cost+=d[k].cost;
    }
    for(const [i,j] of edges)if(domains[i][values[i]].key===domains[j][values[j]].key)collisions++;
    const score=10000*collisions+100*cost+parts;
    if(score<best){best=score;solutions.clear();}
    if(score===best)solutions.add(values.join(''));
  }
  const r=solveKeyGraph(domains,edges,{limit:9,budget:500000});
  assert.equal(r.exact,true);assert.equal(r.minimumPairs*10000+r.cost*100+r.parts,best);
  assert.equal(r.count,String(solutions.size));assert.equal(r.witnesses.length,Math.min(9,solutions.size));
  for(const a of r.witnesses)assert.ok(solutions.delete(a.join('')),'invalid or duplicate witness '+trial);
  summary.cases++;summary.assignments+=choices;summary.tied+=Number(Number(r.count)>1);
  summary.maxWidth=Math.max(summary.maxWidth,r.plan.width);
  if(r.minimumPairs>0)summary.separationNeeded++;else summary.zeroRisk++;
}
summary.matched=true;console.log(JSON.stringify(summary,null,2));
