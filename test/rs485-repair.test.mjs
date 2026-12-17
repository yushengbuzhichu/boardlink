import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectBus} from '../src/rs485.mjs';
import {repairBus,planSegment} from '../src/rs485-repair.mjs';

const get=k=>JSON.parse(readFileSync(new URL('../examples/stations/'+k+'.json',import.meta.url),'utf8'));
const sample=()=>[get('trunk'),{CTRL:get('netlists/master'),LINE:get('netlists/relay'),END:get('netlists/end')}];
const flip=h=>{[h.wires[2].b,h.wires[3].b]=[h.wires[3].b,h.wires[2].b];};

test('the two-cross cancellation case has a four-contact B-only work order that replays, including seals',()=>{
  const [c,n]=sample();c.cables.forEach(flip);
  const old=structuredClone([c,n]),plan=repairBus(c,n);
  assert.deepEqual([c,n],old);assert.equal(plan.state,'planned');assert.equal(plan.moves,4);assert.equal(plan.movesA,0);
  assert.deepEqual(plan.groups.map(g=>g.map(w=>[w.port,w.from,w.to])),[
    [['LINE/J1','4','3'],['LINE/J1','3','4']],[['END/J1','4','3'],['END/J1','3','4']]]);
  assert.equal(plan.roleAssignments,'1');assert.equal(plan.verified.status,'pass');
  assert.deepEqual(plan.verified.reach.map(p=>p.polarity),['straight','straight','straight']);
  assert.deepEqual(plan.proposed,get('trunk'));assert.equal(repairBus(plan.proposed,n).state,'unchanged');
  c.cables[0].wires[2].lockB=true;
  const stopped=repairBus(c,n);assert.equal(stopped.state,'blocked');assert.equal(stopped.proposed,null);
  assert.equal(stopped.verified,null);assert.equal(stopped.blocks[0].at,'W1');assert.deepEqual(stopped.groups,[]);
  c.cables[0].wires.forEach(w=>w.lockA=false);
  const other=repairBus(c,n);assert.equal(other.movesA,2);assert.equal(other.moves,4);
  assert.equal(other.proposed.cables[0].wires[2].b,'4');
});

test('split pair cannot be relabelled or guessed, only prequalified physical cores may change duty',()=>{
  const [c,n]=sample(),h=c.cables[0],w=h.wires;
  [w[2].pair,w[5].pair]=[w[5].pair,w[2].pair];
  assert.equal(repairBus(c,n).state,'blocked');
  w.forEach(x=>{x.lockA=false;x.lockB=false;});
  const a=repairBus(c,n);
  assert.equal(a.moves,4);assert.equal(a.movesA,2);assert.equal(a.segments[0].pair,'D');
  assert.deepEqual(a.proposed.cables[0].wires.map(v=>v.pair),w.map(v=>v.pair));
  assert.equal(a.verified.status,'pass');
  w[5].allowed=['g'];assert.equal(repairBus(c,n).state,'blocked');
  h.dataPairs=['P'];assert.equal(repairBus(c,n).verified.status,'pass');
  delete h.dataPairs;assert.equal(repairBus(c,n).state,'blocked');
  h.dataPairs=['P','P'];assert.throws(()=>inspectBus(c,n),/数据线对/);
  h.dataPairs=['C'];assert.throws(()=>inspectBus(c,n),/数据线对/);
  h.dataPairs=['D'];w[2].allowed=['v','v'];assert.throws(()=>inspectBus(c,n),/用途/);
});

test('a physically unqualified but continuous pair and assigned core restrictions remain visible',()=>{
  const [c,n]=sample(),h=c.cables[0];h.dataPairs=['Q'];
  assert.deepEqual(inspectBus(c,n).issues.map(i=>i.code),['PAIR_GRADE']);
  assert.equal(repairBus(c,n).state,'blocked');
  h.dataPairs=['D'];h.wires[2].allowed=['n'];
  assert.deepEqual(inspectBus(c,n).issues.map(i=>i.code),['CORE_ROLE']);
  assert.equal(repairBus(c,n).state,'blocked');
  h.wires[2].lockA=false;h.wires[3].lockA=false;
  assert.equal(repairBus(c,n).moves,4);
});

test('termination edits only use existing fitted parts, external terminators and verified footprints',()=>{
  const [c,n]=sample();c.stations[2].unfitted=['R3'];c.external=[{id:'PLUG',station:'LINE',ohm:120}];
  const old=structuredClone([c,n]);const p=repairBus(c,n);
  assert.deepEqual([c,n],old);assert.equal(p.moves,0);assert.equal(p.verified.status,'pass');
  assert.deepEqual(p.actions.map(t=>[t.station,t.ref,t.action]),[['LINE','PLUG','unplug'],['END','R3','populate']]);
  assert.equal(p.proposed.external.length,0);assert.equal(p.proposed.stations[2].unfitted.length,0);
  c.external.push({id:'ENDR',station:'END',ohm:120});c.stations[2].unfitted=[];
  const q=repairBus(c,n);assert.equal(q.verified.status,'pass');assert.deepEqual(q.actions.map(t=>t.action),['unplug','unplug']);
  c.external=[];n.END.components.find(t=>t.designator==='R3').name='220R';
  assert.equal(repairBus(c,n).state,'blocked');
  n.END.components.find(t=>t.designator==='R3').name='unmarked';
  assert.equal(repairBus(c,n).state,'blocked');
});

test('power budget, incomplete wiring and topology failures prevent a misleading partial result',()=>{
  for(const edit of [c=>c.cables.pop(),c=>c.cables[0].wires[1].b=null,c=>c.stations[0].feed.maxMa=250]){
    const [c,n]=sample();c.cables.forEach(flip);edit(c);
    const x=repairBus(c,n);assert.equal(x.state,'blocked');assert.equal(x.proposed,null);
    assert.ok(x.blocks.length);assert.equal(x.moves,null);assert.deepEqual(x.actions,[]);
  }
});

test('large assignments do not require enumerating physical pin permutations',()=>{
  const rows=Array.from({length:32},(_,i)=>{
    const role=i===0?'p':i===1?'n':i%2?'g':'v';
    return {id:String(i),a:String(i),b:String(i^1),source:role,destination:['n','p','g','v'][Math.min(2,i)+(i>1?i%2:0)],
      lockA:true,lockB:false,pair:'T'+Math.floor(i/2)};
  });
  const x=planSegment({id:'H',from:'X/J',to:'Y/J',rows,dataPairs:['T0']});
  assert.equal(x.moves,32);assert.equal(x.movesA,0);assert.equal(x.roleAssignments,'1');
  assert.equal(x.groups.length,16);
});
