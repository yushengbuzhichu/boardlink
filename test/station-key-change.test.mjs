import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stationBoard} from '../src/station-board.mjs';
import {stationLegend} from '../src/station-legend.mjs';
import {designStationChange,unchangedCopper} from '../src/station-key-change.mjs';
import {auditStation} from '../src/station-audit.mjs';
import {loadBus} from '../src/rs485-load.mjs';
import {assessBus} from '../src/rs485-review.mjs';
import {assessKeying} from '../src/keying.mjs';
import {fieldSeats,fieldModels} from '../src/keying-field.mjs';

test('service proposal becomes a separate A/C project, with tracks, vias, contact numbers and mounting checks unchanged',async()=>{
  const b=assessBus((await loadBus('field')).kit).current.bus;
  const r=assessKeying(b.project,fieldSeats(b,'service'),{models:fieldModels(b)}),t=r.search.choices[0];
  const changes=t.changes.map(row=>({...row,family:t.profile.seats.find(x=>x.port===row.port).family}));
  const {bundle:v,proof}=await designStationChange('LINE',changes);
  assert.deepEqual([proof.components,proof.pads,proof.segments,proof.vias,proof.networks],[29,115,213,6,33]);
  assert.equal(proof.geometryUnchanged,true);
  assert.deepEqual(proof.changed,[{ref:'J2',from:'B06B-BNIMK-B-1',to:'B06B-BNIEK-C-1',
    fromHousing:'BNIRP-06V-B-M',toHousing:'BNIRP-06V-C-E'}]);
  assert.equal(v.entry,'BL-field-relay-keys-AC.eprj3');
  const pcb='pcb/PCB1.epcb2',sch='sch/Interface/P1.esch2';
  for(const name of [pcb,sch]){
    assert.match(v.files[name],/B06B-BNIEK-C-1/);assert.doesNotMatch(v.files[name],/B06B-BNIMK-B-1/);
  }
  assert.match(v.files[sch],/KEY CHANGE/);
  for(const bad of [v.files[pcb].replace('"text":"KEY C"','"text":"KEY B"'),v.files[pcb].replace('"text":"KEY A"','"text":""')]){
    assert.notEqual(bad,v.files[pcb]);
    assert.throws(()=>auditStation({...v,files:{...v.files,[pcb]:bad}},v.layout),/丝印/);
  }
  const original=JSON.parse(await readFile(new URL('../examples/stations/design/relay.json',import.meta.url),'utf8'));
  for(const edit of [x=>x.tracks[0].x1++,x=>x.vias.pop(),x=>x.mounting[0].drill++,x=>x.parts[1].pads[4].net='FAULT',
    x=>x.parts[0].mechanical[0].x++,x=>x.parts.at(-1).name='bypass']){
    const copy=structuredClone(v.layout);edit(copy);assert.throws(()=>unchangedCopper(original,copy));
  }
  await assert.rejects(()=>designStationChange('LINE',[{...changes[0],oldModel:'unverified'}]),/基准/);
  await assert.rejects(()=>designStationChange('UNRELATED',changes),/采集站/);
});

test('all 15 valid station key layouts have room for correct silk, never silently accept a new pitch or port',async()=>{
  const pick=['bni-a','bni-b','bni-c'],vias={};
  for(const kind of ['master','relay','end']){
    const data=await readFile(new URL('../examples/stations/design/'+kind+'.json',import.meta.url),'utf8');
    vias[kind]=JSON.parse(data).vias;
  }
  for(const family of pick)for(const [kind,choices] of [['master',{J2:family}],['end',{J1:family}],
    ...pick.map(other=>['relay',{J1:family,J2:other}])]){
    const b=stationBoard(kind,choices);
    // Footprint and via geometry are shared by variants of the same kind.
    const marks=stationLegend({...b,vias:vias[kind]}).marks.map(t=>t.text);
    if(b.keyCode){
      for(const key of b.keyCode)assert.ok(marks.includes('KEY '+key));
      assert.ok(marks.includes('KEY '+b.keyCode));
    }else assert.ok(marks.includes('REV A'));
  }
  for(const [kind,value] of [['end',{J2:'bni-a'}],['master',{J1:'bni-b'}],['relay',{J0:'bni-c'}],['relay',{J1:'ph'}],['relay',{J1:'psi-a'}]])
    assert.throws(()=>stationBoard(kind,value),/已有六针/);
});
