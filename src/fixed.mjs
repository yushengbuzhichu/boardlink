import {planIsolation,diagnosticSession} from './diagnosis.mjs';
import {compileSchedule} from './schedule.mjs';

/**
 * Lexicographic objectives:
 * 1. least unresolved pairs, 2. least released ends, 3. least observations.
 * Do not quietly report global optimality after sampling only some ties.
 */
export function fixedPlan(system,{hidden=[],forbidden=[],kinds=['open','swap','short'],intactOnly=false,distance=1}={}){
  const p=planIsolation(system,{hidden,forbidden,kinds});
  const configurations=intactOnly?p.evidence.filter(e=>!e.mask):p.alternatives;
  if(configurations.length>32)throw Error('等成本配置超过 32 组，请增加可接触限制后再计算精确固定表。');
  let winner;
  const alternatives=[];
  for(const c of configurations){
    const matrix=diagnosticSession(system,{hidden,release:c.release,kinds}).matrix();
    const s=compileSchedule(matrix,{distance});
    if(s.classes!==c.classes||s.unresolvedPairs!==c.unresolvedPairs)throw Error('固定表与隔离配置的可区分结果不一致');
    const entry={mask:c.mask,release:c.release,tests:s.total,distinct:s.distinct,phaseCounts:s.phaseCounts};
    alternatives.push(entry);
    if(!winner||winner.total>s.total)winner={...s,release:c.release,mask:c.mask};
  }
  return {...winner,alternatives,hidden,forbidden,kinds,intactOnly,enumerated:p.enumerated,
    hypothesesInfo:p.hypotheses.map(({id,kind,title})=>({id,kind,title})),
    objective:'min-ambiguous-pairs / min-released-ends / min-fixed-readings'};
}
