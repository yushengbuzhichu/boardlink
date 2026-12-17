import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadBus} from '../src/rs485-load.mjs';
import {assessBus} from '../src/rs485-review.mjs';
import {inspectSystem} from '../src/system.mjs';
import {keyingInput} from '../src/keying-sites.mjs';
import {assessKeying,adoptKeying} from '../src/keying.mjs';
import {fieldSeats,fieldModels} from '../src/keying-field.mjs';
import {replayPlug} from '../src/keying-replay.mjs';

const load=k=>JSON.parse(readFileSync(new URL('../examples/field/'+k+'.json',import.meta.url)));
const panel=()=>[load('panel-system'),load('panel-keys')];
const bus=async()=>assessBus((await loadBus('field')).kit).current.bus;

test('different physical reach of the very same four CAD seats produces four distinct outcomes',async()=>{
  const b=await bus(),models=fieldModels(b);
  const check=scenario=>assessKeying(b.project,fieldSeats(b,scenario),{models});
  const healthy=check('installed'),service=check('service'),bench=check('bench'),locked=check('locked');
  assert.equal(healthy.status,'pass');assert.equal(healthy.current.counts.blocked,2);
  assert.equal(service.status,'conflict');assert.equal(service.current.counts.risks,2);
  assert.equal(service.current.counts.events,3);assert.equal(service.current.events[2].kind,'swap');
  assert.ok(service.current.events[2].codes.includes('NO_SUPPLY'));
  assert.equal(service.search.ready,true);assert.equal(service.search.count,'1');
  assert.deepEqual(service.search.choices[0].changes,[{port:'LINE/J2',plug:'W2:A',oldModel:'B06B-BNIMK-B-1',
    newModel:'B06B-BNIEK-C-1',oldHousing:'BNIRP-06V-B-M',newHousing:'BNIRP-06V-C-E',boardChange:true,plugChange:true,cost:2,parts:2}]);
  const fixed=adoptKeying(service,1);assert.equal(fixed.status,'pass');assert.equal(fixed.current.counts.blocked,6);
  assert.equal(fixed.before.counts.risks,2);assert.deepEqual(fixed.originalProfile,service.profile);
  assert.deepEqual(fixed.project,service.project);assert.deepEqual(service.current.seats.map(s=>s.board.key),['B','A','B','A']);
  assert.throws(()=>assessKeying(b.project,fixed.profile,{models}),/不一致/);
  assert.equal(bench.current.counts.riskPairs,2);assert.equal(bench.search.minimumPairs,1);
  assert.equal(bench.search.count,'4');assert.ok(bench.search.choices.every(t=>t.isolate.length===1));
  assert.equal(locked.search.state,'separation');assert.equal(locked.search.parts,0);
  for(const r of [bench,locked,healthy])assert.throws(()=>adoptKeying(r,1));
});

test('one inserted plug is not a two-plug permutation, trace wrong supply back through the common return',()=>{
  const [p,k]=panel(),original=structuredClone([p,k]);
  const r=assessKeying(p,k),view=r.current;
  assert.equal(view.electrical.status,'pass');
  assert.deepEqual(view.counts,{seats:6,excluded:0,reachable:6,blocked:0,risks:6,unknown:0,riskPairs:3,events:9,replayed:9});
  assert.equal(view.events.filter(t=>t.lead.code==='POWER_SHORT').length,6);
  assert.equal(view.events.filter(t=>t.lead.code==='VOLTAGE_RANGE').length,3);
  const first=view.events.find(e=>e.kind==='single'&&e.from==='PANEL/J1'&&e.to==='PANEL/J3');
  assert.equal(first.disconnected,'L3:B');
  assert.deepEqual(first.lead.path,['SUP/P1.1','PANEL/J3.1','PANEL/J2.2','SUP/P2.2']);
  assert.deepEqual(first.lead.wires,['L1:1','L2:2']);
  const context=keyingInput(p,k);
  for(const e of view.events){
    const q=replayPlug(context,e.from,e.to,e.kind==='swap');
    assert.deepEqual(inspectSystem(q.project),q.current);
    assert.equal(q.current.counts.connected,e.kind==='single'?4:6);
    assert.equal(q.current.counts.conflict,e.conflicts);
    assert.deepEqual(new Set(q.current.findings.map(t=>t.code)),new Set(e.codes));
  }
  const done=adoptKeying(r,1);
  assert.equal(done.status,'pass');assert.equal(done.search.parts,4);assert.equal(done.search.cost,4);
  assert.deepEqual(done.current.seats.filter(s=>s.port.startsWith('PANEL')).map(s=>s.board.key),['A','B','C']);
  assert.deepEqual([p,k],original);
});

test('asymmetric reach and alphabetic cavity maps are respected without flipping a seat painted upside down',()=>{
  const [p,k]=panel(),a=k.seats[1],b=k.seats[3];
  k.seats=[a,b];a.reach=[b.port];b.reach=[];a.pin1='top';b.pin1='bottom';
  const header=p.boards[1].ports[1];header.pins[0].number='X';header.pins[1].number='R';
  p.harnesses[1].wires[0].b='X';p.harnesses[1].wires[1].b='R';
  assert.throws(()=>keyingInput(p,k),/映射/);
  b.cavities=['X','R'];
  const x=keyingInput(p,k),r=assessKeying(p,k);
  assert.equal(r.current.counts.events,1);assert.equal(r.current.counts.excluded,4);
  assert.equal(r.current.events[0].lead.code,'VOLTAGE_RANGE');
  assert.throws(()=>replayPlug(x,b.port,a.port),/可达/);assert.throws(()=>replayPlug(x,a.port,b.port,true),/反向/);
  const q=replayPlug(x,a.port,b.port);
  assert.deepEqual(q.project.harnesses[0].wires.map(w=>w.b),['X','R']);
  b.cavities.reverse();
  assert.equal(assessKeying(p,k).current.events[0].lead.code,'POWER_SHORT');
});

test('different housings alone prove nothing, XA locating post does not prevent a wrong seat',()=>{
  const [p,k]=panel();
  k.seats=[{port:'PANEL/J1',family:'xa',housing:'XAP-02V-1',awg:22,od:1.6,contact:'SXA-001T-P0.6'},
    {port:'PANEL/J2',family:'xa-boss',housing:'XAP-02V-1',awg:22,od:1.6,contact:'SXA-001T-P0.6'}];
  const r=assessKeying(p,k);
  assert.equal(r.current.counts.risks,2);assert.equal(r.search.minimumPairs,1);assert.equal(r.search.state,'separation');
  k.seats[1]={port:'PANEL/J2',family:'bni-a',housing:'BNIRP-02V-A-S',awg:22,od:1.6,contact:'SBNI-01T-P0.5'};
  const mixed=assessKeying(p,k);
  assert.equal(mixed.status,'pending');assert.equal(mixed.current.counts.unknown,2);assert.equal(mixed.current.counts.blocked,0);
  assert.equal(mixed.search.ready,false);assert.throws(()=>adoptKeying(mixed,1));
});

test('separate seat and plug locks, missing crimp data, electrical issues and solver budget gate proposals',()=>{
  const [p,k]=panel(),b=k.seats[3];
  b.housing='PSIP-02V-Y-B';b.lockPlug=true;
  const q=assessKeying(p,k);
  assert.deepEqual(q.current.mismatched,['PANEL/J2']);assert.equal(q.current.counts.replayed,0);
  assert.equal(q.search.parts,3);assert.equal(q.search.ready,true);
  assert.equal(q.search.choices[0].changes[0].plugChange,false);
  b.lockBoard=true;
  const impossible=assessKeying(p,k);
  assert.equal(impossible.search.state,'infeasible');assert.throws(()=>adoptKeying(impossible,1));
  b.lockBoard=false;delete b.od;
  const pending=assessKeying(p,k);
  assert.deepEqual(pending.current.wirePending,['PANEL/J2']);assert.equal(pending.search.ready,false);assert.throws(()=>adoptKeying(pending,1));
  b.od=1.6;
  const reduced=assessKeying(p,k,{budget:1});assert.equal(reduced.search.state,'limited');assert.throws(()=>adoptKeying(reduced,1));
  p.boards[0].ports[0].pins[0].maxMa=2;
  const err=assessKeying(p,k);assert.equal(err.current.electrical.status,'conflict');assert.equal(err.search.ready,false);
  assert.throws(()=>adoptKeying(err,1));
});

test('reject guessed or malformed part information and never apply tampered optimization results',()=>{
  for(const change of [s=>s.reach.push(s.port),s=>s.reach.push('F/J77'),s=>s.cavities=['2','2'],s=>s.port='missing',
    s=>s.lockPlug='false',s=>s.boardCost=1.1,s=>s.plugCost=-1,s=>s.housing='not in catalog',
    s=>s.awg=12,s=>s.od=6,s=>s.allowed=['psi-d'],s=>s.allowed=[],s=>s.ignored=1]){
    const [p,k]=panel();change(k.seats[1]);assert.throws(()=>assessKeying(p,k));
  }
  const [p,k]=panel(),q=assessKeying(p,k);q.search.choices[0].profile.seats[1].housing='untrusted';
  assert.equal(adoptKeying(q,1).profile.seats[1].housing,'PSIP-02V-LE-A');
  assert.throws(()=>adoptKeying(q,99));
});
