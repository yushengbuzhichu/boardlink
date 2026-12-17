import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {rigLibrary} from '../src/library.mjs';
import {assembleRig} from '../src/rig.mjs';
import {isolationOracle} from './verify-isolation.mjs';
import {diagnosticSession,planIsolation} from '../src/diagnosis.mjs';
import {compileSchedule,decodeSchedule,sheetCSV} from '../src/schedule.mjs';

/** Expand the oracle's packed triangular array directly into physical probes. */
export function truthRows({release,points,scenarios,vectors}){
  const data=vectors.map(v=>Buffer.from(v,'base64'));
  const rows=[],phase=Number(release.length>0);
  for(let i=0,bit=0;i<points.length;i++)for(let j=0;j<i;j++,bit++){
    const bits=data.map(d=>(d[bit>>3]>>(bit&7))&1).join('');
    rows.push({a:points[j],b:points[i],phase,bits});
  }
  return {release,hypotheses:scenarios,tests:rows};
}
export function compareFixed(plan,oracle){
  const key=(t)=>t.phase+'|'+[t.a,t.b].sort().join('|');
  const truth=new Map(oracle.tests.map(t=>[key(t),t]));
  const order=plan.hypotheses.map(id=>oracle.hypotheses.indexOf(id));
  assert.ok(order.every(i=>i>=0));
  for(const test of plan.tests){
    const row=truth.get(key(test));assert.ok(row,'未找到测点 '+key(test));
    assert.equal(test.bits,order.map(i=>row.bits[i]).join(''));
  }
  const codes=oracle.hypotheses.map((_,i)=>plan.tests.map(t=>truth.get(key(t)).bits[i]).join(''));
  let minimum=Infinity,checked=0;
  for(let i=0;i<codes.length;i++)for(let j=0;j<i;j++){
    let delta=0;
    for(let k=0;k<codes[i].length;k++)if(codes[i][k]!==codes[j][k])delta++;
    minimum=Math.min(delta,minimum);checked++;
  }
  assert.equal(minimum,plan.distance);
  return {checked,minimum,readings:plan.total};
}
export function invertOnce(plan){
  let cases=0,recheck=0;
  for(let i=0;i<plan.signatures.length;i++){
    const code=plan.signatures[i];
    for(let j=0;j<code.length;j++){
      const noisy=code.slice(0,j)+(code[j]==='0'?'1':'0')+code.slice(j+1);
      const r=decodeSchedule(plan,noisy);
      if(plan.distance===2)assert.equal(r.status,'contradiction');
      if(plan.distance===3){
        assert.equal(r.status,'identified');
        assert.equal(r.candidates[0].id,plan.hypotheses[i]);
        assert.deepEqual(r.candidates[0].recheck,[j+1]);recheck++;
      }
      cases++;
    }
  }
  return {cases,recheck};
}
async function main(){
  const sys=assembleRig(rigLibrary(),'v1'),hidden=['HUB'],p=planIsolation(sys,{hidden});
  const out=resolve(process.argv[2]??'reports/schedule-'+Date.now());
  await mkdir(out,{recursive:true});
  const save=(file,raw)=>writeFile(join(out,file),typeof raw==='string'?raw:JSON.stringify(raw,null,2)+'\n',{flag:'wx'});
  const wanted=new Set([...p.alternatives.map(a=>a.release.join(',')),'']),oracle=new Map();
  isolationOracle(sys,hidden,x=>{if(wanted.has(x.release.join(',')))oracle.set(x.release.join(','),truthRows(x));});
  const full=[],stats=[];
  for(const alt of p.alternatives){
    const raw=oracle.get(alt.release.join(','));
    const truth={...raw,tests:[...oracle.get('').tests,...raw.tests],expected:{}};
    full.push(truth);
    const matrix=diagnosticSession(sys,{hidden,release:alt.release}).matrix();
    for(const distance of [1,2,3,5]){
      const plan=compileSchedule(matrix,{distance});
      const checked=compareFixed(plan,truth);
      truth.expected[distance]=plan.total;
      const runs=distance===2||distance===3?invertOnce(plan):undefined;
      stats.push({mask:alt.mask,release:alt.release,distance,...checked,phaseCounts:plan.phaseCounts,
        distinct:plan.distinct,physicalPairs:truth.tests.length,minimumComponents:plan.proof.components.length,
        cuts:matrix.tests.length,essentialRows:plan.proof.essentialRows,inverted:runs});
      console.log('配置 '+alt.mask+' · 目标距离 '+distance+' · '+plan.total+' 次测量 · BFS 复核 '+checked.checked+' 对'+(runs?' · 单读数翻转 '+runs.cases+' 次':''));
      if(alt.mask===p.best.mask){
        await save('distance-'+distance+'.csv',sheetCSV(plan));
        await save('distance-'+distance+'.json',plan);
      }
    }
  }
  await save('oracle-matrix.json',full);
  await save('independent.json',{method:'independent graph traversal + all-pair separations + one-bit injection',stats});
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
