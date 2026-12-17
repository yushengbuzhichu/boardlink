import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rigLibrary} from '../src/library.mjs';
import {assembleRig} from '../src/rig.mjs';
import {auditResilience} from '../src/resilience.mjs';
import {traceSystem} from '../src/system.mjs';
const kit=rigLibrary(),rig=v=>assembleRig(kit,v);
const ground=p=>auditResilience(p,'CTRL/J10.2','DRV/J30.2');

test('两根下游 GND 仍共享上游单点，九芯改版消除单芯故障，仍共用线束',()=>{
  for(const [v,min,breaks] of [['v1',1,['H1:2']],['redundant',2,[]]]){
    const p=rig(v),before=structuredClone(p),r=ground(p);
    assert.equal(r.minimumCores,min);assert.deepEqual(r.criticalCores,breaks);
    assert.deepEqual(r.criticalCables,['H1','H2']);assert.equal(r.bundles.upper,1);
    assert.equal(r.paths.length,min);assert.deepEqual(p,before);
    assert.equal(r.replay.cores.length,v==='v1'?19:20);assert.equal(r.replay.cables.length,3);
    const opened=(cores=[],cables=[])=>{
      const q=structuredClone(p);
      for(const h of q.harnesses)for(const w of h.wires)if(cores.includes(h.id+':'+w.id)||cables.includes(h.id))w.b=null;
      return traceSystem(q,r.from,r.to).length>0;
    };
    for(const t of r.replay.cores)assert.equal(opened([t.id]),t.connected);
    for(const t of r.replay.cables)assert.equal(opened([],[t.id]),t.connected);
    assert.equal(opened(r.cut),false);assert.equal(opened([],r.bundles.cut),false);
    if(min===2){
      assert.deepEqual(r.paths.map(path=>path.map(p=>p.id)),[['H1:2','H2:2'],['H1:9','H2:6']]);
      const power=auditResilience(p,'CTRL/J10.1','DRV/J30.1');
      assert.equal(power.minimumCores,1);assert.deepEqual(power.criticalCores,['H1:1','H2:1']);
    }
  }
});
test('区分原本断路、固定连通、缺芯和普通线束，锁定端不免除断芯风险',()=>{
  const p=rig('v1'),a='DRV/J30.2',b='DRV/J30.6';
  const fixed=auditResilience(p,a,b);
  assert.equal(fixed.state,'fixed');assert.equal(fixed.minimumCores,null);
  assert.equal(auditResilience(p,a,'CTRL/J10.1').state,'open');
  for(const args of [[a,a],[a,'BAD/J0.1'],['',a]])assert.throws(()=>auditResilience(p,...args));
  const h=p.harnesses[1];h.wires[1].b=null;h.wires[5].locked=true;
  const r=ground(p);assert.deepEqual(r.missing,['H2:2']);assert.deepEqual(r.criticalCores,['H1:2','H2:6']);
  h.wires[5].b=null;const o=ground(p);assert.equal(o.minimumCores,0);assert.equal(o.state,'open');
  assert.deepEqual(o.criticalCores,[]);
  const q=rig('v1');q.harnesses[0].kind='mating';q.harnesses[0].wires.forEach(w=>w.locked=true);
  const m=ground(q);assert.equal(m.minimumCores,2);assert.deepEqual(m.criticalCables,['H2']);
  assert.equal(m.replay.cores.length,11);
  assert.equal(auditResilience(q,'CTRL/J10.2','HUB/J20.2').state,'fixed');
  assert.throws(()=>auditResilience(q,a,b,{budget:-1}));
});

// Model each graph node as its own copper island. The test board has a
// removable jumper harness per group. No pin appears on two harnesses.
function jumper(groups,budget=12000){
  const ports=[],harnesses=[];
  const port=(ref,nets)=>ports.push({ref,pins:nets.map((net,i)=>({number:String(i+1),net,role:'passive'}))});
  port('TP',['s','t']);
  for(const [i,pairs] of groups.entries()){
    port('X'+i,pairs.map(p=>p[0]));port('Y'+i,pairs.map(p=>p[1]));
    harnesses.push({id:'H'+i,from:'B/X'+i,to:'B/Y'+i,wires:pairs.map((_,j)=>({a:String(j+1),b:String(j+1)}))});
  }
  return auditResilience({title:'跳线矩阵',schema:'boardlink-system/1',boards:[{id:'B',name:'测试板',ports}],harnesses},
    'B/TP.1','B/TP.2',{budget});
}
test('残量反向边可撤销第一条最短路，最终证据不重复占用任何一芯',()=>{
  const groups=['sa','sb','ac','ad','bc','ct','dt'].map(x=>[x]);
  const r=jumper(groups);assert.equal(r.minimumCores,2);
  assert.deepEqual(r.paths.map(p=>p.map(e=>e.id)),[['H0:1','H3:1','H6:1'],['H1:1','H4:1','H5:1']]);
  assert.deepEqual(r.criticalCables,[]);
  const reverse=jumper(groups.map(([p])=>[[p[1],p[0]]]));
  assert.equal(reverse.minimumCores,2);
  assert.equal( reverse.paths[0][0].from,'B/Y0.1');
});
test('整束失效是成组删边，不在同束不同芯之间造出虚假通路',()=>{
  assert.equal(jumper([['sa','bt']]).state,'open');
  const groups=[['sa'],['sb'],['sc'],['sd'],['at','bt'],['ct','dt']];
  const r=jumper(groups);
  assert.equal(r.minimumCores,4);assert.equal(r.bundles.lower,2);assert.ok(r.bundles.exact);
  assert.deepEqual(r.bundles.cut,['H4','H5']);
  const limited=jumper(groups,0);assert.equal(limited.bundles.exact,false);
  assert.equal(limited.bundles.lower,2);assert.equal(limited.bundles.upper,4);
  const many=jumper([['sa','sb'],['sc','sd'],['se','sf'],['at','bt'],['ct','dt'],['et','ft']]);
  assert.equal(many.minimumCores,6);assert.equal(many.bundles.upper,3);assert.equal(many.bundles.exact,true);
});
test('确定性小型多重图，直接枚举全部断开子集复核断芯与整束最小值',()=>{
  let seed=9877;
  const rand=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8)%n;
  const min=(groups,cable)=>{
    const all=groups.flatMap((group,k)=>group.map(([x,y])=>({k,x,y})));
    const n=cable?groups.length:all.length;
    let best=n+1;
    for(let mask=0;mask<2**n;mask++){
      const count=mask.toString(2).split('1').length-1;
      if(count>=best)continue;
      const seen=new Set(['s']);
      for(let j=0;j<6;j++)for(const [i,{k,x,y}] of all.entries()){
        if(mask&(1<<(cable?k:i)))continue;
        if(seen.has(x))seen.add(y);
        if(seen.has(y))seen.add(x);
      }
      if(!seen.has('t'))best=count;
    }
    return best;
  };
  for(let k=0;k<120;k++){
    const groups=[],v='stuvwx';
    for(let n=2+rand(8);n>0;n--){
      if(!groups.length||rand(2))groups.push([]);
      groups[rand(groups.length)].push(v[rand(6)]+v[rand(6)]);
    }
    const used=groups.filter(a=>a.length),r=jumper(used);
    assert.equal(r.minimumCores,min(used,false),JSON.stringify(used));
    assert.equal(r.bundles?.upper??0,min(used,true),JSON.stringify(used));
    if(r.bundles)assert.equal(r.bundles.exact,true);
  }
});

import {replayOutage} from '../src/resilience.mjs';
test('指定断线重放给出绕行端点或断开后的双侧针号，输入不被改写',()=>{
  const q=rig('redundant'),old=structuredClone(q);
  const simulate=(kind,...items)=>replayOutage(q,'CTRL/J10.2','DRV/J30.2',kind,items);
  const a=simulate('cores','H1:2');assert.equal(a.connected,true);
  assert.deepEqual(a.route.map(w=>w.id),['H1:9','H2:2']);
  const b=simulate('cores','H1:2','H2:2');
  assert.deepEqual(b.route.map(w=>w.id),['H1:9','H2:6']);
  const c=simulate('cables','H1');assert.equal(c.connected,false);
  assert.equal(c.removed.length,9);assert.deepEqual(c.fromSide,['CTRL/J10.2','CTRL/J10.9']);
  assert.ok(c.toSide.includes('HUB/J20.9'));assert.ok(c.toSide.every(v=>!c.fromSide.includes(v)));
  assert.equal(simulate('cores','H1:9','H1:2').connected,false);
  for(const args of [['cores','H1'],['cables','H1:2'],['contacts','H2'],['cores','H2:6','H2:6'],['cores']])
    assert.throws(()=>simulate(...args));
  assert.deepEqual(q,old);
});
