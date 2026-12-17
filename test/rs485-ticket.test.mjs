import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadBus,readBusJSON} from '../src/rs485-load.mjs';
import {readFile} from 'node:fs/promises';
import {busFiles} from '../src/rs485-export.mjs';
import {assessBus} from '../src/rs485-review.mjs';
import {meterTicket,meterTemplate,readTicket} from '../src/rs485-ticket.mjs';

const board=async scenario=>(await loadBus('field',{scenario})).kit;
const readings=key=>readBusJSON(new URL('../examples/stations/readings/'+key+'.json',import.meta.url));
const make=async k=>meterTicket(assessBus(k).current);

test('a meter sheet covers exactly the current assembly and model, not a particular JSON spelling or previous reading',async()=>{
  const k=await board('normal'),a=await make(k),obs=await readings('normal');
  const b=await meterTicket(assessBus(k,{observations:obs}).current);
  assert.deepEqual(a,b);assert.match(a.id,/^BLR-[a-f0-9]{64}$/);
  const sheet=meterTemplate(a,obs);
  assert.deepEqual(readTicket(a,sheet),obs);
  assert.deepEqual(readTicket(a,sheet.replaceAll('\r','').replace(/^\uFEFF/,'')),obs);
  const fresh=JSON.parse(JSON.stringify(k));
  fresh.config=Object.fromEntries(Object.entries(fresh.config).reverse());
  assert.deepEqual(await make(fresh),a);
  for(const edit of [x=>x.config.cables[0].wires[2].lockB=true,x=>x.config.cables[0].loopOhm=3.19,
    x=>x.meter.resistorPct=2,x=>x.meter.access=['CTRL','END'],x=>x.config.stations[2].unfitted=['R3'],
    x=>x.config.stations[0].feed.maxMa=510,x=>x.power.cables.W2.awg=20]){
    const modified=structuredClone(k);edit(modified);
    const ticket=await make(modified);assert.notEqual(ticket.id,a.id);
    assert.throws(()=>readTicket(ticket,sheet),/测阻表/);
  }
  const misplaced=await board('misplaced');
  const fixed=await meterTicket(assessBus(misplaced,{fix:true}).current);
  assert.equal(fixed.id,a.id);
  const before=await make(misplaced);assert.notEqual(before.id,a.id);
  const old=meterTemplate(before,await readings('misplaced'));
  assert.throws(()=>readTicket(fixed,old),/装配/);
});

test('reject blank, mixed, edited, non-numeric, out-of-range or reordered records, without converting blanks to zero',async()=>{
  const k=await board('normal'),ticket=await make(k),blank=meterTemplate(ticket);
  const obs=await readings('normal'),sheet=meterTemplate(ticket,obs);
  assert.throws(()=>readTicket(ticket,blank),/没有/);
  const rows=sheet.trimEnd().split('\r\n');
  for(const changed of [rows.slice(0,3).join('\n'),[rows[0],rows[2],rows[1],rows[3]].join('\n'),
    sheet.replace('CTRL/J2.3','CTRL/J2.4'),sheet.replace('BLR-','BAD-'),sheet.replace('表单摘要','说明'),
    sheet.replace('simulation','bench'),sheet.replace('simulation',''),sheet.replace('62.15','+62.15'),
    sheet.replace('62.15','NaN'),sheet.replace('62.15','1e9'),sheet.replace('62.15','-1'),
    sheet.replace('62.15','6"2".15'),sheet.replace('62.15','=30+30'),sheet.replace('62.15',''),sheet.replace('"61.21823459"','"61.2182"'),
    sheet.replace('CTRL/J2.3','CTRL/J2.3","')]){
    assert.notEqual(changed,sheet);assert.throws(()=>readTicket(ticket,changed));
  }
  const obs2={...obs,source:'bench',readings:{LINE:'open'}};
  assert.deepEqual(readTicket(ticket,meterTemplate(ticket,obs2)),obs2);
  const obs3={...obs,readings:{CTRL:0}};
  assert.deepEqual(readTicket(ticket,meterTemplate(ticket,obs3)),obs3);
});

test('retest keeps the baseline and withholds an earlier work order on conflict or inconclusive readings',async()=>{
  const k=await board('misplaced'),initialReadings=await readings('misplaced'),good=await readings('normal');
  const options={fix:true,initialReadings};
  const before=assessBus(k,{observations:initialReadings}),copy=assessBus(k,options);
  assert.deepEqual(copy.before,before.current);assert.equal(copy.observations,null);
  assert.deepEqual(copy.originalObservations,initialReadings);
  assert.equal(copy.current.survey.state,'unmeasured');
  for(const [name,status] of [['normal','pass'],['inconsistent','conflict'],['ambiguous','pending'],['misplaced','conflict']]){
    const retest=await readings(name),r=assessBus(k,{...options,retest});
    assert.ok(r.applied);assert.equal(r.status,status);
    assert.deepEqual(r.before,before.current);assert.deepEqual(r.originalObservations,initialReadings);
    assert.deepEqual(r.observations,retest);
    const f=await busFiles(k,r);
    assert.equal(!!f['work-order.csv'],status==='pass');
    assert.match(f['index.html'],/原装读数/);
    if(status!=='pass'){
      assert.match(f['index.html'],/暂停签发工单/);
      assert.doesNotMatch(f['index.html'],/复核通过/);
    }
    const old=await meterTicket(r.before),fresh=await meterTicket(r.current);
    assert.deepEqual(readTicket(old,f['original-meter-return.csv']),initialReadings);
    assert.deepEqual(readTicket(fresh,f['meter-return.csv']),retest);
    assert.throws(()=>readTicket(fresh,f['original-meter-return.csv']),/装配/);
    assert.throws(()=>readTicket(old,f['meter-return.csv']),/装配/);
    assert.deepEqual(assessBus(JSON.parse(f['kit.json']),{observations:retest}).current,r.current);
  }
  const saved=await readFile(new URL('../examples/stations/readings/returned-normal.csv',import.meta.url),'utf8');
  assert.deepEqual(readTicket(await meterTicket(copy.current),saved),good);
  assert.throws(()=>assessBus(k,{retest:good}),/副本/);
  assert.throws(()=>assessBus(k,{fix:true,initialReadings:good,retest:good}),/有效返工/);
  assert.throws(()=>assessBus(k,{...options,retest:{...good,readings:{XX:2}}}),/测点/);
});
