import test from 'node:test';
import assert from 'node:assert/strict';
import {assembleRig} from '../src/rig.mjs';
import {rigLibrary} from '../src/library.mjs';
import {planIsolation,diagnosticSession} from '../src/diagnosis.mjs';
import {isolationOracle} from '../scripts/verify-isolation.mjs';
const s=assembleRig(rigLibrary(),'v1'),hidden=['HUB'];
const p=planIsolation(s,{hidden});
const d=diagnosticSession(s,{hidden,release:p.best.release});

test('D01 遮挡转接板时全体 171 对测点也无法区分 5 种回地状态',()=>{
  assert.deepEqual([p.hypotheses.length,p.probeCount,p.possiblePairs,p.intact.classes,p.intact.singletons],[126,19,171,78,46]);
  const group=p.intact.ambiguous.find(g=>g.includes('OK'));
  assert.deepEqual(group.slice().sort(),['OK','open/H2:2','open/H2:6','short/H2:2+H2:6','swap/H2:2+H2:6']);
  assert.equal(diagnosticSession(s,{hidden}).replay('OK').status,'ambiguous');
});
test('D02 独立 BFS 逐测点对复核全部 64 个状态并提供歧义见证',()=>{
  const q=isolationOracle(s,hidden);
  assert.deepEqual(q.scenarios.slice().sort(),p.hypotheses.map(h=>h.id).sort());
  assert.equal(q.rows.length,p.enumerated);
  for(const row of q.rows) {
    const other=p.evidence.find(t=>t.mask===row.mask);
    assert.equal(other.classes,row.classes);
    assert.equal(other.unresolvedPairs,row.unresolvedPairs);
    if(row.cost<3)assert.equal(row.witness.length,2);
  }
  assert.deepEqual(p.levels.map(l=>l.minimumPairs),[82,23,7,0,0,0,0]);
  assert.deepEqual(p.alternatives.map(a=>a.mask),[14,28]);
  assert.equal(p.best.cost,3);
});
test('D03 自适应盲测重放 126 种假设，无遗漏且不回退接入阶段',()=>{
  const result=d.verify();
  assert.equal(result.runs,126);assert.equal(result.correct,126);assert.equal(result.excluded,0);
  assert.equal(result.worst,40);
  const x=d.replay('open/H2:6');
  assert.ok(x.readings.some(r=>r.phase===1));
  assert.deepEqual(x.readings.map(t=>t.phase),x.readings.map(t=>t.phase).sort());
});
test('D04 禁止拔转接板时不得虚构唯一解',()=>{
  const q=planIsolation(s,{hidden,forbidden:['H1-B','H2-A','H3-A']});
  assert.equal(q.enumerated,8);assert.equal(q.best.unresolvedPairs,45);
  assert.equal(q.best.classes,88);assert.equal(q.isolated.worst,4);
});
test('D05 互相矛盾的读数返回复测序号',()=>{
  const {id}=d.identify([]).next;
  const result=d.identify([{id,connected:false},{id,connected:true}]);
  assert.equal(result.status,'contradiction');
  assert.ok(result.nearest.every(v=>v.recheck.length===1));
  assert.throws(()=>d.identify([{id:'no',connected:true}]),/不合法/);
});
