import {checkReadings} from './rs485-joint.mjs';
import {check,named,positive,list} from './rs485-source.mjs';

export const meterScope='离线电阻模型。只计算完整、无其他并联路径的无源线对和 0–3 只同规格终端，允许同站重复。须隔离全部电源并确认已放电，排除收发器、偏置和保护器件影响。不能据此带电测阻、判别差分极性或证明通讯正常。';
const EPS=1e-9;
const finite=(n,cap,where)=>{
  check(Number.isFinite(n)&&n>=0&&n<=cap,where+' 须为 0–'+cap+' 的数值');
  return n;
};
const sum=(x,y)=>x===null?null:x+y;
const parallel=(a,b)=>a===null?b:b===null?a:(a*b)/(a+b);
const separate=(a,b)=>a.nominal===null||b.nominal===null?a.nominal!==b.nominal:
  a.hi+EPS<b.lo-EPS||b.hi+EPS<a.lo-EPS;
const accepts=(interval,x)=>interval.nominal===null?x==='open':x!=='open'&&x>=interval.lo-EPS&&x<=interval.hi+EPS;
const pop=x=>{let count=0;for(;x;x&=x-1)count++;return count;};

// Reduction from each end of a linear, unloaded two-wire line. The resistance
// from a tap to either adjacent tap includes BOTH conductors. The local shunt
// must be included only once, even when the observation point is internal.
export function lineOhms(loop,shunts){
  check(Array.isArray(loop)&&Array.isArray(shunts)&&shunts.length===loop.length+1&&shunts.length>=2,'检查每段线阻和跨线电阻的位置');
  for(const n of loop)positive(n,'干线段往返电阻');
  for(const n of shunts)if(n!==null)positive(n,'并联电阻',1e8);
  const right=shunts.slice(),result=[];
  for(let i=loop.length-1;i>=0;i--)right[i]=parallel(shunts[i],sum(right[i+1],loop[i]));
  let left=null;
  for(let i=0;i<shunts.length;i++){
    result.push(parallel(left,right[i]));
    if(i<loop.length)left=sum(parallel(left,shunts[i]),loop[i]);
  }
  return result;
}

function hypotheses(n,max){
  const states=[],counts=Array(n).fill(0);
  function more(start,left){
    states.push(counts.slice());
    if(!left)return;
    for(let k=start;k<n;k++){counts[k]++;more(k,left-1);counts[k]--;}
  }
  more(0,max);
  return states;
}
function predict(loop,counts,cfg){
  // Each series/parallel composition is monotone in every positive
  // resistance. Common low and high corners give exact marginal bounds.
  const calc=dir=>lineOhms(loop.map(r=>r*(1+dir*cfg.loopPct/100)),
    counts.map(q=>q?cfg.ohm*(1+dir*cfg.resistorPct/100)/q:null));
  const nominal=calc(0),low=calc(-1),high=calc(1);
  return nominal.map((v,i)=>v===null?{nominal:null,lo:null,hi:null}:
    {nominal:v,lo:Math.max(0,low[i]*(1-cfg.meterPct/100)-cfg.absoluteOhm),hi:high[i]*(1+cfg.meterPct/100)+cfg.absoluteOhm});
}

// Histogram the set of stations that separates each pair of interval
// signatures. A subset sum transform counts uncovered pairs for all possible
// measurement plans at once. Indistinguishable pairs are reported separately.
export function minimumTaps(stations,patterns,allow,anchor=null){
  const n=stations.length;
  check(n>0&&n<=12,'测点优化一次最多 12 站');
  const full=(1<<n)-1;
  let enabled=0;
  for(const k of allow){const i=stations.indexOf(k);check(i>=0,'测点不存在 '+k);enabled|=1<<i;}
  const hist=new Uint32Array(1<<n),examples=[];
  let pairs=0;
  for(let i=1;i<patterns.length;i++)for(let j=0;j<i;j++){
    const a=patterns[i],b=patterns[j];
    if(anchor!==null&&a.key!==anchor&&b.key!==anchor)continue;
    let mask=0;
    for(let k=0;k<n;k++)if((enabled>>k&1)&&separate(a.ranges[k],b.ranges[k]))mask|=1<<k;
    if(!mask&&examples.length<8)examples.push([a.key,b.key]);
    hist[mask]++;pairs++;
  }
  const ambiguous=hist[0];
  for(let i=0;i<n;i++)for(let s=0;s<=full;s++)if(s>>i&1)hist[s]+=hist[s^(1<<i)];
  let best=enabled,count=n+1,ties=0;
  const layers=Array.from({length:pop(enabled)+1},(_,spots)=>({spots,checked:0,covering:0}));
  for(let s=0;s<=full;s++){
    if(s&~enabled)continue;
    const k=pop(s);
    layers[k].checked++;
    if(hist[full^s]!==ambiguous)continue;
    layers[k].covering++;
    if(k===count)ties++;
    if(k<count){best=s;count=k;ties=1;}
  }
  return {pairs,ambiguous,distinguishable:pairs-ambiguous,examples,guaranteed:ambiguous===0,
    minimum:count,stations:stations.filter((_,i)=>best>>i&1),ties,layers};
}
function worstCase(patterns,index){
  const events=[];
  let open=0,depth=0,max=0;
  for(const p of patterns){
    const interval=p.ranges[index];
    if(interval.nominal===null){open++;continue;}
    events.push([interval.lo-EPS,1],[interval.hi+EPS,-1]);
  }
  events.sort((a,b)=>a[0]-b[0]||b[1]-a[1]);
  for(const [,dir] of events){depth+=dir;max=Math.max(max,depth);}
  return Math.max(open,max);
}

export function terminationSurvey(report,settings,readings={}){
  named(settings,['ohm','loopPct','resistorPct','meterPct','absoluteOhm','maxCount','access'],'测阻模型');
  const {topology,segments,terms,electrical}=report;
  const path=topology.path,n=path.length;
  check(topology.linear&&n>=2&&n<=12,'测阻推断限 2–12 站的线形主干');
  check(!report.issues.some(i=>['PORT_LEGS','GROUND_PIN','UNMAPPED','INCOMPLETE','NO_COMMON'].includes(i.code))&&
    electrical.status==='pass'&&segments.every(s=>s.polarity==='straight'&&s.rows.every(w=>w.compatible)),
    '请先修复单芯通断、正负极性和整机电气问题');
  check(terms.unknown===0,'存在未识别跨线元件，无法直接建立无源终端模型');
  const ohm=positive(settings.ohm,'待排查终端标称电阻 Ω',1e4);
  check(Math.abs(ohm-terms.impedanceOhm)<=terms.impedanceOhm*terms.tolerancePct/100+EPS,'所选电阻与主干目标阻抗不匹配');
  const maxCount=finite(settings.maxCount,3,'终端总数上限');
  check(Number.isInteger(maxCount)&&maxCount>=2,'终端总数上限须为 2 或 3');
  check(terms.known<=maxCount&&terms.rows.every(t=>t.known.every(x=>Math.abs(x.ohm-ohm)<EPS)),
    '现有终端数量或标称阻值不在所选模型内');
  const access=list(settings.access??path,1,n,'可测站点');
  check(new Set(access).size===access.length&&access.every(k=>path.includes(k)),'可测站点重复或无效');
  const cfg={ohm,maxCount,loopPct:finite(settings.loopPct,80,'往返线阻容差 %'),
    resistorPct:finite(settings.resistorPct,25,'终端阻值容差 %'),meterPct:finite(settings.meterPct,25,'读数相对误差 %'),
    absoluteOhm:finite(settings.absoluteOhm,100,'读数绝对误差 Ω'),access:access.slice()};
  const loop=topology.links.map(k=>positive(segments.find(s=>s.id===k).loopOhm,k+' 缺少往返线阻 Ω',1e4));
  const design=path.map(id=>terms.rows.find(t=>t.id===id).known.length).join(',');
  const target=path.map((_,i)=>Number(i===0||i===n-1)).join(',');
  const patterns=hypotheses(n,maxCount).map(counts=>({
    key:counts.join(','),counts,placements:counts.flatMap((n,i)=>Array(n).fill(path[i])),ranges:predict(loop,counts,cfg)
  }));
  const fixed=minimumTaps(path,patterns,access);
  const verifyEnds=minimumTaps(path,patterns,access,target);
  named(readings,access,'测量记录');
  const observed=Object.entries(readings);
  for(const [k,v] of observed)check(v==='open'||Number.isFinite(v)&&v>=0&&v<=1e8,k+' 请填非负电阻值，或用 open 表示已确认的开路');
  const marginal=patterns.filter(p=>observed.every(([k,v])=>accepts(p.ranges[path.indexOf(k)],v)));
  const joint=checkReadings(lineOhms,loop,path,marginal,cfg,observed);
  const possible=marginal.filter(p=>!joint.excluded.includes(p.key));
  const next=access.filter(id=>!Object.hasOwn(readings,id)).map(id=>({id,worstRemaining:worstCase(possible,path.indexOf(id))}))
    .sort((a,b)=>a.worstRemaining-b.worstRemaining||path.indexOf(a.id)-path.indexOf(b.id));
  const state=!possible.length?'inconsistent':possible.length===1?(joint.unresolved.length?'unresolved':'unique'):observed.length?'ambiguous':'unmeasured';
  return {format:'boardlink-termination-survey/1',scope:meterScope,path,loop,settings:cfg,patterns,target,design,fixed,verifyEnds,
    observed:{...readings},state,joint,candidates:possible.map(p=>p.key),
    remaining:possible.length>1&&next[0]?.worstRemaining<possible.length?next[0]:null};
}
