import {test} from 'node:test';
import assert from 'node:assert/strict';
import {solveKeyGraph} from '../src/keying-plan.mjs';

const all=(n,f)=>Array.from({length:n},(_,i)=>f(i));
const domain=(s='ABC',keep)=>Array.from(s,key=>({key,cost:!keep||key===keep?0:2,parts:!keep||key===keep?0:2}));
const clique=n=>all(n,i=>all(i,j=>[i,j])).flat();
const path=n=>all(n-1,i=>[i,i+1]);

test('four neighboring plugs, three keys: one residual pair is unavoidable, four cheapest ways to isolate it',()=>{
  const q=solveKeyGraph(Array.from('BABA',k=>domain('ABC',k)),clique(4));
  assert.deepEqual([q.state,q.minimumPairs,q.cost,q.parts,q.count],['separation',1,2,2,'4']);
  assert.equal(q.witnesses.length,4);
  const locked=solveKeyGraph([domain('A'),domain('A'),domain('AB','A')],clique(3));
  assert.equal(locked.minimumPairs,1);assert.equal(locked.count,'1');assert.deepEqual(locked.witnesses[0],[0,0,1]);
  const none=solveKeyGraph([domain('A'),[],domain('C')],path(3));assert.equal(none.state,'infeasible');assert.deepEqual(none.blocked,[1]);
});

test('weighted choices respect parts as last tie breaker and count symmetry without unsafe rounding',()=>{
  const a=domain('AB','A'),b=domain('AB','A');a[1].cost=8;
  let r=solveKeyGraph([a,b],[[0,1]]);
  assert.deepEqual(r.witnesses,[[0,1]]);assert.equal(r.count,'1');
  a[1].cost=2;a[1].parts=1;r=solveKeyGraph([a,b],[[0,1]]);
  assert.deepEqual(r.witnesses,[[1,0]]);
  const long=solveKeyGraph(all(64,()=>domain()),path(64));
  assert.equal(long.count,String(3n*2n**63n));assert.equal(long.plan.width,1);
  assert.equal(long.plan.checked,570);assert.equal(long.witnesses.length,6);
  const independent=solveKeyGraph(all(64,()=>domain()),[]);
  assert.equal(independent.count,String(3n**64n));assert.equal(independent.plan.checked,192);
  for(const edges of [path(12),clique(12)]){
    const limited=solveKeyGraph(all(12,()=>domain()),edges,{budget:8});
    assert.equal(limited.state,'limited');assert.equal(limited.exact,false);
    assert.equal(limited.count,undefined);assert.equal(limited.witnesses.length,0);
  }
});

test('frontier budget and invalid edges never masquerade as an infeasibility certificate',()=>{
  const d=all(64,()=>domain()),limited=solveKeyGraph(d,clique(64));
  assert.equal(limited.state,'limited');assert.equal(limited.plan.frontier,63);
  const simple=solveKeyGraph(d,path(64),{budget:570});assert.equal(simple.state,'solved');
  assert.equal(solveKeyGraph(d,path(64),{budget:569}).state,'limited');
  for(const bad of [[[0,1],[1,0]],[[0,0]],[[0,-1]],[[0,64]],[[1.5,2]]])assert.throws(()=>solveKeyGraph(d,bad));
  for(const options of [{budget:0},{limit:0},{budget:2000001},{limit:17}])assert.throws(()=>solveKeyGraph(d,[],options));
  assert.throws(()=>solveKeyGraph([domain('AA')],[]));assert.throws(()=>solveKeyGraph([domain('ABCD')],[]));
  assert.throws(()=>solveKeyGraph([[{key:'A',cost:-1,parts:1}]],[]));
});

test('heterogeneous odd cycle, independent groups and mandatory tie truncation',()=>{
  const d=all(7,()=>domain('AB')),e=[...path(5),[0,4],[5,6]];
  const q=solveKeyGraph(d,e,{limit:4});
  assert.equal(q.minimumPairs,1);assert.equal(q.count,'20');assert.equal(q.witnesses.length,4);
  assert.equal(new Set(q.witnesses.map(v=>v.join(','))).size,4);
  const alt=solveKeyGraph([...d.slice(0,4),domain('ABC'),...d.slice(5)],e);
  assert.equal(alt.minimumPairs,0);assert.equal(alt.count,'4');
});
