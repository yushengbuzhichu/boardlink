// Independent current divider, no conductance matrix or catalogue calls.
// Four parallel-circuit positions, two stock options or unchanged, every
// permitted single loss. Compare current, absolute voltage and both limits.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {assessPower,powerCases} from '../src/power-review.mjs';
const sample=async k=>JSON.parse(await readFile(new URL('../examples/field/pump-'+k+'.json',import.meta.url),'utf8'));
const [system,initial,stock]=await Promise.all(['system','power','stock'].map(sample));
const cores=['W:1','W:2','W:5','W:6'],rated=[2000,3000,4000],r20=[84.2,53.2,33.2],od=[1.4,1.6,1.8];
const epsilon=1e-6;
const eq=(a,b)=>assert.ok(Math.abs(a-b)<epsilon,String(a)+' != '+b);
let scenarios=0,pins=0,assignments=0,qualified=0,minimum=5,leastArea=Infinity,optimum;
for(let code=0;code<81;code++){
  const levels=cores.map((_,i)=>Math.floor(code/3**i)%3);
  const profile=structuredClone(initial);profile.cores={};
  const rs=levels.map((k,i)=>{
    profile.cores[cores[i]]={awg:24-2*k,odMm:od[k]};
    return r20[k]*.85*(1+30*.00393)+12;
  });
  const r=assessPower(system,profile);
  let valid=true;
  for(const t of powerCases(r)){
    const cut=cores.indexOf(t.id),currents=[],res=[];
    for(const [a,b] of [[0,1],[2,3]]){
      const conductance=(a===cut?0:1/rs[a])+(b===cut?0:1/rs[b]);
      res.push(1/conductance);
      for(const j of [a,b])currents[j]=j===cut?0:1800/(rs[j]*conductance);
    }
    let count=0;
    for(const [i,id] of cores.entries())if(i!==cut){
      const rows=t.contactReview.contacts.filter(c=>c.core===id);
      assert.equal(rows.length,2);
      for(const contact of rows){
        eq(contact.peakMa,currents[i]);eq(contact.ratedMa,rated[levels[i]]);
        eq(contact.marginMa,rated[levels[i]]*.7-currents[i]);pins++;
        if(currents[i]>rated[levels[i]]*.7+epsilon)count++;
      }
    }
    const margin=1500-1.8*(res[0]+res[1]);eq(t.marginMv,margin);
    assert.equal(t.issues.length,count);assert.equal(t.status==='pass',!count&&margin>=0);
    valid&&=count===0&&margin>=100;scenarios++;
  }
  assert.equal(r.status==='pass',valid);
  if(valid){
    qualified++;
    const moves=levels.filter(Boolean).length;
    const area=levels.reduce((s,k)=>s+[0,.324-.205,.519-.205][k],0);
    if(moves<minimum||moves===minimum&&area<leastArea){minimum=moves;leastArea=area;optimum=levels.map(k=>24-2*k);}
  }
  assignments++;
}
const plan=assessPower(system,initial,{stock,fix:true});
assert.equal(plan.plan.changes.length,minimum);
assert.deepEqual(plan.plan.changes.map(t=>t.awg),optimum);
assert.equal(plan.plan.checked,assignments);eq(plan.plan.addedMm3,leastArea*850);
console.log(JSON.stringify({assignments,scenarios,pins,qualified,minimum,optimum,matched:true},null,2));
