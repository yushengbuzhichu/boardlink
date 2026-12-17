import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspect,suggest,makeWires,judge,normalizeProject} from '../src/engine.mjs';
import {makeSample} from '../src/samples.mjs';
import {library} from '../src/library.mjs';
const data=library();
const sample=id=>makeSample(structuredClone(data),id);
const codes=r=>r.current.rows.flatMap(w=>w.items.map(e=>e.code));

test('C01 四芯逐项有证据，输入保持原样',()=>{
  const p=sample('C01'), original=structuredClone(p);
  const result=inspect(p);
  assert.deepEqual(result.current.totals,{pass:4,pending:0,conflict:0,connected:4});
  assert.deepEqual(p,original);
  assert.equal(suggest(p),null);
  assert.ok(result.current.rows.every(r=>r.a.board&&r.b.net&&r.items[0].message));
});
for(const [id,expected,order] of [
  ['C02',['POWER_GROUND','TX_TX','RX_RX','POWER_GROUND'],'1234'],
  ['C03',['COMPATIBLE','TX_TX','RX_RX','GROUND'],'1234'],
  ['C04',['POWER_SIGNAL','POWER_SIGNAL','COMPATIBLE','GROUND'],'2134']
]) test(id+' 真实网表交叉检查，唯一修正后复查',()=>{
  const p=sample(id), result=inspect(p);
  assert.deepEqual(codes(result),expected);
  if(id==='C04'){
    assert.equal(result.baseline.status,'pass');
    assert.equal(result.diff.changes.length,2);
    assert.deepEqual(result.diff.newConflicts.map(r=>r.id),['1','2']);
    assert.equal(result.diff.newConflicts[0].before.b.net,'VIN');
    assert.equal(result.diff.newConflicts[0].after.b.net,'DRV_RX');
  }
  const fix=suggest(p);
  assert.equal(fix.wires.map(w=>w.b).join(''),order);
  const checked=inspect({...p,wires:fix.wires});
  assert.equal(checked.current.status,'pass');
  if(id==='C04')assert.deepEqual(checked.diff.newConflicts,[]);
});
test('C05 缺少电压必须待确认，补充参数后复测',()=>{
  const p=sample('C05');
  assert.equal(inspect(p).current.status,'pending');
  assert.equal(codes(inspect(p))[0],'INPUT_VOLTAGE_UNKNOWN');
  assert.equal(suggest(p),null);
  p.right.pins[0].voltage=[4.75,5.25];
  assert.equal(inspect(p).current.status,'pass');
});
test('B01 要求整个输出范围落在允许范围内，含边界',()=>{
  const p=sample('B01');
  assert.equal(codes(inspect(p))[0],'VOLTAGE_RANGE');
  p.right.pins[0].voltage=[4.75,5.25];
  p.left.pins[0].voltage=[4.75,5.25];
  assert.equal(inspect(p).current.status,'pass');
  p.left.pins[0].voltage=[4.5,5.25];
  assert.equal(inspect(p).current.status,'conflict');
});
test('B02 两侧缺失的必接针都要报告',()=>{
  const p=sample('B02'), result=inspect(p);
  assert.deepEqual(result.current.rows.filter(r=>r.status==='conflict').map(r=>[r.a?.ref,r.b?.ref]),[['J1',undefined],[undefined,'J2']]);
  assert.equal(codes(result).filter(c=>c==='REQUIRED_OPEN').length,2);
});
test('端点不确定或未接，绝不默认为通过',()=>{
  const p=sample('C01');
  p.left.pins[1].net='';
  p.left.pins[0].role='unknown';
  assert.equal(inspect(p).current.totals.pending,2);
  p.wires=[];p.right.pins[0].required=null;
  assert.equal(inspect(p).current.totals.pending,1);
  p.right.pins[0].required=false;
  assert.equal(inspect(p).current.totals.pass,1);
  p.wires=[{id:'blue',a:'99',b:'1'}];
  assert.ok(codes(inspect(p)).includes('PIN_REMOVED'));
});
test('不猜测歧义线序，拒绝重复占针、非法类型、电压倒置',()=>{
  const p=sample('C03');
  p.left.pins[1].role='rx';p.left.pins[1].voltage=[3,3.6];
  p.right.pins[1].role='tx';p.right.pins[1].voltage=[3.3,3.3];
  p.wires=makeWires(p.left,p.right,'reverse');
  assert.equal(suggest(p),null);
  p.wires[1].b=p.wires[0].b;
  assert.throws(()=>inspect(p),/重复占用/);
  for(const bad of [{role:'constructor'},{required:'true'},{voltage:[2,1]},{voltage:[0,Infinity]},{voltage:['3.3',5]}]){
    const c=sample('C01'); Object.assign(c.left.pins[0],bad);
    assert.throws(()=>normalizeProject(c));
  }
});
test('同向、禁止连接和通用信号都按声明处理',()=>{
  const p=sample('C01'),a=p.left.pins[1],b=p.right.pins[1];
  assert.equal(judge({...a,role:'nc'},b)[0].code,'NC_CONNECTED');
  assert.equal(judge({...a,role:'out'},b)[0].level,'pending');
  assert.equal(judge({...a,role:'in'},b)[0].code,'IN_IN');
});
