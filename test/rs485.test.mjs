import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectBus} from '../src/rs485.mjs';
import {bindBus,busNetlist,ohms} from '../src/rs485-source.mjs';
import {powerReport} from '../src/power.mjs';
const get=k=>JSON.parse(readFileSync(new URL('../examples/stations/'+k+'.json',import.meta.url),'utf8'));
function sample(){
  const nets={CTRL:get('netlists/master'),LINE:get('netlists/relay'),END:get('netlists/end')};
  return [get('trunk'),nets];
}
const codes=r=>r.issues.map(i=>i.code);
const flip=h=>{[h.wires[2].b,h.wires[3].b]=[h.wires[3].b,h.wires[2].b];};
const part=(n,r)=>n.components.find(c=>c.designator===r);

test('two-end 50 m bus is derived from IC pads, population and cable pairs, with one load per remote station',()=>{
  const [c,n]=sample(),before=structuredClone([c,n]),r=inspectBus(c,n);
  assert.deepEqual([c,n],before);
  assert.equal(r.status,'pass');assert.equal(r.topology.lengthM,50);
  assert.deepEqual(r.topology.path,['CTRL','LINE','END']);assert.deepEqual(r.topology.links,['W1','W2']);
  assert.deepEqual(r.reach.map(p=>p.metres),[0,18,50]);
  assert.equal(r.reach[2].trace.filter(p=>p.via?.type==='wire').length,2);
  assert.deepEqual(r.stations[1].chip.terminal,{p:'6',n:'7',g:'5'});
  assert.deepEqual(r.stations[1].ports.map(p=>p.positive),['3','3']);
  assert.deepEqual(r.terms.rows.map(p=>p.known.length),[1,0,1]);assert.equal(r.terms.equivalentOhm,60);
  assert.deepEqual(r.electrical.budgets.map(p=>[p.drawMa,p.marginMa]),[[300,200]]);
  assert.deepEqual(busNetlist(busNetlist(n.CTRL)),busNetlist(n.CTRL));
  const p=powerReport(r.project,{schema:'boardlink-power/1',returns:{'CTRL/J2.1':'CTRL/J2.5',
    'LINE/J1.1':'LINE/J1.5','END/J1.1':'END/J1.5'},cables:Object.fromEntries(c.cables.map(h=>[h.id,
      {lengthMm:h.lengthM*1000,awg:22,temperatureC:50,endsMohm:[4,5],maxMa:400}]))},{scan:true});
  assert.equal(p.status,'pass');assert.equal(p.trials.length,8);
  assert.ok(p.nominal.loads.find(q=>q.id==='END/J1.1').minV>10.7);
});

test('two crossed segments cancel at the last receiver but not the interior transceiver',()=>{
  const [c,n]=sample();
  c.cables.forEach(flip);const x=inspectBus(c,n);
  assert.deepEqual(codes(x),['CROSSED','CROSSED']);assert.equal(x.status,'conflict');
  assert.deepEqual(x.reach.map(p=>p.polarity),['straight','reversed','straight']);
  assert.equal(x.reach[1].trace.at(-1).pin,'LINE/J1.4');
  assert.equal(x.reach[2].trace.at(-1).pin,'END/J1.3');
  c.cables.reverse();c.stations.reverse();const changed=inspectBus(c,n);
  assert.deepEqual(changed.reach,x.reach);
});

test('a misplaced termination still looks like 60 ohms if wire resistance is ignored',()=>{
  const [c,n]=sample();
  c.stations.at(-1).unfitted=['R3'];c.external=[{id:'PLUG',station:'LINE',ohm:120}];
  const r=inspectBus(c,n);
  assert.equal(r.terms.equivalentOhm,60);assert.equal(r.terms.known,2);
  assert.equal(r.electrical.status,'pass');assert.equal(r.status,'conflict');assert.equal(r.terms.positionOK,false);
  assert.deepEqual(codes(r),['TERM_INSIDE','TERM_MISSING']);
  c.external[0].station='END';assert.equal(inspectBus(c,n).status,'pass');
  c.external[0].ohm=126;assert.equal(inspectBus(c,n).status,'pass');
  c.external[0].ohm=126.1;assert.deepEqual(codes(inspectBus(c,n)),['TERM_VALUE']);
  c.stations.at(-1).unfitted=[];
  assert.ok(codes(inspectBus(c,n)).includes('TERM_MULTIPLE'));
});

test('split pairs, missing declarations, common loss and a feed crossing are independent findings',()=>{
  const [c,n]=sample(),a=c.cables[0].wires;
  [a[2].pair,a[5].pair]=[a[5].pair,a[2].pair];
  const x=inspectBus(c,n);assert.deepEqual(codes(x),['SPLIT_PAIR']);assert.equal(x.electrical.status,'pass');
  a[2].pair=null;assert.equal(inspectBus(c,n).status,'pending');
  a[2].pair='D';a[5].pair='Q';a[5].b=null;a[4].b=null;
  assert.ok(codes(inspectBus(c,n)).includes('NO_COMMON'));
  [a[2].b,a[0].b]=[a[0].b,a[2].b];
  const y=inspectBus(c,n);
  assert.ok(codes(y).includes('MISWIRE'));
  assert.ok(y.electrical.findings.some(t=>t.code==='PAIR_MIXED'));
});

test('generic silicon, alternate pin numbering and misleading A/B labels rely on explicit polarity',()=>{
  const [c,n]=sample();
  const u=part(n.LINE,'U2');
  u.name='Example RS485';u.designator='IC18';u.pins[5].number='K';u.pins[6].number='H';
  c.stations[1].transceiver={ref:'IC18',positive:'K',negative:'H',common:'5',model:u.name};
  for(const item of n.LINE.components)for(const p of item.pins){
    if(p.net==='D1_POS')p.net='B';else if(p.net==='D0_NEG')p.net='A';
  }
  assert.equal(inspectBus(c,n).status,'pass');
  c.stations[1].transceiver.model='Other';
  assert.throws(()=>inspectBus(c,n),/型号/);
  c.stations[1].transceiver.model=u.name;u.pins[6].net=u.pins[5].net;
  assert.throws(()=>inspectBus(c,n),/短接/);
});

test('an unknown direct bridge, a shorting link or a non-resistive component cannot certify termination',()=>{
  for(const [v,expected] of [['120R 0.5W',120],['120 Ω ±5%',120],['0R',0],['4K7',4700],['1.2kΩ',1200],['1M',1e6],
    ['120ohm',120],['R_0603',null],['120 mΩ',null],['120R DNP',null],['120.1R3',null],['5V TVS',null],['120 0805',null]])assert.equal(ohms(v),expected,v);
  const [c,n]=sample(),r=part(n.CTRL,'R3');r.name='0R';
  assert.ok(codes(inspectBus(c,n)).includes('TERM_SHORT'));
  r.name='unknown';const q=inspectBus(c,n);
  assert.equal(q.terms.equivalentOhm,null);assert.equal(q.status,'pending');
  r.designator='C19';r.name='120';
  assert.equal(inspectBus(c,n).status,'pending');
});

test('topology comes from individual cable endpoints, not the order, lengths or station names',()=>{
  const [c,n]=sample();
  const add=(id,key)=>{
    const node=c.stations.find(t=>t.id===id);node.ports.push(key);
    n[id].components.push({...structuredClone(part(n.LINE,'J1')),designator:key});
  };
  const cable=(id,from,to)=>({...structuredClone(c.cables[0]),id,from,to});
  add('CTRL','J8');add('END','J9');
  c.cables.push(cable('W3','END/J9','CTRL/J8'));
  assert.ok(codes(inspectBus(c,n)).includes('LOOP'));
  c.cables.pop();c.cables.pop();assert.ok(codes(inspectBus(c,n)).includes('DISCONNECTED'));
  const [a,b]=sample();a.stations.push({...structuredClone(a.stations[2]),id:'SPARE'});b.SPARE=structuredClone(b.END);
  a.stations[1].ports.push('J7');b.LINE.components.push({...structuredClone(part(b.LINE,'J1')),designator:'J7'});
  a.cables.push(cable('W4','LINE/J7','SPARE/J1'));
  const branch=inspectBus(a,b);assert.ok(codes(branch).includes('BRANCH'));assert.equal(branch.topology.linear,false);
  assert.equal(branch.terms.positionOK,false);assert.deepEqual(branch.reach,[]);
});
test('rejects phantom population, unknown fields, invalid cables and duplicate contacts before tracing',()=>{
  for(const edit of [c=>c.stations[2].unfitted=['R99'],c=>c.cables[0].wires[0].pairId='B',
    c=>c.cables[0].from='X/N',c=>c.cables[0].lengthM=0,c=>c.stations[1].transceiver.positive='bad',
    c=>c.cables[0].wires[0].a='2',c=>c.cables[0].wires[0].lockB=1,c=>c.tolerancePct=-1]){
    const [c,n]=sample();edit(c);assert.throws(()=>bindBus(c,n));
  }
});
