import {test} from 'node:test';
import assert from 'node:assert/strict';
import {solveTransfer} from '../src/transfer.mjs';
import {solveHarness,inspectSystem,SYSTEM_SCHEMA} from '../src/system.mjs';
import {assembleRig,rigNames} from '../src/rig.mjs';
import {rigLibrary} from '../src/library.mjs';

const kit=rigLibrary();
function signalBackplane(n,unique=true){
  const contacts=Array.from({length:n},(_,i)=>String(i+1));
  const boards=['SOURCE','IO'].map((id,index)=>({id,name:'快换端 '+id,ports:[{ref:index?'X9':'CN11',
    pins:contacts.map((number,i)=>({number,net:'P'+number,required:true,role:index?'in':'out',
      voltage:index?[0,3.6]:[0,3.3],service:unique?'CH'+(index?n-i:i+1):''}))}]}));
  const harnesses=[{id:'LOOM',from:'SOURCE/CN11',to:'IO/X9',wires:contacts.map(v=>({id:'W'+v,a:v,b:v}))}];
  return {schema:SYSTEM_SCHEMA,title:'多路控制快换背板',boards,harnesses};
}

test('8 芯以内与既有逐项遍历的所有整机工况交叉验证，不改封胶线束',()=>{
  for(const v of rigNames){
    const p=assembleRig(kit,v),old=structuredClone(p),dp=solveTransfer(p,'H2');
    assert.deepEqual(p,old);
    const h=structuredClone(p);
    h.harnesses.find(h=>h.id==='H2').wires.forEach(w=>w.locked=false);
    const brute=solveHarness(h,'H2');
    for(const k of ['feasible','minMoves','bestCount'])assert.equal(dp[k],brute[k],v+' '+k);
    assert.equal(dp.coveredOrders,brute.checked);
    if(dp.plan){
      assert.deepEqual(dp.plan.map(w=>w.b),brute.plan.map(w=>w.b));
      assert.ok(dp.equivalent);assert.deepEqual(dp.uncertain,[]);
    }
  }
});

test('16 芯 32 个独立网络，精确统计超过 20 万亿种排列并区分功能歧义',()=>{
  const p=signalBackplane(16);
  const r=solveTransfer(p,'LOOM');
  assert.equal(r.coveredOrders,20922789888000);
  assert.deepEqual([r.feasible,r.bestCount,r.minMoves,r.equivalent],[1,1,16,true]);
  assert.deepEqual(r.plan.map(w=>w.b),Array.from({length:16},(_,i)=>String(16-i)));
  assert.equal(r.states,16);
  const bare=solveTransfer(signalBackplane(16,false),'LOOM');
  assert.equal(bare.states,65535);assert.equal(bare.feasible,20922789888000);
  assert.equal(bare.bestCount,1);assert.equal(bare.minMoves,0);
  assert.equal(bare.equivalent,false);assert.equal(bare.uncertain.length,16);
});

test('相同电路的冗余回路与不同电路的信号交换不能混淆',()=>{
  const s=signalBackplane(6);
  for(const b of s.boards)for(const pin of b.ports[0].pins){
    if([1,6].includes(+pin.number)){pin.net='G';pin.role='gnd';pin.service='';}
  }
  const common=solveTransfer(s,'LOOM');
  assert.equal(common.feasible,2);assert.equal(common.equivalent,true);
  for(const b of s.boards)for(const pin of b.ports[0].pins)if([2,5].includes(+pin.number))pin.service='';
  const ambiguous=solveTransfer(s,'LOOM');
  assert.equal(ambiguous.equivalent,false);
  assert.ok(ambiguous.uncertain.includes(1)&&ambiguous.uncertain.includes(4));
  assert.equal(ambiguous.bestCount,1);
});

// Independent tiny exhaustive oracle. Its network signature is a partition of
// actual pin identities after assembly, not a list of wire IDs or net labels.
function oracle(s){
  const h=s.harnesses[0],order=h.wires.map(w=>w.b),signatures=new Set();
  let feasible=0,bestCount=0,minMoves=null;
  function visit(i,rest,cost){
    if(i===order.length){
      const c=inspectSystem(s);if(c.status!=='pass')return;
      feasible++;
      signatures.add(JSON.stringify(c.networks.map(g=>g.pins.slice().sort().join('|')).sort()));
      if(minMoves===null||cost<minMoves){bestCount=1;minMoves=cost;}
      else if(cost===minMoves)bestCount++;
      return;
    }
    for(const k of rest){
      h.wires[i].b=k;
      visit(i+1,rest.filter(x=>x!==k),cost+Number(k!==order[i]));
    }
    h.wires[i].b=order[i];
  }
  visit(0,order,0);
  return {feasible,bestCount,minMoves,equivalent:signatures.size===1};
}
test('任意两端重复地网、额外跨板旁路和方向冲突，与独立整机分区真值一致',()=>{
  let seed=103;
  const rand=n=>((seed=(Math.imul(seed,1103515245)+12345)>>>0)%n);
  for(let k=0;k<45;k++){
    const n=3+k%3,s=signalBackplane(n,false);
    for(const [i,b] of s.boards.entries()){
      const port=b.ports[0];
      for(const pin of port.pins){
        pin.net='R'+rand(Math.max(2,n-1));pin.role=rand(7)?'gnd':i?'in':'out';
      }
      if(k%2)b.ports.push({ref:'J7',pins:[{number:'1',net:port.pins[rand(n)].net,role:'passive',required:true}]});
    }
    if(k%2)s.harnesses.push({id:'BRANCH',from:'SOURCE/J7',to:'IO/J7',wires:[{id:'P',a:'1',b:'1'}]});
    const expected=oracle(s),result=solveTransfer(s,'LOOM');
    for(const field of Object.keys(expected))assert.equal(result[field],expected[field],'case '+k+' '+field);
  }
});
