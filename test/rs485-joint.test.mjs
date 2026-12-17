import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectBus} from '../src/rs485.mjs';
import {terminationSurvey,lineOhms} from '../src/rs485-meter.mjs';
import {jointFit} from '../src/rs485-joint.mjs';

const get=k=>JSON.parse(readFileSync(new URL('../examples/stations/'+k+'.json',import.meta.url),'utf8'));
const c=get('trunk'),cfg=get('meter');
const r=inspectBus(c,{CTRL:get('netlists/master'),LINE:get('netlists/relay'),END:get('netlists/end')});

test('two individually plausible readings can be impossible on the same physical bus',()=>{
  for(const reading of [{CTRL:61.24},{END:63.05}])
    assert.ok(terminationSurvey(r,cfg,reading).candidates.includes('1,0,1'));
  const m=terminationSurvey(r,cfg,{CTRL:61.24,END:63.05});
  assert.equal(m.joint.marginalCount,1);assert.equal(m.state,'inconsistent');
  assert.deepEqual(m.joint.excluded,['1,0,1']);assert.ok(m.joint.boxes>0);
  const x=jointFit(lineOhms,m.loop,m.patterns.find(p=>p.key===m.target),cfg,[[0,61.24],[2,63.05]],1);
  assert.equal(x.status,'unresolved');assert.equal(x.boxes,1);
});

test('every retained witness replays all actual probes with common values and meter errors',()=>{
  let seed=931;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32)*2-1;
  const initial=terminationSurvey(r,cfg);
  let proven=0,unresolved=0;
  for(const p of initial.patterns)for(let trial=0;trial<12;trial++){
    const loop=initial.loop.map(v=>v*(1+random()*.05));
    const shunts=p.counts.map(n=>n?1/Array.from({length:n},()=>1/(120*(1+random()*.01))).reduce((a,b)=>a+b):null);
    const raw=lineOhms(loop,shunts);
    const obs=raw.map(v=>v===null?'open':v+random()*(.002*v+.1));
    const values=Object.fromEntries(initial.path.map((k,i)=>[k,obs[i]]));
    const m=terminationSurvey(r,cfg,values);
    assert.ok(m.candidates.includes(p.key),'lost a physically generated solution '+p.key);
    for(const t of m.joint.tests){
      if(t.status==='unresolved'){unresolved++;continue;}
      if(t.status==='excluded')continue;
      assert.equal(t.status,'witness');proven++;
      const counts=m.patterns.find(k=>k.key===t.key).counts;
      for(const [i,v] of t.loop.entries())assert.ok(Math.abs(v-initial.loop[i])<=.05*initial.loop[i]+1e-9);
      for(const [i,v] of t.shunts.entries()){
        if(!counts[i])assert.equal(v,null);
        else assert.ok(Math.abs(counts[i]*v-120)<=1.2+1e-9);
      }
      const replay=lineOhms(t.loop,t.shunts);assert.deepEqual(t.predicted,replay);
      replay.forEach((v,j)=>v===null?assert.equal(obs[j],'open'):assert.ok(Math.abs(obs[j]-v)<=.002*v+.1+1.1e-9));
    }
    if(m.state==='unique')assert.deepEqual(m.candidates,[p.key]);
    assert.ok(m.joint.boxes<=m.joint.budget);
  }
  assert.ok(proven>=225);assert.ok(unresolved<30);
});

test('zero tolerance readings, a physically open line model, and high precision limits remain explicit',()=>{
  const exact={...cfg,meterPct:0,absoluteOhm:0,resistorPct:0,loopPct:0};
  const open=terminationSurvey(r,exact,{CTRL:'open',LINE:'open'});
  assert.equal(open.state,'unique');assert.deepEqual(open.joint.tests[0].shunts,[null,null,null]);
  const obs=lineOhms([3.2,5.7],[120,null,120]);
  const m=terminationSurvey(r,exact,{CTRL:obs[0],END:obs[2]});assert.equal(m.state,'unique');
  assert.deepEqual(m.candidates,[m.target]);assert.equal(m.joint.tests[0].status,'witness');
  const wrong=terminationSurvey(r,exact,{CTRL:obs[0]+1e-6});assert.equal(wrong.state,'inconsistent');
});
