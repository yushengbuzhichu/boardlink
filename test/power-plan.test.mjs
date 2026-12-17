import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assembleRig} from '../src/rig.mjs';
import {rigLibrary} from '../src/library.mjs';
import {planPower} from '../src/power-plan.mjs';
import {powerReport} from '../src/power.mjs';

const read=k=>JSON.parse(readFileSync(new URL('../examples/system/power/'+k+'.json',import.meta.url),'utf8'));
const kit=rigLibrary();
const ids=['H1:1','H1:2','H1:9','H2:1','H2:2','H2:6'],watch=['H1:2','H1:9','H2:2','H2:6'];
const inputs=()=>[assembleRig(kit,'redundant'),{...read('rover'),watch:watch.slice()},read('stock')];
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-7,`${x} != ${y}`);

test('change the fewest eligible cores, minimize extra copper among ties and replay the serialized amendment',()=>{
  const args=inputs(),saved=structuredClone(args);
  const r=planPower(...args);
  assert.deepEqual(args,saved);assert.equal(r.state,'optimal');assert.ok(r.exact&&r.feasible);
  assert.deepEqual(r.layers.map(t=>[t.changes,t.checked,t.feasible,t.complete]),
    [[0,1,0,true],[1,6,0,true],[2,15,0,true],[3,20,3,true]]);
  assert.equal(r.checked,42);assert.equal(r.rejected.length,6);
  assert.ok(r.rejected.every(x=>x.candidate==='W18'&&x.reason.includes('不匹配')));
  assert.deepEqual(r.changes.map(c=>c.id),['H1:1','H2:1','H2:2']);
  assert.equal(r.changes[2].ends[0].model,'B06B-BNISK-A-1');
  assert.equal(r.changes[2].ends[1].mate,'BNIRP-06V-B-M');
  close(r.addedMm3,286.65);close(Math.min(...r.scores.map(t=>t.voltage)),10.60327854807319);
  const verify=powerReport(args[0],JSON.parse(JSON.stringify(r.profile)),{scan:true});
  assert.equal(verify.status,'pass');assert.deepEqual(verify.failed,[]);
  assert.equal(verify.nominal.branches.find(t=>t.id==='H1:1').maxMa,1000);
  assert.ok(verify.trials.some(t=>!t.required&&t.state==='open'));
});

// Direct reduction of this fixture only, independent of both the DC kernel
// and the search. Check ALL 64 masks including the layers the planner skipped.
function brute(mask,off){
  const R=ids.map((id,i)=>(mask>>i&1?33.2:53.2)*(i<3?.55:.46)*1.1572+10);
  const parallel=(i,j)=>off===ids[i]?R[j]:off===ids[j]?R[i]:R[i]*R[j]/(R[i]+R[j]);
  const g=.845*parallel(1,2)+.62*parallel(4,5);
  const feed=.81*R[0]+.62*R[3];
  return {voltage:100-feed-g,logic:60-g};
}
test('every upgrade subset vs series/parallel reduction, including locked cores and infeasible reserves',()=>{
  for(const reserve of [0,2,4,8,10,12,14,18,24,35]){
    for(const locked of [false,true]){
      const [p,s,stock]=inputs();stock.reserveMv=reserve;
      if(locked)p.harnesses[0].wires[0].locked=true;
      const actual=planPower(p,s,stock),all=[];
      for(let mask=0;mask<64;mask++){
        if(locked&&(mask&1))continue;
        const selected=ids.filter((_,i)=>mask>>i&1);
        const cases=['',...watch].map(off=>brute(mask,off));
        if(cases.every(v=>v.voltage>=reserve&&v.logic>=10))
          all.push({ids:selected,volume:selected.reduce((v,id)=>v+(id.startsWith('H1')?550:460)*.195,0)});
      }
      all.sort((a,b)=>a.ids.length-b.ids.length||a.volume-b.volume);
      assert.equal(actual.feasible,all.length>0);assert.ok(actual.exact);
      if(locked)assert.ok(actual.rejected.some(t=>t.id==='H1:1'&&t.reason.includes('锁定')));
      if(!all.length){assert.equal(actual.state,'infeasible');continue;}
      assert.equal(actual.changes.length,all[0].ids.length);close(actual.addedMm3,all[0].volume);
      const index=actual.changes.reduce((m,c)=>m|(1<<ids.indexOf(c.id)),0);
      for(const row of actual.scores){
        const expected=brute(index,row.open[0]);close(row.voltage,expected.voltage);close(row.logic,expected.logic);
      }
    }
  }
});

test('structural disconnection, an unchanged design and an incomplete budget have distinct outcomes',()=>{
  const [p,s,stock]=inputs();
  const z=planPower(p,s,stock,{open:['H2:2','H2:6']});
  assert.equal(z.state,'disconnected');assert.deepEqual(z.witness.open,['H2:2','H2:6']);
  assert.deepEqual(z.witness.affected,[{id:'DRV/J30.1',positive:false,negative:true}]);
  const trivial=planPower(p,{...s,watch:[]},stock);
  assert.equal(trivial.state,'unchanged');assert.equal(trivial.checked,1);assert.equal(trivial.changes.length,0);
  const a=planPower(p,s,stock,{budget:1});
  assert.equal(a.state,'incomplete');assert.ok(!a.exact&&!a.feasible);assert.equal(a.profile,undefined);
  const b=planPower(p,s,stock,{budget:41});
  assert.equal(b.state,'incomplete');assert.ok(!b.exact&&b.feasible);assert.ok(!b.layers.at(-1).complete);
  assert.equal(powerReport(p,b.profile).status,'pass');
  assert.equal(planPower(p,s,stock,{budget:42}).state,'optimal');
});

test('stock filter preserves measured DCR, per-core bounds, original locks, and validates both crimp ends',()=>{
  const [p,s,stock]=inputs();
  s.cores['H1:1']={dcr20:54,endsMohm:[4,6],maxMa:910};
  const without=planPower(p,s,stock);
  assert.ok(without.rejected.some(r=>r.id==='H1:1'&&r.reason.includes('20 °C')));
  stock.stock[0].dcr20=33.3;
  const measured=planPower(p,s,stock);
  const part=measured.profile.cores['H1:1'];
  assert.equal(part.dcr20,33.3);assert.equal(part.maxMa,910);assert.deepEqual(part.endsMohm,[4,6]);
  stock.groups[0].ends[1].contact='SXA-001T-P0.6';
  const blocked=planPower(p,s,stock);
  assert.equal(blocked.state,'infeasible');
  const msg=blocked.rejected.find(t=>t.id==='H1:1'&&t.candidate==='W20').reason;
  assert.match(msg,/HUB\/J20/);assert.ok(!msg.includes('CTRL/J10'));
  stock.groups[0].ends[1].contact='UNKNOWN';
  assert.throws(()=>planPower(p,s,stock),/压接件/);
});

test('material order cannot hide a second gauge or silently increase a branch rating',()=>{
  const [p,s,stock]=inputs();
  for(const g of stock.groups)g.ends=[0,1].map(()=>({family:'vh',contact:'SVH-21T-P1.1'}));
  const x=planPower(p,s,stock);
  assert.equal(x.rejected.length,0);assert.equal(x.layers[1].checked,12);
  stock.stock.reverse();stock.groups.reverse();for(const g of stock.groups){g.candidates.reverse();g.cores.reverse();}
  const y=planPower(p,s,stock);
  assert.deepEqual(x.changes,y.changes);assert.equal(y.changes.length,2);
  stock.stock.forEach(m=>m.maxMa=1);
  assert.equal(planPower(p,s,stock).state,'infeasible');
});

test('reject incorrect stock, contact, group and budget declarations',()=>{
  for(const change of [
    s=>s.reserveMv=-1,s=>s.logicReserveMv=NaN,s=>s.stock[0].odMm=0,s=>s.stock[0].maxMa=null,
    s=>s.groups[0].cores.push('1'),s=>s.groups[1].cores.push('3'),s=>s.groups[0].ends.pop(),
    s=>s.groups[0].candidates.push('W16'),s=>s.groups[0].candidates.push('W20'),
    s=>s.groups[1].ends[0].family='ph',s=>s.stock.push(s.stock[0]),s=>s.stock[0].AWG=22
  ]){const [p,s,m]=inputs();change(m);assert.throws(()=>planPower(p,s,m));}
  const [p,s,stock]=inputs();
  const split=structuredClone(stock.groups[0]);split.cores=[stock.groups[0].cores.pop()];
  split.ends[1]={family:'vh',contact:'SVH-21T-P1.1'};stock.groups.push(split);
  assert.throws(()=>planPower(p,s,stock),/板座/);
  for(const budget of [0,1.5,50001,null])assert.throws(()=>planPower(...inputs(),{budget}),/预算/);
});
