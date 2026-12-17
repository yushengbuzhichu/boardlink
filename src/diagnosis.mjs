import {normalizeSystem,inspectSystem,cablesOf} from './system.mjs';

/**
 * Passive continuity simulator. Physical cable contacts are separate vertices from
 * board pads, so releasing a connector really removes every mating edge there.
 * The algorithm uses no device power, analogue impedance or resistance threshold.
 */
const choose2=n=>n*(n-1)/2;
const groupBy=(items,fn)=>{
  const m=new Map();
  for(const x of items){const k=fn(x);if(!m.has(k))m.set(k,[]);m.get(k).push(x);}
  return [...m.values()];
};
const bitCount=n=>{let count=0;for(;n;n&=n-1)count++;return count;};
const tip=(c,side,n)=>c.id+'-'+side+'.'+n;
function model(input,hidden) {
  const s=normalizeSystem(input),r=inspectSystem(s);
  if(r.status!=='pass'||r.counts.connected!==r.counts.wires)throw new Error('诊断需要已通过且无缺芯的期望装配图');
  if(!Array.isArray(hidden)||hidden.some(id=>!s.boards.some(b=>b.id===id)))throw new Error('遮挡板卡不在当前系统中');
  const hypotheses=[{id:'OK',kind:'ok',title:'基准接线'}],ends=[],contacts=[],conductors=[];
  const pads=Object.keys(r.pins);
  if(r.counts.cables>4||r.counts.wires>32||pads.length>80)throw new Error('精确隔离规划上限为 4 条线束、32 芯及 80 个板端针脚');
  if(pads.some(p=>!r.pins[p].net))throw new Error('缺少板内网络，无法建立诊断模型');
  const nets=groupBy(pads,p=>r.pins[p].unit+'/'+r.pins[p].net);
  const visible=pads.filter(p=>!hidden.includes(r.pins[p].unit));
  for(const c of cablesOf(s)) {
    const ai=ends.length,bi=ai+1;
    ends.push({id:c.id+'-A',port:c.from},{id:c.id+'-B',port:c.to});
    const local=[];
    for(const w of c.wires) {
      const a=tip(c,'A',w.a),b=tip(c,'B',w.b),idx=conductors.length;
      contacts.push({id:a,pad:c.from+'.'+w.a,end:ai},{id:b,pad:c.to+'.'+w.b,end:bi});
      const core=c.id+':'+w.id;
      conductors.push({a,b,core});
      hypotheses.push({id:'open/'+core,kind:'open',title:core+' 断芯',i:idx});
      for(const prev of local) {
        const pair=conductors[prev].core+' ↔ '+core;
        for(const kind of ['swap','short'])hypotheses.push({id:kind+'/'+conductors[prev].core+'+'+core,
          kind,title:pair+(kind==='swap'?' 互换':' 桥接'),i:prev,j:idx});
      }
      local.push(idx);
    }
  }
  if(hypotheses.length>600)throw new Error('单故障假设超过 600 个，请拆分线束子系统');
  const all=[...pads,...contacts.map(c=>c.id)],index=new Map(all.map((x,i)=>[x,i]));
  if(index.size!==all.length)throw new Error('端点标识冲突，请核对线束编号');
  const staticLinks=nets.flatMap(ns=>ns.slice(1).map(p=>[index.get(ns[0]),index.get(p)]));
  // Fixed board-to-board contacts conduct in both phases. They are not
  // additional cable faults, detachable cable ends or free probe points.
  for(const {a,b} of r.contacts)staticLinks.push([index.get(a),index.get(b)]);
  const wireIndex=conductors.map(c=>[index.get(c.a),index.get(c.b)]);
  const mating=contacts.map(c=>[index.get(c.id),index.get(c.pad),1<<c.end]);
  function setup(mask) {
    const probes=[...visible,...contacts.filter(c=>mask&(1<<c.end)).map(c=>c.id)];
    const probeIds=probes.map(p=>index.get(p));
    const roots=hypotheses.map(h=>{
      const parent=Int16Array.from(all,(_,i)=>i);
      function find(x){while(parent[x]!==x){parent[x]=parent[parent[x]];x=parent[x];}return x;}
      function link(a,b){parent[find(a)]=find(b);}
      for(const [a,b] of staticLinks)link(a,b);
      for(const [a,b,bit] of mating)if(!(mask&bit))link(a,b);
      for(let n=0;n<wireIndex.length;n++){
        if(h.kind==='open'&&n===h.i)continue;
        const dest=h.kind==='swap'?(n===h.i?h.j:n===h.j?h.i:n):n;
        link(wireIndex[n][0],wireIndex[dest][1]);
      }
      if(h.kind==='short')link(wireIndex[h.i][0],wireIndex[h.j][0]);
      const labels=new Map();
      return Uint16Array.from(probeIds,k=>{
        const x=find(k);if(!labels.has(x))labels.set(x,labels.size);return labels.get(x);
      });
    });
    const signatures=roots.map(r=>String.fromCharCode(...r));
    return {mask,probes,roots,signatures,release:ends.filter((_,i)=>mask&(1<<i)).map(e=>e.id)};
  }
  return {hypotheses,setup,ends,visible,hidden};
}

function stats(groups) {
  const ambiguous=groups.filter(g=>g.length>1);
  return {classes:groups.length,singletons:groups.length-ambiguous.length,
    unresolvedPairs:ambiguous.reduce((n,g)=>n+choose2(g.length),0),
    worst:Math.max(...groups.map(g=>g.length)),ambiguous};
}

/** A partition is a lossless signature for all pairwise continuity readings.
 * Enumerate all allowed second setups; the intact reading remains available.
 * Objective: minimize unresolved pairs first, then the number of released ends.
 */
export function planIsolation(input,{hidden=[],forbidden=[],kinds=['open','swap','short']}={}) {
  const m=model(input,hidden),normal=m.setup(0);
  if(!Array.isArray(kinds)||!kinds.length||kinds.some(k=>!['open','swap','short'].includes(k)))throw new Error('故障类型无效');
  if(!Array.isArray(forbidden)||forbidden.some(id=>!m.ends.some(e=>e.id===id)))throw new Error('不可拆端子编号无效');
  const ids=m.hypotheses.map((_,i)=>i).filter(i=>i===0||kinds.includes(m.hypotheses[i].kind));
  const intact=stats(groupBy(ids,i=>normal.signatures[i]));
  const blocked=m.ends.reduce((n,e,i)=>forbidden.includes(e.id)?n|(1<<i):n,0);
  const all=[],levels=[];
  let best=null;
  for(let mask=0;mask<(1<<m.ends.length);mask++){
    if(mask&blocked)continue;
    const state=mask?m.setup(mask):normal, cost=bitCount(mask);
    const groups=groupBy(ids,i=>normal.signatures[i]+'|'+state.signatures[i]);
    const info=stats(groups);
    const entry={mask,cost,release:state.release,classes:info.classes,singletons:info.singletons,
      unresolvedPairs:info.unresolvedPairs,worst:info.worst};
    all.push(entry);
    if(!levels[cost])levels[cost]={cost,checked:0,minimumPairs:Infinity,full:0};
    const level=levels[cost];level.checked++;level.minimumPairs=Math.min(level.minimumPairs,info.unresolvedPairs);
    if(info.unresolvedPairs===0)level.full++;
    if(!best||entry.unresolvedPairs<best.unresolvedPairs||
       (entry.unresolvedPairs===best.unresolvedPairs&&cost<best.cost))best=entry;
  }
  const bestState=m.setup(best.mask);
  const selected=stats(groupBy(ids,i=>normal.signatures[i]+'|'+bestState.signatures[i]));
  const alts=all.filter(x=>x.cost===best.cost&&x.unresolvedPairs===best.unresolvedPairs);
  const names=groups=>groups.map(g=>g.map(i=>m.hypotheses[i].id));
  const describe=info=>({...info,ambiguous:names(info.ambiguous)});
  const result={model:'passive-single-fault/1',hidden:m.hidden,forbidden,kinds,reference:'OK',
    hypotheses:ids.map(i=>m.hypotheses[i]),probeCount:normal.probes.length,possiblePairs:choose2(normal.probes.length),
    ends:m.ends,intact:describe(intact),isolated:describe(selected),best,alternatives:alts,levels,enumerated:all.length,
    evidence:all,normalProbes:normal.probes,isolatedProbes:bestState.probes};
  return result;
}

function diagnosticMatrix(input,options={}) {
  const m=model(input,options.hidden??[]);
  const selected=options.release??[];
  if(!Array.isArray(selected)||selected.some(k=>!m.ends.some(e=>e.id===k)))throw new Error('探测方案引用未知插头');
  const mask=m.ends.reduce((a,e,i)=>selected.includes(e.id)?a|(1<<i):a,0);
  const setups=[m.setup(0)];
  if(mask)setups.push(m.setup(mask));
  const types=options.kinds??['open','swap','short'];
  const ids=m.hypotheses.map((_,i)=>i).filter(i=>i===0||types.includes(m.hypotheses[i].kind));
  const tests=[],byTest=new Map();
  for(const [phase,setup] of setups.entries()){
    const {probes,roots}=setup;
    for(let a=0;a<probes.length;a++)for(let b=a+1;b<probes.length;b++){
      const bits=Uint8Array.from(roots,r=>Number(r[a]===r[b]));
      const id=phase+'|'+probes[a]+'|'+probes[b];
      const row={id,a:probes[a],b:probes[b],phase,bits};
      byTest.set(id,row);
      if(ids.some(i=>bits[i]!==bits[ids[0]]))tests.push(row);
    }
  }
  return {m,ids,tests,byTest,setups};
}

function nextTest(ctx,remaining,phase) {
  let winner=null,score=-1;
  for(const t of ctx.tests){
    if(t.phase!==phase)continue;
    let yes=0;
    for(const id of remaining)yes+=t.bits[id];
    const quality=Math.min(yes,remaining.length-yes);
    if(quality>0 && quality>score){
      score=quality;winner={id:t.id,a:t.a,b:t.b,phase,yes,no:remaining.length-yes};
    }
  }
  return winner;
}

function diagnose(ctx,readings) {
  if(!Array.isArray(readings)||readings.length>600)throw new Error('测量记录应为数组，最多 600 项');
  let remaining=ctx.ids,phase=0;
  const observations=[];
  for(const r of readings){
    const test=ctx.byTest.get(r?.id);
    if(!test||typeof r.connected!=='boolean')throw new Error('测点或测量值不合法');
    phase=Math.max(phase,test.phase);
    const expected=Number(r.connected);
    remaining=remaining.filter(i=>test.bits[i]===expected);
    observations.push({test,expected});
  }
  const names=ids=>ids.map(id=>ctx.m.hypotheses[id]);
  const nearest=[];
  if(!remaining.length){
    let min=Infinity;
    for(const i of ctx.ids){
      const misses=observations.flatMap(({test,expected},n)=>test.bits[i]===expected?[]:[n+1]);
      if(misses.length<min){min=misses.length;nearest.length=0;}
      if(misses.length===min)nearest.push({hypothesis:ctx.m.hypotheses[i],recheck:misses});
    }
  }
  const next=nextTest(ctx,remaining,phase)??(phase===0?nextTest(ctx,remaining,1):null);
  return {remaining:names(remaining),next,nearest,phase,steps:readings.length,
    status:!remaining.length?'contradiction':remaining.length===1?'identified':next?'continue':'ambiguous'};
}

/** Build a reusable local session. identify() and simulate() are separate, so
 * replaying a hidden fault does not leak the answer into the test selector. */
export function diagnosticSession(input,options={}) {
  const ctx=diagnosticMatrix(input,options);
  const identify=readings=>diagnose(ctx,readings);
  const simulate=(testId,hypothesisId)=>{
    const i=ctx.m.hypotheses.findIndex(h=>h.id===hypothesisId);
    if(!ctx.ids.includes(i)||!ctx.byTest.has(testId))throw new Error('测点或故障假设不存在');
    return Boolean(ctx.byTest.get(testId).bits[i]);
  };
  function replay(id){
    const readings=[];let r=identify(readings);
    while(r.next){
      const {id:testId,phase,a,b}=r.next;
      readings.push({id:testId,phase,a,b,connected:simulate(testId,id)});
      r=identify(readings);
    }
    return {id,status:r.status,steps:readings.length,readings,remaining:r.remaining.map(h=>h.id)};
  }
  function verify(){
    const runs=ctx.ids.map(i=>replay(ctx.m.hypotheses[i].id));
    const correct=runs.filter(r=>r.remaining.length===1&&r.remaining[0]===r.id).length;
    const excluded=runs.filter(r=>!r.remaining.includes(r.id)).length;
    const counts=runs.map(r=>r.steps).sort((a,b)=>a-b);
    return {runs:runs.length,correct,excluded,ambiguous:runs.length-correct-excluded,
      worst:counts.at(-1),median:counts[Math.floor(counts.length/2)],
      mean:Number((counts.reduce((s,n)=>s+n,0)/counts.length).toFixed(2)),details:runs.map(r=>({id:r.id,steps:r.steps,status:r.status,remaining:r.remaining}))};
  }
  function matrix(){
    const seen=new Set(),tests=[];
    for(const t of ctx.tests) {
      const bits=ctx.ids.map(i=>t.bits[i]).join('');
      const split=bits[0]==='0'?bits:bits.replace(/[01]/g,c=>c==='0'?'1':'0');
      if(seen.has(split))continue;
      seen.add(split);
      tests.push({id:t.id,phase:t.phase,a:t.a,b:t.b,bits});
    }
    return {hypotheses:ctx.ids.map(i=>ctx.m.hypotheses[i].id),tests};
  }
  return {identify,simulate,replay,verify,matrix};
}
