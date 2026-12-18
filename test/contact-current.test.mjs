import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {root} from '../src/library.mjs';
import {ratedContactMa,currentContact} from '../src/contact-current.mjs';
import {assessPower,casePassed,powerCases,contactCSV,powerSummary} from '../src/power-review.mjs';
import {powerHTML} from '../src/power-html.mjs';
import {loadBus} from '../src/rs485-load.mjs';
import {assessBus} from '../src/rs485-review.mjs';
import {assessKeying,adoptKeying} from '../src/keying.mjs';
import {fieldSeats,fieldModels,powerForSeats,verifySeatModels} from '../src/keying-field.mjs';

const path=k=>join(root,'examples/field/pump-'+k+'.json');
const read=async name=>JSON.parse(await readFile(name,'utf8'));
const data=()=>Promise.all(['system','power','stock'].map(k=>read(path(k))));
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b);
const projection=t=>t.contactReview.contacts.map(x=>[x.pin,x.model,x.awg,x.limitMa,Math.round(x.peakMa)]);

test('JST single-row all-circuit values are discrete in gauge and full housing size, never inferred from used pins',()=>{
  // Fixed cross-check in amperes, transposed from the two vendor tables.
  const rows=[
    ['BNI',[2,3,6],{20:[4,4,4],22:[3,3,3],24:[3,2,2]}],
    ['PSI',[2,3,4],{16:[12,11,10],18:[10,9,8],20:[8,7,6],22:[5,5,5],24:[4,4,4],26:[3,3,3]}]
  ];
  for(const [group,counts,table] of rows)for(const [g,val] of Object.entries(table))
    for(const [i,n] of counts.entries())assert.equal(ratedContactMa(group,n,Number(g)),val[i]*1000);
  for(const args of [['PSI',6,20],['BNI',4,20],['BNI',6,23],['PSI',2,19],['XH',2,22],['constructor',2,22]])
    assert.equal(ratedContactMa(...args),null);
  const v={family:'psi-c',contact:'SPSI-41T-M1.1',usePct:80};
  const c=currentContact('P/J',4,v,{awg:20,odMm:1.9});
  assert.equal(c.limitMa,4800);assert.equal(c.model,'B04B-PSIR-C1');
  assert.throws(()=>currentContact('P/J',4,v,{awg:19,odMm:1.9}),/表值/);
});

test('the bus voltage remains adequate during all four faults but a real pair of connector pins exceeds the design limit',async()=>{
  const [sys,p]=await data(),r=assessPower(sys,p);
  assert.equal(r.nominal.status,'pass');assert.equal(r.nominal.contactReview.contacts.length,8);
  assert.ok(r.nominal.contactReview.contacts.every(t=>t.count===6&&t.limitMa===1400&&t.ratedMa===2000));
  near(r.nominal.contactReview.weakest.marginMa,500);
  assert.equal(r.trials.length,4);assert.ok(r.trials.every(t=>t.marginMv>1200&&t.issues.length===2&&
    t.issues.every(x=>x.code==='CONTACT_OVERLOAD')&&t.branches.every(x=>x.status==='pass')));
  assert.deepEqual(r.trials[0].issues.map(x=>x.id),['CTRL/J1.2','PUMP/J2.2']);
  for(const t of r.trials){
    near(t.contactReview.weakest.marginMa,-400);
    assert.equal(t.contactReview.contacts.length,6);
    assert.ok(!t.contactReview.contacts.some(row=>row.core===t.id));
  }
  const turned=structuredClone(p);turned.terminals['CTRL/J1'].usePct=100;
  const one=assessPower(sys,turned);assert.deepEqual(one.trials[0].issues.map(x=>x.id),['PUMP/J2.2']);
  turned.terminals['PUMP/J2'].usePct=90;
  const equal=assessPower(sys,turned);
  assert.equal(equal.status,'pass');near(equal.trials[0].contactReview.weakest.marginMa,0);
  const plain=structuredClone(p);delete plain.terminals;
  assert.equal(assessPower(sys,plain).status,'pass');
  assert.match(powerSummary(r),/触点最小裕量 -400.00 mA/);
});

test('enumeration re-rates both ends on every candidate and independent re-import retains the chosen insulation diameter',async()=>{
  const [sys,p,stock]=await data(),r=assessPower(sys,p,{stock,fix:true});
  assert.ok(r.applied&&r.plan.exact&&r.status==='pass');assert.equal(r.plan.checked,81);
  assert.deepEqual(r.plan.layers.map(t=>t.feasible),[0,0,0,0,16]);
  assert.deepEqual(r.plan.changes.map(t=>t.awg),[22,22,22,22]);
  for(const t of powerCases(r)){
    assert.ok(casePassed(t)&&t.contactReview.contacts.every(c=>c.odMm===1.6&&c.awg===22&&c.limitMa===2100));
    near(t.contactReview.weakest.marginMa,t.open.length?300:1200);
  }
  assert.deepEqual(assessPower(sys,r.profile).trials.map(projection),r.trials.map(projection));
  const limited=assessPower(sys,p,{stock,fix:true,budget:80});assert.ok(!limited.applied&&!limited.plan.exact);
  sys.harnesses[0].wires[0].locked=true;
  assert.equal(assessPower(sys,p,{stock,fix:true}).plan.state,'infeasible');
  const csv=contactCSV(r).trim().split('\r\n');assert.equal(csv.length,65);
  assert.ok(csv.every(x=>x.split('","').length===22));
  assert.match(powerHTML(r),/各工况裕量最小的触点/);assert.match(powerHTML(r),/改前 mA/);
});

test('unequal sharing and common-node total are both reviewed. A large combined load cannot borrow a summed nameplate',async()=>{
  const [sys,p]=await data();
  for(const t of Object.values(p.terminals))t.usePct=100;
  sys.boards[1].ports[0].pins[0].drawMa=2100;
  p.cores={'W:2':{endsMohm:[15,18]}};
  const c=assessPower(sys,p).nominal;
  assert.ok(c.contactReview.contacts.every(x=>x.status==='pass'));
  assert.ok(c.contactReview.contacts[0].peakMa>1050);
  assert.deepEqual(c.issues.map(x=>x.code),['CONTACT_SHARING_REVIEW','CONTACT_SHARING_REVIEW']);
  assert.equal(c.contactReview.parallel.length,2);
  for(const g of c.contactReview.parallel){near(g.peakMa,2100);assert.equal(g.ratedMa,2000);}
  const off=assessPower(sys,p,{open:['W:1','W:2']}).selected;
  assert.equal(off.state,'open');assert.ok(!off.contactReview);
});

test('incomplete, extra, inconsistent and interpolated declarations cannot silently weaken connector checks',async()=>{
  const [sys,p,stock]=await data();
  for(const change of [x=>delete x.terminals['PUMP/J2'],x=>x.terminals.OLD=x.terminals['CTRL/J1'],
    x=>x.terminals['PUMP/J2'].usePct=101,x=>x.terminals['PUMP/J2'].usePct=0,
    x=>x.terminals['PUMP/J2'].usePct='50',x=>delete x.terminals['PUMP/J2'].contact,
    x=>x.cables.W.awg=23,x=>x.cables.W.odMm=2.6,x=>delete x.cables.W.odMm,x=>x.terminals['PUMP/J2'].ratedMa=5000]){
    const copy=structuredClone(p);change(copy);assert.throws(()=>assessPower(sys,copy));
  }
  stock.groups[0].ends[0].family='bni-b';
  assert.throws(()=>assessPower(sys,p,{stock}),/声明不一致/);
});

test('RS-485 rail currents bind the seat model to schematic part numbers and use actual service positions',async()=>{
  const {kit}=await loadBus('field'),bus=assessBus(kit).current.bus;
  const seats=fieldSeats(bus,'service').seats;
  kit.power.terminals=Object.fromEntries(seats.map(t=>[t.port,{family:t.family,contact:t.contact,usePct:70}]));
  for(const cable of Object.values(kit.power.cables))cable.odMm=1.6;
  const r=assessBus(kit);
  assert.equal(r.status,'pass');assert.equal(r.current.power.nominal.contactReview.contacts.length,16);
  assert.ok(r.current.power.trials.every(t=>t.contactReview.contacts.length===14));
  kit.power.terminals['LINE/J2'].family='bni-c';
  assert.throws(()=>assessBus(kit),/料号不符/);
});

test('keying handoff enforces model, wire, diameter, locked seat and user-defined rating at both ends',async()=>{
  const {kit}=await loadBus('field'),bus=assessBus(kit).current.bus,original=fieldModels(bus);
  const make=()=>fieldSeats(bus,'service'),initial=make(),source=structuredClone(kit.power);
  const move=(selection=make(),pct=70,models=original)=>powerForSeats(bus.project,selection,kit.power,pct,models);
  const config=move(),expected=await read(join(root,'examples/stations/current-power.json'));
  assert.deepEqual({...config,title:expected.title},expected);assert.deepEqual(source,kit.power);
  assert.equal(assessPower(bus.project,config).trials.length,8);
  const target=adoptKeying(assessKeying(bus.project,initial,{models:original}),1);
  const revised={...original,'LINE/J2':'B06B-BNIEK-C-1'};
  assert.throws(()=>move(target.profile),/不一致/);
  const r=move(target.profile,70,revised),proof=await read(join(root,'examples/stations/keyed/current-power.json'));
  assert.deepEqual({...r,title:proof.title},proof);
  verifySeatModels(r,revised,r.terminals);
  assert.throws(()=>verifySeatModels(config,revised,r.terminals),/LINE\/J2/);
  assert.throws(()=>verifySeatModels(source,revised,r.terminals),/保留/);
  assert.equal(assessPower(bus.project,move(initial,5)).status,'conflict');
  for(const pct of [-1,0,NaN,101])assert.throws(()=>move(make(),pct),/使用比例/);
  for(const edit of [t=>t.awg=20,t=>t.od=1.7,t=>delete t.awg,t=>delete t.contact,t=>t.housing='BNIRP-06V-A-S']){
    const v=make();edit(v.seats[0]);assert.throws(()=>move(v));
  }
  kit.power.cores={'W1:2':{odMm:1.7}};assert.throws(()=>move(),/外径/);
});

test('CLI contact report can be replayed from the amended files without a stock list',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'boardlink-current-')),out=join(folder,'after');
  const cli=(...args)=>spawnSync(process.execPath,['bin/boardlink.mjs','power',...args,'--json'],{encoding:'utf8',cwd:root,windowsHide:true});
  const cmd=[path('system'),'--profile',path('power')];
  assert.equal(cli(...cmd).status,2);
  const applied=cli(...cmd,'--stock',path('stock'),'--fix','--out',out);assert.equal(applied.status,0,applied.stderr);
  const r=JSON.parse(applied.stdout);
  assert.equal(await readFile(join(out,'terminal-current.csv'),'utf8'),contactCSV(r));
  const checked=cli(join(out,'system.json'),'--profile',join(out,'profile.json'));
  assert.equal(checked.status,0,checked.stderr);assert.deepEqual(JSON.parse(checked.stdout).trials.map(projection),r.trials.map(projection));
});
