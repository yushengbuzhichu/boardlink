import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rigLibrary} from '../src/library.mjs';
import {assembleRig} from '../src/rig.mjs';
import {diagnosticSession} from '../src/diagnosis.mjs';
import {fixedPlan} from '../src/fixed.mjs';
import {compileSchedule,validateSchedule,decodeSchedule,readSheet,sheetCSV,filledSheetCSV} from '../src/schedule.mjs';
import {isolationOracle} from '../scripts/verify-isolation.mjs';
import {truthRows,compareFixed} from '../scripts/verify-schedule.mjs';

const sys=assembleRig(rigLibrary(),'v1'),hidden=['HUB'];
const fault='open/H2:6';
const flip=(bits,n)=>bits.slice(0,n-1)+(bits[n-1]==='0'?'1':'0')+bits.slice(n);
const code=(s,id=fault)=>s.signatures[s.hypotheses.indexOf(id)];

test('F01 对全部并列最少拆接配置求解，普通、检一错、纠一错和纠两错使用不同预算',()=>{
  for(const [d,a,b] of [[1,71,71],[2,113,116],[3,184,187],[5,297,303]]){
    const s=fixedPlan(sys,{hidden,distance:d});
    assert.equal(s.classes,126);assert.equal(s.total,a);
    assert.deepEqual(s.alternatives.map(x=>[x.mask,x.tests]),[[14,a],[28,b]]);
    assert.equal(s.audit.checked,7875);
    assert.equal(s.audit.minimumDistance,d);
    assert.equal(s.audit.unresolved,0);
    assert.equal(s.total,s.proof.components.reduce((n,c)=>n+c.minimum,0));
    assert.equal(s.total,s.phaseCounts[0]+s.phaseCounts[1]);
    assert.ok(s.tests.every((t,i)=>i===0||t.phase>=s.tests[i-1].phase));
  }
});

test('F02 独立图遍历复原每条固定测点的全部状态真值',()=>{
  const s=fixedPlan(sys,{hidden,distance:3});
  const oracle={tests:[]};
  isolationOracle(sys,hidden,x=>{
    if(!x.release.length||x.release.join()===s.release.join()){
      const z=truthRows(x);oracle.hypotheses=z.hypotheses;oracle.tests.push(...z.tests);
    }
  });
  assert.equal(oracle.tests.length,912);
  assert.deepEqual(compareFixed(s,oracle),{checked:7875,minimum:3,readings:184});
  const m=diagnosticSession(sys,{hidden,release:s.release}).matrix();
  const corrupted=structuredClone(s);corrupted.tests[0].bits=flip(corrupted.tests[0].bits,1);
  assert.throws(()=>validateSchedule(m,corrupted),/不匹配/);
});
test('F03 标出误记行、缺测和超预算，不以最近状态冒充唯一解',()=>{
  const s=fixedPlan(sys,{hidden,distance:3});
  const noisy=flip(code(s),17),r=decodeSchedule(s,noisy);
  assert.equal(r.status,'identified');assert.equal(r.guaranteed,true);
  assert.deepEqual(r.candidates,[{id:fault,distance:1,recheck:[17]}]);
  const missing=decodeSchedule(s,'?'.repeat(s.total));
  assert.equal(missing.status,'ambiguous');assert.equal(missing.candidates.length,126);assert.equal(missing.guaranteed,false);
  const erasure=decodeSchedule(s,'?'+code(s).slice(1),{errors:0});
  assert.equal(erasure.guaranteed,true);assert.equal(erasure.status,'identified');
  const bad=decodeSchedule(s,flip(noisy,3),{errors:0});
  assert.equal(bad.status,'contradiction');assert.equal(bad.candidates.length,0);
  const d5=fixedPlan(sys,{hidden,distance:5});
  assert.deepEqual(decodeSchedule(d5,flip(flip(code(d5),17),108)).candidates[0].recheck,[17,108]);
});
test('F04 无法拆接时保留全部物理等价状态，绝不选择其一',()=>{
  const s=fixedPlan(sys,{hidden,distance:3,intactOnly:true});
  assert.equal(s.classes,78);assert.equal(s.unresolvedPairs,82);
  const r=decodeSchedule(s,code(s,'OK'));
  assert.equal(r.status,'ambiguous');assert.equal(r.candidates.length,5);assert.equal(r.guaranteed,false);
  const none=fixedPlan(sys,{hidden:sys.boards.map(b=>b.id),intactOnly:true});
  assert.equal(none.total,0);assert.equal(decodeSchedule(none,'').status,'ambiguous');
});
test('F05 填表往返校验行号、探头、阶段和表头，拒绝排序后数据错位',()=>{
  const s=fixedPlan(sys,{hidden,distance:1}),read=code(s),blank=sheetCSV(s);
  assert.equal(readSheet(blank,s),'?'.repeat(s.total));
  const filled=filledSheetCSV(s,read);
  assert.equal(readSheet(filled,s),read);
  assert.equal(readSheet(filled.replaceAll('\r\n','\n'),s),read);
  assert.equal(readSheet(read.split('').join(' '),s),read);
  const lines=filled.split('\r\n');[lines[1],lines[2]]=[lines[2],lines[1]];
  assert.throws(()=>readSheet(lines.join('\n'),s),/不一致/);
  assert.throws(()=>readSheet('100?',s),/逐行/);
  assert.throws(()=>decodeSchedule(s,'1'),/读数/);
});

// Exhaustive reference for tiny arbitrary signatures, including coincident rows.
function brute(matrix,d){
  const m=matrix.tests,n=matrix.hypotheses.length,goals=[];
  for(let i=0;i<n;i++)for(let j=0;j<i;j++){
    const different=m.map(t=>Number(t.bits[i]!==t.bits[j]));
    if(different.some(Boolean))goals.push(different);
  }
  let best=Infinity;
  function walk(i,used,remaining){
    if(used>=best)return;
    if(remaining.every(x=>x<=0)){best=used;return;}
    if(i===m.length)return;
    for(let k=0;k<=d;k++)walk(i+1,used+k,remaining.map((v,j)=>v-k*goals[j][i]));
  }
  walk(0,0,goals.map(()=>d));return best;
}
test('F06 120 个小型矩阵逐个对照穷举，验证删冗余、分量拆分和重复测量',()=>{
  let seed=701;
  const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
  for(let i=0;i<120;i++){
    const n=2+Math.floor(rand()*6),m=1+Math.floor(rand()*6);
    const matrix={hypotheses:Array.from({length:n},(_,i)=>'h'+i),
      tests:Array.from({length:m},(_,j)=>({id:'t'+j,a:'a'+j,b:'b'+j,phase:0,
        bits:Array.from({length:n},()=>Number(rand()>.5)).join('')}))};
    for(const distance of [1,2,3]){
      const result=compileSchedule(matrix,{distance});
      assert.equal(result.total,brute(matrix,distance),JSON.stringify(matrix));
    }
  }
});
