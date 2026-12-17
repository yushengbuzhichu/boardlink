import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {root} from '../src/library.mjs';
import {snapshot,digest} from '../src/eda.mjs';
import {auditStation} from '../src/station-audit.mjs';
import {verifyPads,verifyStationModel} from '../src/station-proof.mjs';
import {stationKinds} from '../src/station-board.mjs';
import {stationLegend} from '../src/station-legend.mjs';

const dir=join(root,'examples/stations');
const read=async path=>JSON.parse(await readFile(join(dir,path),'utf8'));
test('station sources, original EDA receipts, schematic and board pins, physical records and BOM agree',async()=>{
  const total={parts:0,pads:0,locating:0,mounting:0,vias:0,before:0};
  const summary=await read('summary.json');
  assert.equal(summary.mode,'generated-and-read');
  assert.deepEqual(summary.rows.map(row=>row.kind),stationKinds);
  for(const kind of stationKinds){
    const rs=summary.rows.find(x=>x.kind===kind),base=join(dir,'eda',kind);
    const entry='BL-field-'+kind+'.eprj3',snap=await snapshot(join(base,entry));
    const files=Object.fromEntries(await Promise.all(Object.keys(snap.files).map(async n=>[n,await readFile(join(base,n),'utf8')])));
    const netlist=await read('netlists/'+kind+'.json'),pcb=await read('evidence/'+kind+'-pcb.json');
    const b=await read('design/'+kind+'.json'),actual=await read('evidence/'+kind+'-pads.json');
    const result=await read('evidence/'+kind+'-checks.json'),{proof}=result;
    assert.deepEqual(snap,proof.before);assert.deepEqual(proof.before,proof.after);
    assert.ok(proof.consistent&&proof.sessionClosed&&proof.sourceUnchanged&&result.matching&&rs.matching);
    assert.equal(snap.sha256,rs.sha256);
    assert.deepEqual(netlist,pcb);
    assert.equal(result.netlistSha256,digest(JSON.stringify(netlist)));
    assert.equal(result.geometrySha256,digest(JSON.stringify(actual)));
    assert.deepEqual(result.drc,rs.drc);
    assert.ok([rs.drc.schematic,rs.drc.pcb].every(v=>v.passed&&v.count===0));
    assert.equal(Object.keys(result.format).length,3);
    assert.ok(Object.values(result.format).every(v=>v.warning===0&&v.error===0));
    assert.equal(b.kind,kind);assert.deepEqual(result.comparison,b.comparison);
    const checked=auditStation({entry,files},b);
    assert.deepEqual(checked.audit,result.audit);
    assert.equal(checked.pins,rs.pads);assert.equal(rs.components,b.parts.length);
    assert.equal(rs.vias,b.vias.length);assert.equal(rs.segments,b.tracks.length);
    verifyStationModel(b,netlist);
    const counts=verifyPads(b,actual.components,actual.mounting);
    assert.deepEqual(counts,result.pads);
    const marks=stationLegend(b);
    assert.equal(Object.keys(marks.placement).length,rs.components);
    if(kind==='master')assert.ok(marks.marks.some(p=>p.text==='12V'));
    const bom=await readFile(join(dir,'design',kind+'-bom.csv'),'utf8');
    assert.equal(bom.trimEnd().split(/\r?\n/).length,rs.components+1);
    for(const p of b.parts)assert.ok(bom.includes('"'+p.ref+'","'+p.name+'","'+p.foot+'"'));
    total.parts+=rs.components;total.pads+=rs.pads;total.locating+=counts.locating;total.mounting+=counts.mounting;
    total.vias+=rs.vias;total.before+=b.comparison.trials[0].vias;
    for(const type of ['schematic','pcb']){
      const png=await readFile(join(dir,'evidence',kind+'-'+type+'.png'));
      assert.equal(png.readUInt32BE(0),0x89504e47);
      assert.ok(png.readUInt32BE(16)>=700&&png.readUInt32BE(20)>=500);
    }
  }
  assert.deepEqual(total,{parts:88,pads:339,locating:4,mounting:12,vias:19,before:30});
});
