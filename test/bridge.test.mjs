import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,access} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {connectInput} from '../src/connect-io.mjs';
import {example} from '../src/io.mjs';
import {bridgeRequest,retainedRequest,verifyBridge} from '../src/bridge.mjs';
import {enteredMap} from '../src/pin-map.mjs';
import {incomingPlan,simulateCable} from '../src/continuity.mjs';
import {inspectionRecord} from '../src/inspection.mjs';
import {buildDesign,designInputs} from '../src/design-io.mjs';
import {layoutAdapter} from '../src/layout.mjs';
import {evaluateIncoming} from '../src/incoming-io.mjs';
const drive=(await connectInput('drive')).project;
const read=(map)=>{
  const l=layoutAdapter(map),net=()=>({components:l.components.map(c=>({designator:c.ref,
    pins:c.pads.map(p=>({number:String(p.number),net:p.net}))}))});
  const check={passed:true,count:0};
  return {id:'mirror',name:'fixture',checks:{pcb:check,schematic:check},schematic:net(),pcb:net()};
};
test('目标接法直接制板时取物理针号，打乱线芯和端口存储顺序不会换针',()=>{
  const p=structuredClone(drive);
  p.left.pins.reverse();p.right.pins.reverse();p.wires.reverse();
  const request=bridgeRequest(p);
  assert.deepEqual(request.order,[2,1,4,3,5,null,null,null,6]);
  assert.deepEqual(request.spares,['J51.6','J51.7','J51.8']);
  assert.equal(request.paths.find(x=>x.a==='9').adapterIn,'9');
  const result=verifyBridge(request,read(request.map));
  assert.deepEqual(result.effective.wires,p.wires);
  assert.equal(result.current.status,'pass');
  assert.throws(()=>verifyBridge(request,read(enteredMap('2 1 4 3 5 6 NC NC NC',6))));
  assert.throws(()=>verifyBridge({...request,paths:request.paths.slice(1)},read(request.map)));
});
test('拼接完整成品线按实际出口而非 A 针编号，仅映射到已确认的目标',async()=>{
  const p=structuredClone(drive);p.wires[0].locked=true;
  const plan=await incomingPlan(p);
  const record=await inspectionRecord(plan,simulateCable(plan,'swap'),{unit:'M17',origin:'demo',scenario:'swap'});
  assert.equal(record.result.canRepin,false);
  const r=await retainedRequest(record);
  assert.deepEqual(r.order,[2,1,3,4,5,6]);
  assert.equal(r.lead.source.origin,'demo');assert.equal(r.lead.source.readingsHash,record.rounds[0].sha256);
  const applied=verifyBridge(r,read(r.map));
  assert.equal(applied.current.status,'pass');
  assert.equal(applied.paths.find(x=>x.a==='9').adapterIn,'6');
  assert.deepEqual(applied.effective.wires,p.wires);
  assert.equal(r.before.status,'conflict');
  assert.throws(()=>verifyBridge(r,read([1,2,3,4,5,6])));
  const changed=structuredClone(r);changed.lead.map.order[0]=2;changed.lead.map.order[1]=1;
  assert.throws(()=>verifyBridge(changed,read(r.map)),/变化/);
});
test('归档后存在桥接、断芯、未测孔、换样件或反复变化都不能按单纯错位出板',async()=>{
  for(const scenario of ['mixed','intact','screen','bridge','open','contradiction']){
    const {record}=await evaluateIncoming('drive',{scenario});await assert.rejects(()=>retainedRequest(record));
  }
  const excluded=await evaluateIncoming('drive',{scenario:'swap',populated:true});
  await assert.rejects(()=>retainedRequest(excluded.record),/预留/);
  const {record,plan}=await evaluateIncoming('drive',{scenario:'intact'});
  const r=await inspectionRecord(plan,simulateCable(plan,'swap'),{origin:'demo',scenario:'swap',prior:record.rounds});
  await assert.rejects(()=>retainedRequest(r),/变化/);
  r.unit='another';await assert.rejects(()=>retainedRequest(r),/样件|摘要/);
  await assert.rejects(()=>retainedRequest({}),/请选择/);
});
test('接法不安全、无连接、针号不连续或成品线缺芯均拒绝，不能重新猜测另一套接法',async()=>{
  for(const k of ['C03','B01','C05','B02']){
    const {project}=await example(k);assert.throws(()=>bridgeRequest(project),/冲突/);
  }
  const p=structuredClone(drive);
  p.left.pins[5].number='A6';p.wires[5].a='A6';
  assert.throws(()=>bridgeRequest(p),/实体孔位/);
  assert.throws(()=>bridgeRequest(drive,{map:enteredMap('1 2 3 4 5 6 NC NC NC',6)}),/没有引出 A.9/);
  assert.throws(()=>designInputs({project:drive,direct:true,order:[1,2]}));
  assert.throws(()=>designInputs({project:drive,direct:true,harness:'AB'}));
});
test('成品线档案不可伪装现场记录，模拟来源保留到输出包和报告',async()=>{
  const tmp=await mkdtemp(join(tmpdir(),'bl-bridge-'));
  const {record}=await evaluateIncoming('drive',{scenario:'swap'});
  const r=await buildDesign(join(tmp,'first'),{inspection:record,draft:true});
  assert.equal(r.report.mode,'retained');assert.equal(r.report.status,'draft');
  assert.match(r.report.entry,/BL-DEMO-ADP-/);
  assert.match(r.files['project/sch/Interface/P1.esch2'],/SIMULATION ONLY/);
  assert.match(r.files['project/pcb/PCB1.epcb2'],/DEMO ONLY/);
  assert.ok(r.files['SIMULATION.txt']);assert.match(r.files['index.html'],/模拟演示/);
  assert.deepEqual(JSON.parse(r.files['inspection.json']),record);
  assert.equal(JSON.parse(r.files['bridge.json']).paths.length,6);
  record.origin='entered';
  const invalid=join(tmp,'invalid');
  await assert.rejects(()=>buildDesign(invalid,{inspection:record,draft:true}));
  await assert.rejects(()=>access(invalid),{code:'ENOENT'});
});
