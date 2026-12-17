import {test} from 'node:test';
import assert from 'node:assert/strict';
import {solveDC} from '../src/dc.mjs';

const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,`${x} differs from ${y}`);
const edge=(id,from,to,mohm)=>({id,from,to,mohm});
const tap=(id,source,positive,negative,ref,ma)=>({id,source,positive,negative,ref,ma});
const solo=tap('L','S','P','N','R',300);
const direct=[edge('feed','S','P',30),edge('ground','N','R',15)];

test('DC units, direction, added losses and ground reference',()=>{
  const x=solveDC(direct,[solo],[{id:'dc',from:'N',to:'R'},{id:'float',from:'P',to:'R'}]);
  assert.equal(x.state,'solved');const [v]=x.loads;
  close(v.positiveMv,9);close(v.returnMv,4.5);close(v.dropMv,13.5);
  close(x.lossMw,4.05);close(x.branches[0].lossMw,2.7);close(x.branches[1].ma,300);
  close(x.probes[0].mv,4.5);close(x.probes[0].offset.min,0);
  assert.deepEqual(x.probes[1],{id:'float',connected:false});
  assert.ok(x.audit.maxResidualMa<1e-9&&x.audit.maxImbalanceMw<1e-9);
});

test('parallel cores split by conductance and reflow into the surviving core',()=>{
  const wires=[...direct,edge('spare','R','N',30),edge('bypass','N','N',20)];
  const x=solveDC(wires,[solo]);
  close(x.branches[1].ma,200);close(x.branches[2].ma,-100);close(x.branches[3].ma,0);
  close(x.loads[0].returnMv,3);close(x.lossMw,3.6);
  const y=solveDC(wires.filter(w=>w.id!=='ground'),[solo]);
  close(y.branches[1].ma,-300);close(y.loads[0].dropMv,18);
  const z=solveDC([direct[0]],[solo]);
  assert.deepEqual(z,{state:'open',open:[{id:'L',positive:false,negative:true}]});
  assert.deepEqual(solveDC([],[solo]).open,[{id:'L',positive:true,negative:true}]);
});

test('shared ground sees simultaneous current on two independent voltage rails',()=>{
  const wires=[...direct,edge('aux','U','V',80)];
  const y=solveDC(wires,[solo,tap('io','U','V','N','R',40)]);
  close(y.branches[1].ma,340);close(y.loads[0].returnMv,5.1);
  close(y.loads[1].dropMv,8.3);close(y.loads[0].contributions[1].mv,.6);
});

test('opposing ground currents can cancel at full load yet violate either voltage limit at other corners',()=>{
  const wires=[...direct,edge('aux','U','V',80)];
  const y=solveDC(wires,[solo,tap('io','U','V','R','N',300)],[{id:'shift',from:'N',to:'R'}]);
  close(y.branches[1].ma,0);close(y.branches[1].peakMa,300);
  close(y.branches[1].current.min,-300);close(y.branches[1].current.max,300);
  close(y.loads[0].dropMv,9);close(y.loads[0].drop.max,13.5);close(y.loads[0].drop.min,-4.5);
  close(y.probes[0].offset.min,-4.5);close(y.probes[0].offset.max,4.5);
});

test('node numbering, branch orientation and unused islands do not change physical results',()=>{
  const wires=[edge('mesh1','S','T',15),edge('mesh2','T','P',15),...direct,
    edge('unused','A','B',1),edge('unused2','C','B',2)];
  const y=solveDC(wires,[solo]);
  const z=solveDC(wires.toReversed().map(w=>({...w,from:w.to,to:w.from})),[solo]);
  close(y.loads[0].dropMv,9);close(z.loads[0].dropMv,9);
  close(y.lossMw,z.lossMw);close(y.branches[1].ma,150);close(z.branches[4].ma,-150);
  close(y.branches[4].ma,0);close(z.branches[0].ma,0);
  const local=solveDC([],[tap('local','P','P','N','N',250)]);
  close(local.loads[0].dropMv,0);close(local.lossMw,0);
});

test('bad components and unsupported singular or oversized networks fail closed',()=>{
  for(const r of [0,-1,NaN,Infinity,undefined,'15'])assert.throws(()=>solveDC([edge('e','S','P',r)],[solo]),/电阻/);
  assert.throws(()=>solveDC([...direct,direct[0]],[solo]),/重复/);
  assert.throws(()=>solveDC(direct,[solo,solo]),/重复/);
  assert.throws(()=>solveDC(direct,[{...solo,ma:-1}]),/电流/);
  assert.throws(()=>solveDC([...direct,edge('short','S','N',1)],[solo]),/短接/);
  assert.throws(()=>solveDC([...direct,...Array.from({length:256},(_,i)=>edge('e'+i,'R','A'+i,1))],[solo]),/256/);
  assert.throws(()=>solveDC([edge('feed','S','P',Number.MIN_VALUE),direct[1]],[solo]),/电导矩阵/);
});
