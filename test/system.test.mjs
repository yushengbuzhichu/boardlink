import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {root,rigLibrary} from '../src/library.mjs';
import {assembleRig} from '../src/rig.mjs';
import {snapshot} from '../src/eda.mjs';
import {inspectSystem,traceSystem,solveHarness,applyPlan,compareSystem,normalizeSystem} from '../src/system.mjs';
const kit=rigLibrary(), rig=v=>assembleRig(kit,v);
test('七套原生工程哈希与实测记录一致，板内 DRC 均通过',async()=>{
  for(const id of Object.keys(kit.netlists)){
    const read=suffix=>JSON.parse(readFileSync(join(root,'examples/system/evidence',id+'-'+suffix),'utf8'));
    if(['control-9','hub-9'].includes(id)){
      const m=read('checks.json');
      assert.deepEqual(m.proof.before,await snapshot(join(root,'examples/system/eda',id,'BL-'+id+'.eprj3')));
      for(const v of [m.schematic,m.pcb])assert.deepEqual(v,{passed:true,count:0});
      assert.ok(Object.values(m.format).every(v=>!v.error&&!v.warning));continue;
    }
    assert.deepEqual(read('schCheck.json'),[]);
    assert.equal(read('pcbCheck.json').state,'passed');
    assert.equal(read('pcbCheck.json').totalCount,0);
    const manifest=read('checks.json');
    assert.deepEqual(await snapshot(join(root,'examples/system/eda',id,'BL-'+id+'.eprj3')),manifest.source);
    assert.ok(Object.values(manifest.validated).every(v=>!v.error&&!v.warning));
  }
});
test('S01 正常系统有 19 芯、8 个连通网络，5 V 余量 90 mA',()=>{
  const a=inspectSystem(rig('v1'));
  assert.deepEqual(a.counts,{boards:4,cables:3,wires:19,connected:19,nets:8,conflict:0,pending:0});
  assert.deepEqual(a.budgets.map(b=>b.marginMa),[90,265]);
  assert.equal(traceSystem(rig('v1'),'CTRL/J10.1','CTRL/J10.2').length,0);
});
test('S02 第二根回地形成跨板短接，最短证据路径和影响范围各自独立',()=>{
  const {current,added,changedPins}=compareSystem(rig('v1'),rig('v2'));
  assert.deepEqual(changedPins,['DRV/J30.1','DRV/J30.2','DRV/J30.3','DRV/J30.4']);
  assert.deepEqual(added.map(f=>f.code),['POWER_SHORT','TX_TX','RX_RX']);
  assert.equal(current.counts.nets,7);
  assert.deepEqual(added[0].path.map(p=>p.pin),['CTRL/J10.1','HUB/J20.1','HUB/J21.1','DRV/J30.1','DRV/J30.6','HUB/J21.6','HUB/J20.2','CTRL/J10.2']);
  assert.deepEqual(added[0].pathWires,['H1:1','H2:1','H2:6','H1:2']);
  assert.ok(added[0].affected.includes('SEN/J40.1'));
  assert.equal(added[0].affected.length,14);
});
test('S03 完全枚举可动端子，4 针改动是唯一最优值',()=>{
  const data=rig('v2'),old=structuredClone(data), plan=solveHarness(data,'H2');
  assert.deepEqual(data,old);
  assert.deepEqual([plan.checked,plan.feasible,plan.minMoves,plan.bestCount],[720,2,4,1]);
  assert.deepEqual(plan.distribution,[1,0,15,40,135,264,265]);
  assert.equal(plan.plan.map(w=>w.b).join(''),'214356');
  const fixed=applyPlan(data,plan);
  assert.equal(inspectSystem(fixed).status,'pass');
  assert.throws(()=>compareSystem(old,fixed),/固定旧线束/);
  assert.throws(()=>applyPlan(rig('locked'),plan),/锁定/);
});
test('S04 锁定错误端子后无可行解',()=>{
  const r=solveHarness(rig('locked'),'H2');
  assert.deepEqual([r.checked,r.feasible,r.plan],[120,0,null]);
});
test('S05 过载和资料缺失不能用改线掩盖',()=>{
  const p=rig('overload'),r=inspectSystem(p);
  assert.deepEqual(r.findings.map(f=>f.code),['OVER_BUDGET']);
  assert.equal(r.budgets[0].marginMa,-100);
  assert.equal(solveHarness(p,'H2').feasible,0);
  assert.equal(inspectSystem(rig('unknown')).status,'pending');
  p.boards[3].ports[0].pins[0].drawMa=280;
  assert.equal(inspectSystem(p).status,'pass');
});
test('S06 同电平且收发互补但控制通道接反',()=>{
  const r=inspectSystem(rig('crossed'));
  assert.deepEqual(r.findings.map(f=>f.code),['SERVICE_MISMATCH','SERVICE_MISMATCH']);
});
test('不存在跨板同名网自动合并，空芯、锁定与重复占用受约束',()=>{
  const p=rig('v1');p.harnesses[0].wires[1].b=null;
  const r=inspectSystem(p);
  assert.ok(r.findings.some(f=>f.code==='REQUIRED_OPEN'));
  assert.equal(traceSystem(p,'CTRL/J10.2','DRV/J30.2').length,0);
  assert.throws(()=>solveHarness(p,'H1'),/缺芯/);
  p.harnesses[0].wires[1].b='1';
  assert.throws(()=>normalizeSystem(p),/重复/);
});

test('九芯工况新增的是第二根真实电气回线，原工况不变，不沿用固定旧线束比较',async()=>{
  const {loadSystem}=await import('../src/system-io.mjs');
  const {project:p,baseline}=await loadSystem('redundant');
  assert.equal(baseline,null);
  const r=inspectSystem(p);assert.equal(r.status,'pass');assert.equal(r.counts.wires,20);
  assert.equal(inspectSystem(rig('v1')).counts.wires,19);
  const h=p.harnesses.find(c=>c.id==='H1');
  assert.deepEqual(h.wires.at(-1),{id:'9',a:'9',b:'9',locked:false});
  assert.equal(p.boards.find(b=>b.id==='CTRL').ports[0].pins.at(-1).role,'gnd');
  h.wires[1].b=null;
  const wired=traceSystem(p,'CTRL/J10.2','DRV/J30.2').map(t=>t.via?.tag);
  assert.ok(wired.includes('H1:9'));assert.ok(!wired.includes('H1:2'));
  h.wires[8].b=null;
  assert.deepEqual(traceSystem(p,'CTRL/J10.2','DRV/J30.2'),[]);
});
