import assert from 'node:assert/strict';
import test from 'node:test';
import {generateStation} from '../src/station-native.mjs';
import {stationBoard} from '../src/station-board.mjs';
import {auditStation} from '../src/station-audit.mjs';
import {verifyPads,verifyStationModel} from '../src/station-proof.mjs';

function terminals(b,ref){
  return b.parts.find(p=>p.ref===ref)?.pads.map(p=>p.net);
}
test('three distinct through-hole stations share a powered, terminated two-wire trunk',()=>{
  for(const [kind,count,n] of [['master',30,113],['relay',29,115],['end',29,111]]){
    const b=stationBoard(kind);
    assert.equal(b.parts.length,count);
    assert.equal(b.parts.flatMap(t=>t.pads).length,n);
    assert.deepEqual(terminals(b,'U2'),['RXD','DIR','DIR','TXD','GND','D1_POS','D0_NEG','V5']);
    assert.deepEqual(terminals(b,'U3'),['VIN','GND','V5']);
    assert.deepEqual(terminals(b,'U4'),['V5','TEMP','GND']);
    const mcu=terminals(b,'U1');
    assert.equal(mcu.length,28);
    assert.deepEqual([2,3,4,7,8,9,10,20,21,22,23].map(k=>mcu[k-1]),
      ['RXD','TXD','DIR','V5','GND','XTAL1','XTAL2','AVCC','AREF','GND','TEMP']);
    assert.deepEqual(terminals(b,'R3'),kind==='relay'?undefined:['D1_POS','D0_NEG']);
    assert.deepEqual(terminals(b,'R2'),['DIR','GND']);
    assert.deepEqual(terminals(b,'F1'),['BUS12','FUSED']);
    assert.deepEqual(terminals(b,'D1'),['VIN','FUSED']);
    assert.deepEqual(terminals(b,'J0'),kind==='master'?['BUS12','GND']:undefined);
    const trunk=['BUS12','BUS12','D1_POS','D0_NEG','GND','GND'];
    assert.deepEqual(terminals(b,'J1'),kind==='master'?undefined:trunk);
    assert.deepEqual(terminals(b,'J2'),kind==='end'?undefined:trunk);
    assert.equal(b.mounting.length,4);
    for(const q of b.parts.filter(p=>['J1','J2'].includes(p.ref))){
      assert.equal(q.family,q.ref==='J1'?'bni-a':'bni-b');assert.equal(q.mechanical.length,1);
    }
  }
  assert.throws(()=>stationBoard('hmi'),/请选择/);
});
test('serialized schematic, board, plated contacts, silkscreen and linkage are mandatory',()=>{
  const v=generateStation('relay'),b=v.layout;
  assert.equal(v.written.pins,115);assert.equal(v.written.wires,113);
  assert.deepEqual(v.written.audit,b.audit);
  assert.equal(b.comparison.trials.length,4);
  assert.equal(b.comparison.trials[b.comparison.selected].penalty,Math.min(...b.comparison.trials.map(t=>t.penalty)));
  assert.ok(b.audit.clearanceMil>=12&&b.audit.holeToCopperMil>=12&&b.audit.nets===33);
  assert.ok(b.vias.length<11&&b.vias.every(q=>!q.net.startsWith('XTAL')));
  const testChange=(name,before,after)=>{
    const files={...v.files};files[name]=files[name].replace(before,after);
    assert.notEqual(files[name],v.files[name]);
    assert.throws(()=>auditStation({...v,files},b),/复核/);
  };
  const pcb='pcb/PCB1.epcb2',sch='sch/Interface/P1.esch2';
  testChange(sch,/"value":"D1_POS",(?="keyVisible")/,'"value":"D0_NEG",');
  testChange(pcb,'"padNet":"BUS12"','"padNet":"GND"');
  testChange(pcb,'"centerX":160,"centerY":160','"centerX":175,"centerY":160');
  testChange(pcb,'"viaDiameter":34','"viaDiameter":33');
  testChange(pcb,'"startX":400,','"startX":401,');
  testChange(pcb,'"plated":false','"plated":true');
  testChange(pcb,'"value":"J1","keyVisible":false,"valueVisible":true','"value":"J1","keyVisible":false,"valueVisible":false');
});
test('a matching net name alone cannot hide a change of component model, geometry or plating',()=>{
  const b=stationBoard('master');
  const netlist={components:b.parts.map(p=>({designator:p.ref,name:p.name,footprint:p.foot,
    pins:p.pads.map(a=>({number:String(a.number),net:a.net}))}))};
  verifyStationModel(b,netlist);
  netlist.components.find(p=>p.designator==='R3').name='1k';
  assert.throws(()=>verifyStationModel(b,netlist),/型号/);
  const mock=h=>({number:String(h.number??''),net:h.net??'',x:h.x,y:h.y,layer:12,plated:h.plated??true,
    shape:['ELLIPSE',h.diameter??h.drill,h.diameter??h.drill],hole:['ROUND',h.drill]});
  const pads=b.parts.flatMap(p=>[...p.pads,...p.mechanical].map(h=>({...mock(h),ref:p.ref})));
  const holes=b.mounting.map(mock);
  for(const all of [holes,[...pads,...holes]])assert.deepEqual(verifyPads(b,pads,all),{electrical:113,locating:1,mounting:4});
  assert.throws(()=>verifyPads(b,pads,holes.slice(1)),/缺失/);
  assert.throws(()=>verifyPads(b,pads,[...holes,holes[0]]),/重复/);
  const m=structuredClone(pads);
  m[0].x+=1;
  assert.throws(()=>verifyPads(b,m,holes),/设计/);
  pads.find(p=>!p.plated).plated=true;
  assert.throws(()=>verifyPads(b,pads,holes),/设计/);
});
