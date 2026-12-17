import {test} from 'node:test';
import assert from 'node:assert/strict';
import {routeThroughBoard} from '../src/through-route.mjs';
import {auditThroughBoard} from '../src/through-audit.mjs';

const p=(ref,x,y,net)=>({ref,x,y,box:[-40,-40,40,40],pads:[{x,y,number:1,diameter:60,drill:36,net}]});
const board=(parts,options={})=>({width:1000,height:1000,parts,clearance:12,...options});
const tr=(net,x1,y1,x2,y2,layer=1)=>({net,x1,y1,x2,y2,layer,width:12});
const audit=(b,tracks,vias=[])=>auditThroughBoard(b,{tracks,vias});

test('the through-hole router connects a tree around a mounting hole, preserving a reserved differential trunk',()=>{
  const rails=[tr('A',100,400,900,400),tr('B',100,500,900,500)];
  const b=board([p('J1',100,400,'A'),p('J2',900,400,'A'),p('J3',100,500,'B'),p('J4',900,500,'B'),
    p('U1',500,100,'V'),p('C1',500,900,'V'),p('C2',800,800,'V'),p('C3',150,720,'V')],{
    lockedTracks:rails,widths:{V:22},mounting:[{x:500,y:675,drill:120,plated:false}]});
  const original=structuredClone(b),r=routeThroughBoard(b);
  assert.deepEqual(b,original);
  assert.deepEqual(r.tracks.slice(0,2),rails);
  assert.deepEqual(r,routeThroughBoard(b));
  assert.equal(r.audit.nets,3);assert.equal(r.audit.pads,8);
  assert.equal(r.audit.mechanical,1);assert.ok(r.audit.holeToCopperMil>=12);
  assert.ok(r.tracks.some(t=>t.net==='V'&&t.layer===2));
  assert.ok(r.tracks.filter(t=>t.net==='V').every(t=>t.width===22));
  assert.deepEqual(r.audit,auditThroughBoard(b,r));
});

test('true T junction, orphan island, missing via, foreign-net short, rogue hole and floating end are distinguished',()=>{
  const b=board([p('J1',100,300,'A'),p('J2',900,300,'A'),p('J3',500,900,'A')]);
  const main=tr('A',100,300,900,300),tap=tr('A',500,900,500,300);
  assert.equal(audit(b,[main,tap]).nets,1);
  const lower={...tap,layer:2},v={net:'A',x:500,y:300,diameter:34,drill:16};
  assert.throws(()=>audit(b,[main,lower]),/悬空|断路/);
  assert.equal(audit(b,[main,lower],[v]).vias,1);
  assert.throws(()=>audit(b,[main,tap,tr('A',550,300,550,170)]),/悬空/);
  assert.throws(()=>audit(b,[main,tap],[{...v,x:700,y:800}]),/孤立/);
  const bad=structuredClone(b);bad.parts.push(p('R8',700,300,'B'));
  assert.throws(()=>audit(bad,[main,tap]),/短接/);
  assert.throws(()=>audit({...b,mounting:[{x:250,y:320,drill:60,plated:false}]},[main,tap]),/定位孔/);
  assert.throws(()=>audit({...b,mounting:[{x:680,y:420,drill:50,keepout:145,plated:false}]},[main,tap]),/安装孔预留/);
  assert.throws(()=>audit({...b,mounting:[{x:200,y:425,drill:50,keepout:145,plated:false}]},[main,tap]),/安装孔与器件/);
  assert.throws(()=>audit(b,[main,{...tap,x2:499}]),/45/);
  assert.throws(()=>audit(b,[main,{...tap,width:10}]),/线宽/);
  assert.throws(()=>audit(b,[main,tap],[{...v,x:100}]),/钻孔/);
});

test('unroutable barriers, overlapping body reservations and malformed data cannot pass',()=>{
  const b=board([p('P',100,200,'X'),p('Q',900,200,'X')]);
  const wall=Array.from({length:10},(_,i)=>({x:500,y:50+i*100,drill:88,plated:false}));
  assert.throws(()=>routeThroughBoard({...b,mounting:wall}),/路径/);
  assert.throws(()=>routeThroughBoard({...b,sequence:['X','X']}),/优先级/);
  assert.throws(()=>routeThroughBoard({...b,clearance:0}),/间距/);
  assert.throws(()=>routeThroughBoard({...b,step:200}),/网格/);
  assert.throws(()=>routeThroughBoard({...b,parts:[p('Y',110,100,'Z'),p('F',190,100,'Z')]}),/预留空间/);
  assert.throws(()=>routeThroughBoard({...b,parts:[p('Y',-10,100,'Z')]}),/布线范围/);
});

test('arbitrary designators and crossing nets work on a non-square board with off-grid plated contacts',()=>{
  const b=board([p('P7',100.2,120.13,'温度'),p('U11',1150.3,320.16,'温度'),
    p('TP1',120.7,300,'G'),p('TP2',1150.1,110,'G')],{height:500,width:1300});
  const r=routeThroughBoard(b);
  assert.equal(r.audit.passed,true);assert.ok(r.audit.clearanceMil>=12);
  for(const n of ['温度','G'])assert.equal(r.stats.find(x=>x.net===n).paths.length,1);
});
