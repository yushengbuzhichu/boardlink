import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {root} from '../src/library.mjs';
import {connectInput} from '../src/connect-io.mjs';
import {loadSystem} from '../src/system-io.mjs';
import {example} from '../src/io.mjs';
import {incomingPlan,blankReadings,analyzeReadings,simulateCable} from '../src/continuity.mjs';
import {assessCable,inspectionRecord,verifyInspection,correctiveOrder} from '../src/inspection.mjs';
import {verifyOrder,printOrder,testCSV,checkReturn} from '../src/repair.mjs';
import {matrixCSV,incomingCSV,readIncoming} from '../src/incoming-sheet.mjs';
import {incomingSummary,incomingHTML} from '../src/incoming-report.mjs';
import {evaluateIncoming,incomingFiles} from '../src/incoming-io.mjs';
const target=async id=>incomingPlan((await connectInput(id)).project);
const rig=async (key='v1',id='H2')=>incomingPlan((await loadSystem(key)).project,id);
const planned=p=>p.tests.map(t=>t.connected?'1':'0').join('');
const byGroups=(p,groups)=>{
  const group=new Map(groups.flatMap((c,i)=>c.map(k=>[k,i])));
  for(const point of p.points)if(!group.has(point.id))group.set(point.id,group.size+groups.length);
  return p.tests.map(t=>Number(group.get(t.p)===group.get(t.q))).join('');
};
test('直接接收通过的装配，内含同端检查与所有空孔；仅已接触点时不能作全孔结论',async()=>{
  const p=await target('drive'),only=await incomingPlan(p.project,undefined,{populated:true});
  assert.deepEqual([p.points.length,p.tests.length,p.screen.length],[15,105,42]);
  assert.deepEqual([only.points.length,only.tests.length,only.screen.length],[12,66,21]);
  assert.deepEqual(only.excluded,['A.6','A.7','A.8']);
  assert.equal((await inspectionRecord(p,planned(p))).status,'pass');
  assert.equal((await inspectionRecord(only,planned(only))).status,'pending');
  const bits=byGroups(p,[...p.rows.map(w=>['A.'+w.a,'B.'+w.target]),['A.6','A.8']]);
  const ret=assessCable(p,bits);assert.equal(ret.canRepin,false);
  assert.ok(ret.groups.some(v=>v.kind==='spareLinked'));assert.equal(ret.status,'conflict');
  assert.notEqual(p.reference,only.reference);
  assert.equal(readIncoming(only,matrixCSV(only)),blankReadings(only));
});
test('整机并发三类缺陷投影到原装配，给出跨三板真路径，保留原网表与非目标线束',async()=>{
  const p=await rig(),orig=structuredClone(p.project);
  const bits=simulateCable(p,'mixed'),r=assessCable(p,bits);
  assert.ok(!r.canRepin&&r.complete&&r.consistent);assert.deepEqual(r.openPairs,[3]);
  assert.deepEqual(r.groups.map(g=>g.kind),['cross','cross','isolated','bridge','ok','isolated']);
  assert.deepEqual(r.groups[3].points,['A.4','A.5','B.4','B.5']);assert.equal(r.wrong.length,9);
  const short=r.installed.findings.find(f=>f.code==='POWER_SHORT');
  assert.ok(short.path.includes('HUB/J21.1')&&short.path.includes('DRV/J30.2')&&short.path.includes('CTRL/J10.2'));
  assert.ok(short.rows.every(s=>bits[s-1]==='1'));assert.equal(short.rows.length,2);
  assert.ok(r.installed.findings.some(f=>f.code==='DRIVER_FIGHT'));
  assert.deepEqual(p.project,orig);
  await assert.rejects(()=>correctiveOrder(p,bits,{anchorA:true}),/桥接/);
});
test('双板桥接、同端短接和断线不反推物理故障位置，明确连通证据',async()=>{
  const p=await target('drive');
  const r=assessCable(p,simulateCable(p,'bridge'));
  assert.equal(r.groups[0].kind,'bridge');assert.ok(r.installed.findings.some(f=>f.code==='POWER_SHORT'));
  const sameSide=assessCable(p,byGroups(p,[['A.1','A.2'],['B.1','B.2']]));
  assert.equal(sameSide.groups.filter(g=>g.kind==='sameSide').length,2);
  assert.equal(sameSide.canRepin,false);
  const opened=assessCable(p,simulateCable(p,'open'));
  assert.deepEqual(opened.openPairs,[1]);assert.equal(opened.installed.status,'conflict');
});
test('物理孔位与设计分开判断，公共供电触点换位依然违反指定图纸',async()=>{
  const plan=await target('field'),bits=simulateCable(plan,'swap'),r=await inspectionRecord(plan,bits);
  assert.equal(plan.design,'pass');assert.equal(r.result.installed.status,'pass');
  assert.equal(r.result.wrong.length,4);assert.equal(r.status,'conflict');
  assert.equal(r.result.changes.length,2);
  const bad=await rig('v2'),same=await inspectionRecord(bad,planned(bad));
  assert.equal(same.result.state,'match');assert.equal(same.status,'conflict');assert.equal(same.result.canRepin,false);
  assert.match(incomingSummary(bad,same),/目标设计未通过/);
});
test('二次返工仅完整双射、接受 A 端基准、目标通过且未触及锁定时允许，复测覆盖空位',async()=>{
  const p=await target('drive'),bits=simulateCable(p,'swap');
  await assert.rejects(()=>correctiveOrder(p,bits),/基准/);
  const info={anchorA:true,origin:'demo',unit:'D-17'};
  const order=await correctiveOrder(p,bits,info);
  assert.equal(order.moved,2);assert.equal(order.steps.length,3);assert.equal(order.tests.length,105);
  assert.ok(order.rows.every(w=>!['6','7','8'].includes(w.a)));
  assert.deepEqual(order.project,p.project);
  assert.equal(order.source.origin,'demo');assert.match(printOrder(order),/模拟演示/);
  assert.deepEqual(await verifyOrder(order),order);
  assert.deepEqual(order.tests,p.tests.map(({i,j,...t})=>t));
  assert.equal(checkReturn(order,testCSV(order)).status,'pending');
  const forged=structuredClone(order);forged.source.origin='entered';
  await assert.rejects(()=>verifyOrder(forged),/不一致/);
  const proj=structuredClone(p.project);proj.wires[0].locked=true;
  const q=await incomingPlan(proj);
  await assert.rejects(()=>correctiveOrder(q,bits,info),/锁定/);
  const mismatch=structuredClone(q);mismatch.project.title='另一版本';
  await assert.rejects(()=>correctiveOrder(mismatch,bits,info),/变化/);
  const failed=await rig('v2');await assert.rejects(()=>correctiveOrder(failed,simulateCable(failed,'swap'),info),/目标装配/);
});
test('部分观测和矛盾环均没有可下发的线序，优先复测有最短通路证据的测点',async()=>{
  const p=await rig(),mixed=simulateCable(p,'contradiction'),r=assessCable(p,mixed);
  assert.equal(r.state,'inconsistent');assert.equal(r.installed,null);assert.deepEqual(r.groups,[]);
  assert.ok(r.revisit.length&&r.cycles.length);
  for(const c of r.cycles){
    assert.equal(mixed[c.open-1],'0');
    let start=p.tests[c.open-1].p;
    for(const seq of c.chain){
      assert.equal(mixed[seq-1],'1');const e=p.tests[seq-1];assert.ok([e.p,e.q].includes(start));
      start=start===e.p?e.q:e.p;
    }
    assert.equal(start,p.tests[c.open-1].q);
  }
  const partial=[...blankReadings(p)];
  for(const seq of [r.cycles[0].open,...r.cycles[0].chain])partial[seq-1]=mixed[seq-1];
  assert.equal(assessCable(p,partial.join('')).state,'inconsistent');
  const s=assessCable(p,simulateCable(p,'screen'));
  assert.deepEqual([s.state,s.measured,s.screen.inferred,s.status],['screened',21,45,'pending']);
  assert.ok(s.next&&!s.canRepin);
  assert.throws(()=>analyzeReadings(p,'1'.repeat(65)),/逐行/);
  const sparse=assessCable(p,'0'+blankReadings(p).slice(1));
  assert.equal(sparse.state,'deviation');assert.ok(!sparse.installed);assert.deepEqual(sparse.groups,[]);
});
test('按序 CSV 与双向矩阵接受部分及完整读数，拒绝串单、错序、篡改、模拟冒充和非对称数据',async()=>{
  const {project:pair}=await example('C01');
  pair.left.pins[0].number='01,正"端';pair.wires[0].a='01,正"端';
  const p=await incomingPlan(pair),bits=planned(p),opt={origin:'entered',unit:'=2+1'};
  const line=incomingCSV(p,bits,opt),matrix=matrixCSV(p,bits,opt);
  for(const table of [line,matrix]){
    assert.equal(readIncoming(p,table,opt),bits);
    assert.throws(()=>readIncoming(p,table,{origin:'demo',unit:opt.unit}));
    assert.throws(()=>readIncoming(p,table,{unit:'alien'}));
    assert.throws(()=>readIncoming(p,table.replace(p.reference,'IQ-OTHER'),opt));
    assert.throws(()=>readIncoming(p,table.slice(0,table.lastIndexOf('\n',table.length-3)),opt));
  }
  const rows=line.split('\r\n');[rows[3],rows[2]]=[rows[2],rows[3]];
  assert.throws(()=>readIncoming(p,rows.join('\r\n'),opt));
  assert.throws(()=>readIncoming(p,line.replace('"通","1"','"通","yes"'),opt));
  assert.throws(()=>readIncoming(p,line.replace('"序号"','"序"号"'),opt));
  assert.throws(()=>readIncoming(p,matrix.replace(/"1"/,'"0"'),opt),/正反/);
  assert.equal(readIncoming(p,matrix.replace(/"1"/,'""'),opt),bits);
  assert.throws(()=>readIncoming(p,matrix.replace('"-"','"0"'),opt),/对角线/);
  const demo=incomingCSV(p,bits,{origin:'demo'});assert.throws(()=>readIncoming(p,demo));
  assert.throws(()=>readIncoming(p,demo,{origin:'demo',unit:'未编号'}));
  assert.throws(()=>readIncoming(p,demo.replace('"1"','"no"'),{origin:'demo'}));
});
test('保留多轮变化，异常后的首轮一致需复测，历史、判据、来源和图纸摘要均须一致',async()=>{
  const p=await target('field'),unit='BATCH-3',base={unit,origin:'demo'};
  const round=async (scenario,prior=[])=>inspectionRecord(p,simulateCable(p,scenario),{...base,scenario,prior});
  const a=await round('open'),b=await round('intact',a.rounds),c=await round('intact',b.rounds),d=await round('open',c.rounds);
  assert.equal(b.status,'pending');assert.ok(b.trend.repeat);assert.equal(c.status,'pass');
  assert.deepEqual(d.trend.flaps,[1]);assert.equal(d.rounds.length,4);
  assert.deepEqual((await verifyInspection(d,p)).record,d);
  const changes=[o=>o.rounds.reverse(),o=>o.rounds[0].readings=planned(p),o=>o.rounds[2].sha256='0'.repeat(64),
    o=>o.result.state='match',o=>o.trend.flaps=[],o=>o.design='pending',o=>o.origin='entered',o=>o.project.title='stale'];
  for(const edit of changes){const bad=structuredClone(d);edit(bad);await assert.rejects(()=>verifyInspection(bad));}
  await assert.rejects(()=>inspectionRecord(p,planned(p),{prior:a.rounds,unit}),/来源/);
  await assert.rejects(()=>verifyInspection(c,{sha256:'other'}),/不一致/);
  assert.match(incomingHTML(p,b),/独立复测/);
});
test('不接受超大端口、空线束、错误针号和未授权的混合读数',async()=>{
  const {project:p}=await example('C01');
  await assert.rejects(()=>incomingPlan({...p,wires:[]}),/至少/);
  const b=structuredClone(p);b.wires[1].a='removed';await assert.rejects(()=>incomingPlan(b),/移除/);
  for(let i=5;i<=65;i++)p.right.pins.push({number:String(i),net:'N'+i,role:'nc'});
  await assert.rejects(()=>incomingPlan(p),/64/);
  await assert.rejects(()=>evaluateIncoming('C01',{scenario:'intact',read:'unused'}),/混用/);
  const home=await target('C01');assert.throws(()=>simulateCable(home,'mixed'),/5/);
});
test('验收报告、返工工单和模拟表单标注来源，离线 CLI 退出码区分待测、冲突与匹配',async()=>{
  const t=await evaluateIncoming('drive',{scenario:'swap',repin:true,anchorA:true,unit:'<img src=x>'});
  const files=incomingFiles(t);
  assert.ok(files['simulated-readings.csv']&&files['simulated-readings-matrix.csv']&&files['retest.csv']);
  assert.match(files['work-order.html'],/模拟演示/);assert.doesNotMatch(files['inspection.html'],/<img/);
  assert.equal(readIncoming(t.plan,files['matrix.csv'],{unit:t.record.unit}),blankReadings(t.plan));
  for(const [args,code] of [[['C01'],3],[['drive','--scenario','swap'],2],[['field','--scenario','intact'],0],
    [['v1','--harness','H2','--scenario','mixed'],2],[['field','--scenario','screen'],3],[['drive','--repin'],1]]){
    const r=spawnSync(process.execPath,['bin/boardlink.mjs','incoming',...args,'--json'],{cwd:root,encoding:'utf8',windowsHide:true});
    assert.equal(r.status,code,r.stderr);
  }
});
