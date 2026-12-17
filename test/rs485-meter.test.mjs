import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectBus} from '../src/rs485.mjs';
import {lineOhms,minimumTaps,terminationSurvey} from '../src/rs485-meter.mjs';

const get=k=>JSON.parse(readFileSync(new URL('../examples/stations/'+k+'.json',import.meta.url),'utf8'));
const example=()=>[get('trunk'),{CTRL:get('netlists/master'),LINE:get('netlists/relay'),END:get('netlists/end')}];
const bus=()=>inspectBus(...example());
const cfg=get('meter');
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
const byKey=(m,key)=>m.patterns.find(p=>p.key===key);

test('ladder reduction includes both conductors and counts the tap shunt only once',()=>{
  assert.deepEqual(lineOhms([1,3],[null,null,null]),[null,null,null]);
  assert.deepEqual(lineOhms([1,3],[null,120,null]),[121,120,123]);
  const result=lineOhms([2,2],[120,120,120]);
  close(result[1],1/(1/120+2/122));close(result[0],result[2]);
  close(result[0],1/(1/120+1/(2+1/(1/120+1/122))));
  for(const a of [[[],[2]],[[1],[2]],[[0],[null,120]],[[1],[0,120]],[[Infinity],[1,1]]])
    assert.throws(()=>lineOhms(...a));
});

test('a two-station test covers the reference against every alternative, unrelated faults can overlap',()=>{
  const r=bus(),m=terminationSurvey(r,cfg);
  assert.equal(m.patterns.length,20);assert.equal(m.state,'unmeasured');
  assert.equal(m.design,m.target);assert.equal(m.target,'1,0,1');
  assert.deepEqual(m.verifyEnds.stations,['CTRL','END']);assert.equal(m.verifyEnds.guaranteed,true);
  assert.equal(m.verifyEnds.pairs,19);assert.equal(m.verifyEnds.ties,1);
  assert.equal(m.fixed.minimum,3);assert.equal(m.fixed.pairs,190);
  assert.equal(m.fixed.ambiguous,3);assert.equal(m.fixed.guaranteed,false);
  assert.deepEqual(m.verifyEnds.layers.map(x=>x.covering),[0,0,1,1]);
  const ref=byKey(m,m.target),alt=byKey(m,'1,1,0');
  close(ref.ranges[0].nominal,120*128.9/248.9);close(ref.ranges[1].nominal,123.2*125.7/248.9);
  close(alt.ranges[0].nominal,120*123.2/243.2);close(alt.ranges[2].nominal,alt.ranges[0].nominal+5.7);
  for(const p of m.patterns){
    const readings=Object.fromEntries(m.path.map((id,i)=>[id,p.ranges[i].nominal??'open']));
    assert.ok(terminationSurvey(r,cfg,readings).candidates.includes(p.key));
    for(const [i,id] of m.path.entries())for(const k of ['lo','hi']){
      assert.ok(terminationSurvey(r,cfg,{[id]:p.ranges[i][k]??'open'}).candidates.includes(p.key));
    }
  }
});

test('adaptive questions retain ties, distinguish open and inconsistent, and respect inaccessible taps',()=>{
  const r=bus(),run=(v,opt={})=>terminationSurvey(r,{...cfg,...opt},v);
  const first=run({CTRL:60.79});assert.deepEqual(first.candidates,['2,0,0','1,1,0']);
  assert.deepEqual(first.remaining,{id:'LINE',worstRemaining:1});assert.equal(first.state,'ambiguous');
  const second=run({CTRL:60.79,END:66.49});
  assert.deepEqual(second.candidates,['1,1,0']);assert.equal(second.state,'unique');assert.equal(second.remaining,null);
  assert.deepEqual(run({LINE:'open'}).candidates,['0,0,0']);
  for(const v of [{CTRL:0},{LINE:'open',END:120},{CTRL:1e6}]){
    assert.equal(run(v).state,'inconsistent');assert.equal(run(v).remaining,null);
  }
  const restricted=run({CTRL:60.79},{access:['CTRL']});
  assert.equal(restricted.remaining,null);assert.equal(restricted.verifyEnds.guaranteed,false);
  const loose=run({},{absoluteOhm:100});assert.equal(loose.verifyEnds.guaranteed,false);
  assert.equal(loose.verifyEnds.minimum,1); // open is still distinct
  assert.equal(run({},{maxCount:2}).patterns.length,10);
});

test('survey reports declared placements separately from observations, including duplicate shunts',()=>{
  const [c,n]=example();c.stations[2].unfitted=['R3'];c.external=[{id:'PLUG',station:'CTRL',ohm:120}];
  const m=terminationSurvey(inspectBus(c,n),cfg,{CTRL:62.15,END:62.15});
  assert.equal(m.design,'2,0,0');assert.deepEqual(m.candidates,[m.target]);
  close(byKey(m,m.design).ranges[1].nominal,63.2);
  assert.deepEqual(byKey(m,m.design).placements,['CTRL','CTRL']);
});

test('survey fails closed on broken prerequisites and out-of-model values',()=>{
  for(const edit of [(c,n)=>n.CTRL.components.find(x=>x.designator==='R3').designator='D4',
    (c,n)=>n.END.components.find(x=>x.designator==='R3').name='121R',
    c=>{c.cables[0].loopOhm=undefined;},c=>c.cables.pop(),c=>{c.cables[0].wires[2].b=null;},
    c=>{c.cables[0].wires[2].b='4';c.cables[0].wires[3].b='3';}]){
    const [c,n]=example();edit(c,n);const r=inspectBus(c,n);
    assert.throws(()=>terminationSurvey(r,cfg));
  }
  const r=bus();
  for(const code of ['PORT_LEGS','GROUND_PIN','UNMAPPED','INCOMPLETE','NO_COMMON'])
    assert.throws(()=>terminationSurvey({...r,issues:[{code}]},cfg));
  for(const settings of [{ohm:100},{ohm:NaN},{maxCount:1},{maxCount:2.5},{maxCount:4},{access:[]},
    {access:['END','END']},{access:['J1']},{loopPct:-1},{meterPct:100},{absoluteOhm:Infinity},{extra:1}]){
    assert.throws(()=>terminationSurvey(r,{...cfg,...settings}));
  }
  for(const v of [{LINE:'60'},{LINE:-1},{LINE:null},{NOPE:1},{LINE:NaN},{LINE:true}])
    assert.throws(()=>terminationSurvey(r,cfg,v));
  assert.throws(()=>terminationSurvey(r,{...cfg,access:['CTRL']},{LINE:60}));
});

test('subset optimizer agrees with brute-force enumeration of every accessible subset and pair',()=>{
  let seed=9473;
  const rand=max=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>4)%max;
  for(let n=2;n<=8;n++)for(let trial=0;trial<6;trial++){
    const ids=Array.from({length:n},(_,i)=>'S'+i),allow=ids.filter((_,i)=>i===0||rand(4));
    const patterns=Array.from({length:12},(_,i)=>({key:String(i),ranges:ids.map(()=>{
      const lo=rand(12);return rand(10)?{lo,hi:lo+rand(5),nominal:lo}:{lo:null,hi:null,nominal:null};
    })}));
    const anchor=trial%2?'0':null,sets=[];
    for(const a of patterns)for(const b of patterns){
      if(a.key>=b.key||anchor!==null&&a.key!==anchor&&b.key!==anchor)continue;
      sets.push(allow.filter(k=>{
        const x=a.ranges[ids.indexOf(k)],y=b.ranges[ids.indexOf(k)];
        return x.lo===null||y.lo===null?x.lo!==y.lo:x.lo>y.hi||y.lo>x.hi;
      }));
    }
    const valid=[];
    for(let bits=0;bits<2**allow.length;bits++){
      const taps=allow.filter((_,i)=>bits>>i&1);
      if(sets.every(s=>!s.length||s.some(k=>taps.includes(k))))valid.push(taps);
    }
    const expected=Math.min(...valid.map(a=>a.length)),m=minimumTaps(ids,patterns,allow,anchor);
    assert.equal(m.minimum,expected);assert.equal(m.ties,valid.filter(x=>x.length===expected).length);
    assert.equal(m.ambiguous,sets.filter(x=>!x.length).length);
    assert.ok(valid.some(t=>t.join()===m.stations.join()));
    assert.equal(m.layers.reduce((s,r)=>s+r.checked,0),2**allow.length);
  }
  const singleton=(n)=>({key:String(n),ranges:[{lo:n,hi:n,nominal:n}]});
  assert.equal(minimumTaps(['x'],[singleton(1),singleton(1+1.5e-9)],['x']).ambiguous,1);
  assert.equal(minimumTaps(['x'],[singleton(1),singleton(1+3e-9)],['x']).ambiguous,0);
  assert.throws(()=>minimumTaps(Array(13).fill('X'),[],[]));
});
