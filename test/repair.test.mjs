import test from 'node:test';
import assert from 'node:assert/strict';
import {moveTrace,repinOrder,repair,printOrder,repinCSV,testCSV,checkReturn,verifyOrder,instruction} from '../src/repair.mjs';
import {inspect} from '../src/engine.mjs';
import {inspectSystem,solveHarness,applyPlan} from '../src/system.mjs';
import {assembleRig} from '../src/rig.mjs';
import {makeSample} from '../src/samples.mjs';
import {library,rigLibrary} from '../src/library.mjs';
const data=library(),kit=rigLibrary(),pair=id=>makeSample(data,id),rig=id=>assembleRig(kit,id);
const fill=o=>o.tests.map(t=>Number(t.connected)).join('');

test('W01 整机四个端子自动生成两组六步操作，原装与锁定端子保持不变',async()=>{
  const src=rig('v2');src.harnesses[1].wires[5].locked=true;
  const before=structuredClone(src),o=await repair(src,'H2');
  assert.deepEqual(src,before);assert.equal(inspectSystem(o.project).status,'pass');
  assert.deepEqual(o.cycles,[['1','2'],['3','4']]);assert.equal(o.steps.length,6);
  assert.equal(o.moved,4);assert.equal(o.tests.length,66);assert.equal(o.rows[5].locked,true);
  assert.equal(o.rows[5].target,'6');assert.match(instruction(o.steps[0]),/暂存/);
  assert.equal(o.tests.filter(t=>t.connected).length,6);
  assert.deepEqual(await verifyOrder(JSON.parse(JSON.stringify(o))),o);
  assert.match(printOrder(o),/实物待测/);assert.match(printOrder(o),/60 对/);
  assert.equal(repinCSV(o).split('\r\n').length,8);
});

test('W02 双板走同一套工单流程，改动声明、夹带锁定变更、已有缺芯和无可行解均拒绝',async()=>{
  const o=await repair(pair('C04'));
  assert.equal(o.harness,'AB');assert.equal(o.tests.length,28);assert.equal(o.moved,2);
  assert.equal(inspect(o.project).current.status,'pass');
  const edited=structuredClone(o.project);edited.left.name='另一个版本';
  await assert.rejects(()=>repinOrder(o.original,edited),/来源已改变/);
  const x=rig('v2'),y=applyPlan(x,solveHarness(x,'H2'));
  x.harnesses[1].wires[0].locked=true;
  await assert.rejects(()=>repinOrder(x,y,'H2'),/锁定端子/);
  await assert.rejects(()=>repair(rig('sealed'),'H2'),/没有唯一/);
  await assert.rejects(()=>repair(pair('C05')),/没有唯一/);
  await assert.rejects(()=>repair(pair('B02')),/满接/);
  await assert.rejects(()=>repair(rig('v1'),'H2'),/无需退针/);
});

test('W03 与工单绑定的回填检查覆盖同端短接、错位、未测、误填和网表漂移',async()=>{
  const o=await repair(pair('C02')),expected=fill(o);
  const empty=checkReturn(o,testCSV(o));assert.equal(empty.status,'pending');assert.equal(empty.missing.length,28);
  assert.equal(checkReturn(o,testCSV(o,expected)).status,'pass');
  for(let k=0;k<expected.length;k++){
    const bits=[...expected];bits[k]=bits[k]==='1'?'0':'1';
    const r=checkReturn(o,testCSV(o,bits.join('')));
    assert.equal(r.status,'conflict');assert.equal(r.wrong.length,1);assert.equal(r.wrong[0].seq,k+1);
    bits[k]='?';assert.equal(checkReturn(o,testCSV(o,bits.join(''))).status,'pending');
  }
  const row=testCSV(o,expected);
  for(const bad of [row.replace(o.reference,'BL-TEST'),row.replace('A.1','A.8'),row.replace('"1"\r\n','"error"\r\n'),row.slice(0,-55)])assert.throws(()=>checkReturn(o,bad));
  const sameLength=await repair(pair('C04'));assert.throws(()=>checkReturn(sameLength,row),/工单号/);
  const stale=structuredClone(o);stale.steps[1].to='7';
  await assert.rejects(()=>verifyOrder(stale),/不一致/);
  const changed=structuredClone(o);changed.original.right.source.sha256='a'.repeat(64);
  await assert.rejects(()=>verifyOrder(changed),/来源已改变/);
});

test('W04 独立模拟暂存区和孔位占用，穷举 1 至 8 芯共 46,233 种排列',()=>{
  let count=0;
  for(let size=1;size<=8;size++){
    const pins=Array.from({length:size},(_,j)=>'B'+(j+1));
    function verify(p){
      const rows=pins.map((pin,i)=>({before:pin,target:p[i],core:'c'+i,locked:p[i]===pin}));
      const order=moveTrace(rows),current=new Map(rows.map(w=>[w.before,w.core]));
      let holding=null;
      for(const s of order.steps){
        if(s.from===null){assert.equal(holding,s.core);holding=null;}
        else{assert.equal(current.get(s.from),s.core);current.delete(s.from);}
        if(s.to===null){assert.equal(holding,null);holding=s.core;}
        else{assert.equal(current.has(s.to),false);current.set(s.to,s.core);}
      }
      assert.equal(holding,null);
      for(const w of rows)assert.equal(current.get(w.target),w.core);
      assert.equal(order.moved,rows.filter(w=>!w.locked).length);count++;
    }
    function go(used,order){
      if(order.length===size){verify(order);return;}
      for(let i=0;i<size;i++)if(!(used&(1<<i))){order.push(pins[i]);go(used|(1<<i),order);order.pop();}
    }
    go(0,[]);
  }
  assert.equal(count,46233);
});

test('W05 打印、CSV 编码与字母针号保持原值，不假设芯号等于孔位',async()=>{
  const s=pair('C04');s.title='<script>notMarkup</script>';
  for(const b of [s.left,s.right])b.pins.forEach((p,i)=>p.number='P0'+(i+1));
  s.baseline=undefined;s.left.pins[1].net='=1+1';
  s.wires.forEach((w,i)=>{w.id='线'+(i+1);w.a='P0'+w.a;w.b='P0'+w.b;});
  const r=await repair(s);
  assert.doesNotMatch(printOrder(r),/<script>/);assert.match(repinCSV(r),/"'=1\+1"/);
  assert.deepEqual(r.rows.map(x=>x.target),['P02','P01','P03','P04']);assert.equal(r.rows[0].core,'线1');
});
