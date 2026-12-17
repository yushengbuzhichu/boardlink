import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {root,rigLibrary} from '../src/library.mjs';
import {assembleRig} from '../src/rig.mjs';
import {campaign,reproduceMutation} from '../src/campaign.mjs';
import {diagnosticSession,planIsolation} from '../src/diagnosis.mjs';
import {snapshot} from '../src/eda.mjs';
import {inspectSystem,normalizeSystem,solveHarness,traceSystem} from '../src/system.mjs';
import {adapterLibrary,adapterPath,loadAdapters,cleanAdapterNetlist} from '../src/adapter-io.mjs';
import {inspectAdapter,insertAdapter,reviewAdapters} from '../src/adapter.mjs';
import {auditSystem,systemHTML,systemCSV} from '../src/system-report.mjs';
const kit=rigLibrary(),rig=(v='sealed')=>assembleRig(kit,v);
const rows=adapterLibrary(),full=rows.find(r=>r.id==='bridge-6');
const h2=s=>s.harnesses.find(x=>x.id==='H2');
const mutate=fn=>{const a=structuredClone(full);fn(a);return a;};

test('A01 三份工程同快照，原理图与 PCB 共 32 个端点一一对应，两项详细检查均通过',async()=>{
  const list=await loadAdapters();
  assert.deepEqual(list,rows);
  let pins=0;
  for(const a of list){
    const b=inspectAdapter(a);
    const evidence=JSON.parse(readFileSync(join(root,'examples/adapters/evidence',a.id+'-check.json'),'utf8'));
    assert.deepEqual(await snapshot(adapterPath(a.id)),evidence.proof.before);
    assert.deepEqual(evidence.proof.before,evidence.proof.after);
    assert.ok(evidence.proof.consistent&&evidence.proof.sessionClosed&&evidence.proof.sourceUnchanged);
    assert.ok(Object.values(evidence.format).every(v=>v.warning===0&&v.error===0));
    assert.equal(evidence.matching,true);assert.equal(a.live,false);
    pins+=b.order.length*2;
  }
  assert.equal(pins,32);
  assert.deepEqual(inspectAdapter(full).order.map(p=>p.to),['2','1','4','3','5','6']);
  await assert.rejects(()=>loadAdapters({ids:['../unapproved']}),/未找到/);
});

test('A02 封胶 H2 原地换序无解，仅电源与串口同时转接的样板通过整机',()=>{
  const s=rig(),old=structuredClone(s),plan=solveHarness(s,'H2');
  assert.equal(plan.checked,1);assert.equal(plan.feasible,0);assert.equal(plan.locked.length,6);
  const r=reviewAdapters(s,'H2',rows);
  assert.deepEqual(s,old);
  assert.equal(r.base.counts.conflict,3);
  assert.deepEqual(r.accepted,['bridge-6']);
  assert.deepEqual(r.candidates.map(c=>c.status),['pass','conflict','rejected']);
  assert.deepEqual(r.candidates[1].findings.map(f=>f.code),['POWER_SHORT']);
  assert.match(r.candidates[2].reason,/针号集合/);
  assert.deepEqual([r.target.checked,r.target.feasible,r.target.minChanges,r.target.bestCount],[720,2,4,1]);
  assert.deepEqual(r.target.pairs,inspectAdapter(full).order.map(({from,to})=>({from,to})));
});

test('A03 插入保留原端子与锁定，只增加六对固定同号插合，导通穿过 J51、J52',()=>{
  const s=rig(),old=structuredClone(s),a=insertAdapter(s,'H2',full);
  assert.deepEqual(s,old);assert.deepEqual(h2(a.project).wires,h2(s).wires);
  assert.equal(a.current.status,'pass');
  assert.deepEqual(a.current.counts,{boards:5,cables:3,wires:19,connected:19,contacts:6,nets:8,conflict:0,pending:0});
  assert.equal(a.current.wires.length,19);assert.equal(a.current.contacts.length,6);
  assert.equal(a.paths.length,6);assert.ok(a.paths.every(w=>w.locked));
  assert.deepEqual(a.paths[0].pins.map(p=>p.pin),['HUB/J21.1','ADP/J51.1','ADP/J52.2','DRV/J30.2']);
  assert.equal(a.current.budgets[0].marginMa,90);
  const path=traceSystem(a.project,'CTRL/J10.1','DRV/J30.2');
  assert.deepEqual(path.map(p=>p.pin),['CTRL/J10.1','HUB/J20.1','HUB/J21.1','ADP/J51.1','ADP/J52.2','DRV/J30.2']);
  assert.deepEqual(path.at(-1).via,{type:'mating',tag:'MATE:2'});
  assert.deepEqual(traceSystem(a.project,'CTRL/J10.1','CTRL/J10.2'),[]);
  assert.deepEqual(normalizeSystem(JSON.parse(JSON.stringify(a.project))),a.project);
  const report=auditSystem(a.project);
  assert.equal(systemCSV(report).split('\r\n').length,21);
  assert.match(systemHTML(report),/6 对固定插合/);
  assert.match(systemHTML(report),/ADP\/J52.2/);
  report.adapter={...reviewAdapters(s,'H2',rows),applied:a};
  assert.match(systemHTML(report),/从原线芯到目标针脚/);
});

test('A04 换序反求以旧线束 B 端实际针号为自变量，不能将芯号当作插针',()=>{
  const s=rig(),w=h2(s).wires;
  [w[0].b,w[3].b]=[w[3].b,w[0].b];
  const r=reviewAdapters(s,'H2',rows);
  assert.equal(r.accepted.length,0);
  assert.deepEqual(r.target.pairs.map(p=>p.to),['3','1','4','2','5','6']);
  assert.ok(w.every(p=>p.locked));
  w[2].b=null;
  assert.throws(()=>insertAdapter(s,'H2',full),/断开的线芯/);
  const missing=reviewAdapters(s,'H2',rows);
  assert.equal(missing.target,null);assert.ok(missing.designNote);
  assert.ok(missing.candidates.every(c=>c.status==='rejected'));
});

test('A05 网表漂移、隐含元件、并针、错网、缺 DRC 均拒绝，任何候选都需独立重算',()=>{
  assert.throws(()=>inspectAdapter(mutate(a=>a.pcb.components[0].pins[0].net='ALIEN')),/逐针网络不一致/);
  const both=fn=>mutate(a=>{fn(a.schematic);fn(a.pcb);});
  assert.throws(()=>inspectAdapter(both(n=>n.components.push({designator:'R1',pins:[{number:'1',net:'PWR'}]}))),/两个连接器/);
  assert.throws(()=>inspectAdapter(both(n=>n.components.push({designator:'U9',pins:[]}))),/无法识别/);
  assert.throws(()=>cleanAdapterNetlist({components:[...full.pcb.components,{}]}),/未标注/);
  assert.throws(()=>inspectAdapter(both(n=>n.components[1].pins[0].net='RET_B')),/合并针/);
  assert.throws(()=>inspectAdapter(both(n=>n.components[0].pins[0].net='')),/空网/);
  assert.throws(()=>inspectAdapter(both(n=>n.components[1].pins[0].net='BROKEN')),/没有导通/);
  assert.throws(()=>inspectAdapter(mutate(a=>a.checks.schematic=null)),/检查记录/);
  assert.throws(()=>inspectAdapter(mutate(a=>a.checks.pcb.count=1)),/检查记录/);
  assert.throws(()=>inspectAdapter(mutate(a=>a.checks.pcb.passed='false')),/检查记录/);
  const bad=mutate(a=>a.checks.pcb.passed=false);
  assert.equal(reviewAdapters(rig(),'H2',[bad]).accepted.length,0);
});

test('A06 插合对不可换序、不可当作新增线芯注入或拆开，诊断保留实际导通',()=>{
  const {project}=insertAdapter(rig(),'H2',full);
  assert.throws(()=>solveHarness(project,'MATE'),/固定插合/);
  assert.throws(()=>insertAdapter(project,'MATE',full),/不存在/);
  for(const mutate of [h=>h.wires.pop(),h=>h.wires[0].locked=false,h=>h.wires[0].b=null]){
    const bad=structuredClone(project);mutate(bad.harnesses.at(-1));
    assert.throws(()=>normalizeSystem(bad),/固定插合/);
  }
  const c=campaign(project);assert.equal(c.total,72);assert.equal(c.opens,19);
  assert.ok(c.cases.every(t=>t.harness!=='MATE'));
  assert.throws(()=>reproduceMutation(project,{mode:'open',harness:'MATE',cores:['2']}),/没有/);
  const hidden=['HUB','ADP'],p=planIsolation(project,{hidden});
  assert.equal(p.hypotheses.length,126);assert.equal(p.ends.length,6);
  assert.equal(p.intact.unresolvedPairs,82);
  assert.equal(p.best.cost,3);
  const ds=diagnosticSession(project,{hidden,release:p.best.release});
  assert.equal(ds.verify().correct,126);
  assert.equal(ds.simulate('0|CTRL/J10.1|DRV/J30.2','OK'),true);
  assert.equal(ds.simulate('0|CTRL/J10.1|DRV/J30.2','open/H2:1'),false);
  assert.equal(inspectSystem(project).status,'pass');
});
