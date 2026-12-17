import {inspectSystem,normalizeSystem,cablesOf} from './system.mjs';

function swapCopy(base,hIdx,i,j) {
  const s=structuredClone(base),w=s.harnesses[hIdx].wires;
  if (j===null)w[i].b=null;
  else [w[i].b,w[j].b]=[w[j].b,w[i].b];
  return s;
}
function partition(graph) {
  return graph.networks.map(g=>JSON.stringify(g.pins.slice().sort())).sort().join('|');
}

/** Single-fault mutation campaign, with an electrical-connectivity equivalence check.
 * A passed test with a different partition is explicitly reported for human review.
 */
export function campaign(data) {
  const base=normalizeSystem(data),ref=inspectSystem(base);
  if(ref.status!=='pass'||ref.counts.wires!==ref.counts.connected)throw new Error('故障注入需要已通过且无缺芯的基准');
  const count=cablesOf(base).reduce((n,h)=>n+h.wires.length*(h.wires.length+1)/2,0);
  if(count>2500||Object.keys(ref.pins).length>512)throw new Error('本地批测上限为 2500 组变体、512 针，请按子系统拆分');
  const original=partition(ref),cases=[];
  for (let k=0;k<base.harnesses.length;k++) {
    if(base.harnesses[k].kind==='mating')continue;
    const {id,wires}=base.harnesses[k];
    function simulate(i,j) {
      const updated=swapCopy(base,k,i,j),result=inspectSystem(updated);
      const topologySame=original===partition(result);
      const mandatoryOpen=j===null && (
        ref.pins[base.harnesses[k].from+'.'+wires[i].a].required===true ||
        ref.pins[base.harnesses[k].to+'.'+wires[i].b].required===true);
      const equivalent=topologySame && !mandatoryOpen;
      const mode=j===null?'open':'swap';
      const pins=[wires[i].id,...(j===null?[]:[wires[j].id])];
      cases.push({id:id+'-'+mode+'-'+pins.join('-'),harness:id,mode,cores:pins,
        topologySame,mandatoryOpen,equivalent,status:result.status,codes:[...new Set(result.findings.map(f=>f.code))],
        impact:result.findings.reduce((max,f)=>Math.max(max,f.boards.length),0),
        review:equivalent ? result.status!=='pass' : result.status!=='conflict'});
    }
    for(let i=0;i<wires.length;i++){
      simulate(i,null);
      for(let j=i+1;j<wires.length;j++)simulate(i,j);
    }
  }
  return {total:cases.length,opens:cases.filter(c=>c.mode==='open').length,swaps:cases.filter(c=>c.mode==='swap').length,
    conflicts:cases.filter(c=>c.status==='conflict').length,pending:cases.filter(c=>c.status==='pending').length,
    equivalent:cases.filter(c=>c.equivalent).length,unchangedTopology:cases.filter(c=>c.topologySame).length,
    review:cases.filter(c=>c.review).length,cases};
}
export function reproduceMutation(data,item) {
  const s=normalizeSystem(data);
  const k=s.harnesses.findIndex(h=>h.id===item.harness);
  if (k<0||s.harnesses[k].kind==='mating') throw new Error('基准中没有这条线束');
  const indexes=item.cores.map(n=>s.harnesses[k].wires.findIndex(w=>w.id===n));
  if(!['open','swap'].includes(item.mode)||indexes.length!==(item.mode==='open'?1:2)||indexes.some(i=>i<0))throw new Error('变体参数不正确');
  return swapCopy(s,k,indexes[0],indexes[1]??null);
}
