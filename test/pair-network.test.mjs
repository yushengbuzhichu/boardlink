import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeProject,inspect,suggest,makeWires} from '../src/engine.mjs';
import {readNetlist,selectBoard} from '../src/netlist.mjs';
import {designRequest,verifyInsertion} from '../src/synthesis.mjs';
import {adapterLibrary} from '../src/adapter-io.mjs';
import {example} from '../src/io.mjs';

const issues=p=>inspect(p).current.rows.flatMap(r=>r.items.map(i=>i.code));
const double=async()=>{
  const {project:p}=await example('C01');
  p.left.pins.push({...p.left.pins[1],number:'5',net:'DIAG_TX'});
  p.right.pins.push({...p.right.pins[1],number:'5',net:'DIAG_RX'});
  p.wires=makeWires(p.left,p.right);
  return p;
};
test('两路同电压串口由功能标识区分，单侧声明保持待确认，基线跟踪通道变化',async()=>{
  const p=await double();
  assert.equal(suggest(p),null);
  p.left.pins[1].service='驱动';
  assert.ok(issues(p).includes('SERVICE_UNKNOWN'));
  p.left.pins[4].service='调试';p.right.pins[1].service='调试';p.right.pins[4].service='驱动';
  assert.equal(issues(p).filter(i=>i==='SERVICE_MISMATCH').length,2);
  const plan=suggest(p);assert.deepEqual(plan.wires.map(w=>w.b),['1','5','3','4','2']);
  assert.equal(inspect({...p,wires:plan.wires}).current.status,'pass');
  const before=structuredClone(p);
  p.baseline={left:before.left,right:before.right};p.left.pins[1].service='调试';
  assert.equal(inspect(p).diff.changes.length,1);
});
test('逐芯都相容但板内连成一网时，禁止短接独立输出或悄悄合并参考地',async()=>{
  const p=await double();
  p.right.pins[4].net=p.right.pins[1].net;
  assert.equal(issues(p).filter(i=>i==='NET_DRIVER_BRIDGE').length,2);
  assert.equal(inspect(p).current.status,'conflict');
  for(const pin of [p.left.pins[1],p.left.pins[4],p.right.pins[1],p.right.pins[4]])pin.role='gnd';
  assert.ok(issues(p).includes('NET_BRIDGE'));assert.equal(inspect(p).current.status,'pending');
  p.left.pins[1].net=p.left.pins[4].net;
  assert.equal(inspect(p).current.status,'pass');
  p.left.pins[1].role='tx';
  assert.ok(issues(p).includes('NET_DECLARATION'));
});
test('额定电流与功能标识从网表声明传入，仅一端有电流时不推断另一端',async()=>{
  const {project:p}=await example('C01');
  const a=selectBoard(readNetlist({components:[{designator:'J1',pins:[{number:'1',net:'VIN'}]}]}),
    {name:'P',ref:'J1',declarations:{1:{role:'supply',voltage:[5,5],service:'MAIN',maxMa:650,required:true}}});
  Object.assign(p.left.pins[0],a.pins[0]);
  p.right.pins[0].service='MAIN';
  assert.ok(issues(p).includes('BUDGET_UNKNOWN'));
  p.right.pins[0].drawMa=651;assert.ok(issues(p).includes('OVER_BUDGET'));
  p.right.pins[0].drawMa=650;assert.equal(inspect(p).current.status,'pass');
  for(const wrong of ['650',-1,Infinity]){
    p.right.pins[0].drawMa=wrong;
    assert.throws(()=>normalizeProject(p),/电流/);
  }
});
test('原装锁定禁止直接改针，外接换序板仍保留锁定芯和原孔位',async()=>{
  const {project:p}=await example('C04');p.wires[0].locked=true;
  assert.equal(suggest(p),null);
  const req=designRequest(p);
  assert.deepEqual(req.order,[2,1,3,4]);
  const result=verifyInsertion(req,adapterLibrary().find(a=>a.id==='bridge-4'));
  assert.equal(result.current.status,'pass');assert.deepEqual(result.original.wires,p.wires);
  assert.throws(()=>normalizeProject({...p,wires:[{a:'1',b:'1',locked:'no'}]}),/锁定/);
});
