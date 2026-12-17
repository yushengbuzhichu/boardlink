import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {rigLibrary} from '../src/library.mjs';
import {assembleRig} from '../src/rig.mjs';
import {powerReport,powerCase,preparePower} from '../src/power.mjs';
import {nominalDCR,conductor} from '../src/power-wire.mjs';
import {insertAdapter} from '../src/adapter.mjs';
import {loadAdapters} from '../src/adapter-io.mjs';

const profile=()=>JSON.parse(readFileSync(new URL('../examples/system/power/rover.json',import.meta.url),'utf8'));
const kit=rigLibrary(),rig=(key='redundant')=>assembleRig(kit,key);
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,`${x} != ${y}`);
const branch=(r,id)=>r.branches.find(b=>b.id===id);
const load=(r,id='DRV/J30.1')=>r.loads.find(l=>l.id===id);
const watch=['H1:2','H1:9','H2:2','H2:6'];

test('NBS 100 table values, temperature correction, both contacts and specified conductor resistance',()=>{
  assert.deepEqual([10,16,18,20,22,24,26,28,30,32].map(nominalDCR),[3.277,13.2,21,33.2,53.2,84.2,135,214,340,532]);
  const w={lengthMm:800,awg:22,endsMohm:[2,7],temperatureC:20};
  close(conductor(w).mohm,51.56);
  close(conductor({...w,temperatureC:70}).mohm,.8*53.2*1.1965+9);
  close(conductor({...w,dcr20:56}).mohm,53.8);
  assert.equal(conductor({...w,dcr20:56}).specified,true);
  close(conductor({lengthMm:1000,dcr20:60,endsMohm:[0,0],temperatureC:20}).mohm,60);
  for(const x of [{awg:9},{awg:24.5},{awg:33},{awg:null},{lengthMm:0},{dcr20:0},{dcr20:'15'},
    {temperatureC:null},{temperatureC:Infinity},{endsMohm:[0]},{endsMohm:[-1,1]},{maxMa:null},{lengthM:1}])
    assert.throws(()=>conductor({...w,...x}));
});

test('one common return carries both voltage rails, masking remote undervoltage in the nominal current budget',()=>{
  const p=rig('v1'),s=profile(),original=structuredClone([p,s]);
  const r=powerReport(p,s,{scan:true}),n=r.nominal;
  assert.equal(r.electrical.status,'pass');assert.equal(r.electrical.budgets[0].marginMa,90);
  assert.equal(r.status,'conflict');assert.equal(n.issues[0].code,'UNDERVOLTAGE');
  assert.equal(n.issues[0].id,'DRV/J30.1');assert.equal(r.trials.length,9);
  close(branch(n,'H1:1').ma,810);close(branch(n,'H1:8').ma,35);
  close(branch(n,'H1:2').ma,-845);close(branch(n,'H2:6').ma,-310);
  close(branch(n,'H3:2').ma,-225);
  // Independent series/parallel reduction in mΩ and A.
  const R1=53.2*.55*1.1572+10,R2=53.2*.46*1.1572+10,R3=84.2*.35*1.1572+10;
  const d=load(n);
  close(d.positiveMv,.81*R1+.62*R2);close(d.returnMv,.845*R1+.31*R2);
  close(d.minV,4.741775574328);close(d.maxV,5.15);close(d.marginMv,-8.224425672);
  close(load(n,'SEN/J40.5').dropMv,.035*(R1+R3)+.845*R1+.225*R3);
  assert.deepEqual(d.corner,['DRV/J30.1','SEN/J40.1','SEN/J40.5']);
  assert.deepEqual([p,s],original);
});

test('dual-return continuity can survive every monitored single open while all four voltage checks fail',()=>{
  const p=rig(),s=profile(),x=powerReport(p,s,{scan:true});
  assert.equal(x.status,'pass');assert.equal(x.trials.length,10);assert.deepEqual(x.failed,[]);
  assert.equal(x.nominal.branches.length,10);close(load(x.nominal).minV,4.760306285748);
  close(branch(x.nominal,'H1:9').ma,-422.5);close(branch(x.nominal,'H1:2').ma,-422.5);
  s.watch=watch;
  const r=powerReport(p,s);
  assert.equal(r.nominal.status,'pass');assert.equal(r.status,'conflict');assert.deepEqual(r.failed,watch);
  assert.ok(r.trials.every(y=>y.state==='solved'&&y.issues[0].code==='UNDERVOLTAGE'));
  close(r.trials[0].marginMv,-8.224425672);close(r.trials[2].marginMv,-1.572603756);
  close(branch(r.trials[0],'H1:9').ma,-845);
  s.cores['H1:1']={awg:20};
  const changed=powerReport(p,s);
  assert.equal(changed.status,'pass');assert.deepEqual(changed.failed,[]);
  assert.ok(changed.trials.every(t=>t.marginMv>2));
});

test('simultaneous breaks are distinct from independent trials and do not manufacture a voltage for floating loads',()=>{
  const s=profile(),p=rig();
  const a=powerReport(p,s,{open:['H1:2','H1:9']}).selected;
  assert.equal(a.state,'open');assert.equal(a.affected.length,3);
  assert.ok(a.issues.every(v=>v.code==='OPEN_RETURN'));assert.equal(a.loads,undefined);
  const b=powerReport(p,s,{open:['H2:1','H2:2','H2:6']}).selected;
  assert.deepEqual(b.issues,[{id:'DRV/J30.1',code:'OPEN_BOTH'}]);
  const c=powerReport(p,s,{open:['H3:5']}).selected;
  assert.deepEqual(c.issues,[{id:'SEN/J40.5',code:'OPEN_FEED'}]);
  const m=preparePower(p,s);
  for(const ids of [['H1:3'],['H1:2','H1:2'],['H7:9'],'H1:2'])assert.throws(()=>powerCase(m,ids));
});

test('ground shift reduces forward high and reverse low margins, and broken declarations cannot pass',()=>{
  const s=profile(),p=rig();
  const r=powerReport(p,s).nominal;
  const d=load(r),[tx,rx]=r.signals;
  close(tx.highMarginMv,60-d.returnMv);close(rx.lowMarginMv,60-d.returnMv);
  close(tx.lowMarginMv,400);close(rx.highMarginMv,560);
  s.signals[0].driver.highMin=2.52;s.signals[1].receiver.lowMax=.42;
  const x=powerReport(p,s).nominal;
  assert.deepEqual(x.issues.map(t=>t.code),['LOGIC_HIGH','LOGIC_LOW']);
  assert.equal(x.loads[0].status,'pass');
  const j=p.boards[0].ports[0].pins[2];j.logic={lowMax:.4,highMin:2.8};
  assert.equal(powerReport(p,s).state,'blocked');
  p.boards[2].ports[0].pins[2].logic={lowMax:.8,highMin:2.5};
  assert.throws(()=>powerReport(p,s),/装配声明不一致/);
  delete s.signals[0].driver;delete s.signals[0].receiver;
  close(powerReport(p,s).nominal.signals[0].highMarginMv,300-d.returnMv);
});

test('explicit wire ratings, asymmetric parallel branches and per-core DCR overrides',()=>{
  const s=profile(),p=rig();
  s.cores['H1:9']={dcr20:110,endsMohm:[20,0]};
  s.cores['H1:2']={maxMa:510};
  const x=powerReport(p,s).nominal;
  const a=branch(x,'H1:2'),b=branch(x,'H1:9');
  close(a.ma+b.ma,-845);close(a.ma*a.mohm,b.ma*b.mohm);
  assert.ok(a.peakMa>510&&a.marginMa<0&&b.specified);
  assert.ok(x.issues.some(t=>t.code==='CORE_OVERLOAD'&&t.id==='H1:2'));
  const noRating=profile();delete noRating.cables.H2.maxMa;
  assert.deepEqual(powerReport(p,noRating).nominal.unrated,['H2:1','H2:2','H2:6']);
});

test('pre-existing electrical conflict or missing current blocks numerical results',()=>{
  for(const [key,status] of [['unknown','pending'],['v2','conflict'],['sealed','conflict'],['overload','conflict']]){
    const r=powerReport(rig(key),profile());
    assert.equal(r.status,status);assert.equal(r.state,'blocked');assert.ok(r.electrical.codes.length);
    assert.equal(r.nominal,undefined);
  }
  const broken=rig();broken.boards[2].ports[0].pins[1].net='ISOLATED';
  broken.boards[2].ports[0].pins.push({number:'ref',net:'separate',role:'gnd',required:false});
  const s=profile();s.returns['DRV/J30.1']='DRV/J30.ref';
  assert.equal(powerReport(broken,s).nominal.state,'open');
});

test('non-numeric pin IDs and arbitrary cable names, with explicit returns and no cross-board net-name shortcut',()=>{
  const s=profile(),p=rig();
  p.boards[0].ports[0].pins[0].number='A01';p.harnesses[0].wires[0].a='A01';
  p.harnesses[0].id='主干';s.cables['主干']=s.cables.H1;delete s.cables.H1;
  s.returns['CTRL/J10.A01']=s.returns['CTRL/J10.1'];delete s.returns['CTRL/J10.1'];
  const r=powerReport(p,s,{open:['主干:2','主干:9']});
  assert.equal(r.nominal.status,'pass');assert.equal(r.selected.state,'open');
  assert.equal(load(r.nominal).sourcePin,'CTRL/J10.A01');
});

test('fixed adapter contacts require a resistance, dissipate power, and cannot be marked as a loose core',async()=>{
  const rec=(await loadAdapters({})).find(r=>r.id==='bridge-6');
  const p=insertAdapter(rig('sealed'),'H2',rec).project,s=profile();
  s.returns['DRV/J30.2']='DRV/J30.1';delete s.returns['DRV/J30.1'];
  s.returns['DRV/J30.3']='DRV/J30.1';s.returns['DRV/J30.4']='DRV/J30.1';
  s.signals[0].to='DRV/J30.4';s.signals[1].from='DRV/J30.3';
  assert.throws(()=>powerReport(p,s),/MATE/);
  s.mating.MATE={mohm:5,maxMa:900};
  const r=powerReport(p,s,{scan:true});
  assert.equal(r.trials.length,9);
  close(branch(r.nominal,'MATE:2').ma,620);close(branch(r.nominal,'MATE:1').ma,-310);
  close(load(r.nominal,'DRV/J30.2').dropMv,108.224425672+4.65);
  assert.throws(()=>powerReport(p,s,{open:['MATE:1']}),/找不到/);
});

test('reject ambiguous grounds, signal references, stale or misspelled cable fields and phantom watch items',()=>{
  for(const change of [
    s=>delete s.returns['DRV/J30.1'],s=>s.returns['DRV/J30.1']='CTRL/J10.2',
    s=>s.returns['DRV/J30.1']='DRV/J30.1',s=>s.returns['DRV/J30.0']='DRV/J30.2',
    s=>s.cores['H1:4']={awg:18},s=>s.cables.H1.awq=16,s=>delete s.cables.H2,
    s=>s.signals[0].to='SEN/J40.3',s=>s.signals.push(s.signals[0]),
    s=>delete s.signals[0].driver,s=>s.watch=['H1:7'],s=>s.watch=null,
    s=>s.cores['H1:1']=null,s=>s.unknown=true,
    s=>{s.cables.H1.dcr20=55;s.cores['H1:1']={awg:20};}
  ]){const s=profile();change(s);assert.throws(()=>powerReport(rig(),s));}
});

test('standalone two-metre valve feeder distinguishes nominal copper from a specified DCR',()=>{
  const read=name=>JSON.parse(readFileSync(new URL('../examples/field/valve-'+name+'.json',import.meta.url),'utf8'));
  const system=read('system');
  for(const [name,dcr,verdict] of [['nominal',84.2,'pass'],['power',130,'conflict']]){
    const r=powerReport(system,read(name),{scan:true});
    const single=2*dcr+4+6, millivolts=.5*2*single;
    assert.equal(r.status,verdict);
    assert.equal(r.nominal.weakest,'阀组/IN.X');
    close(r.nominal.loads[0].minV,12-millivolts/1000);
    close(r.nominal.marginMv,250-millivolts);
    assert.equal(r.nominal.branches.every(e=>e.specified===(name==='power')),true);
    assert.deepEqual(r.trials.map(t=>[t.id,t.issues[0].code,t.required]),[
      ['支线:V','OPEN_FEED',false],['支线:G','OPEN_RETURN',false]
    ]);
  }
});
