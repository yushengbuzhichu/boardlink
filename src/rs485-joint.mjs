// A set of marginal ranges can accept mutually impossible observations.
// Retain ONE common choice of cable and shunt resistances for all probes.
// The search produces either a numerical witness, an interval exclusion,
// or an explicit "unresolved" result. A budget limit is never a rejection.

const EPS=1e-9;
const mix=(x,y,t=.5)=>x.map((v,i)=>v+t*(y[i]-v));

export function jointFit(calc,loop,pattern,cfg,observed,limit=256){
  const {counts,key}=pattern;
  if(!counts.some(Boolean))return {key,status:'witness',boxes:0,loop:loop.slice(),shunts:counts.map(()=>null),
    predicted:counts.map(()=>null)};
  const n=loop.length;
  const values=loop.concat(counts.filter(Boolean).map(q=>cfg.ohm/q));
  const delta=values.map((v,i)=>v*(i<n?cfg.loopPct:cfg.resistorPct)/100);
  const lo=values.map((v,i)=>v-delta[i]),hi=values.map((v,i)=>v+delta[i]);
  const shunts=x=>{let k=n;return counts.map(q=>q?x[k++]:null);};
  const evaluate=x=>calc(x.slice(0,n),shunts(x));
  const r=cfg.meterPct/100;
  const low=(p,k)=>p[k]*(1-r)-cfg.absoluteOhm-EPS;
  const high=(p,k)=>p[k]*(1+r)+cfg.absoluteOhm+EPS;
  const small=p=>observed.some(([k,v])=>high(p,k)<v);
  const large=p=>observed.some(([k,v])=>low(p,k)>v);
  const accepts=p=>!small(p)&&!large(p);
  let boxes=0;
  const found=(x,p)=>({key,status:'witness',boxes,loop:x.slice(0,n),shunts:shunts(x),predicted:p});
  const centre=evaluate(values);
  if(accepts(centre))return found(values,centre);
  // A scalar sweep along the diagonal often finds a witness in just a few
  // steps. For a single tap continuity and monotonicity suffice.
  let a=lo,b=hi;
  for(const x of [lo,hi]){
    const p=evaluate(x);
    if(accepts(p))return found(x,p);
  }
  for(let k=0;k<56;k++){
    const x=mix(a,b),p=evaluate(x);
    if(accepts(p))return found(x,p);
    const under=small(p),over=large(p);
    if(under&&over)break;
    if(under)a=x;else b=x;
  }
  // Every apparent resistance increases monotonically with every branch
  // resistance. A box can be discarded only if an entire probe range misses.
  // Select the coordinate with the largest normalized range contribution.
  const queue=[[lo,hi]];
  let stuck=false;
  for(let q=0;q<queue.length;q++){
    if(boxes>=limit)return {key,status:'unresolved',boxes};
    boxes++;
    const [l,h]=queue[q],pl=evaluate(l),ph=evaluate(h);
    if(large(pl)||small(ph))continue;
    for(const [x,p] of [[l,pl],[h,ph]])if(accepts(p))return found(x,p);
    const x=mix(l,h),p=evaluate(x);
    if(accepts(p))return found(x,p);
    let best=-1,score=-1;
    for(let j=0;j<x.length;j++){
      if(x[j]===l[j]||x[j]===h[j])continue;
      const u=l.slice();u[j]=h[j];
      const z=evaluate(u);
      if(accepts(z))return found(u,z);
      const weight=observed.reduce((s,[k])=>s+(z[k]-pl[k])/(ph[k]-pl[k]+EPS),0);
      if(weight>score){best=j;score=weight;}
    }
    if(best<0){stuck=true;continue;}
    const left=h.slice(),right=l.slice();
    left[best]=right[best]=x[best];queue.push([l,left],[right,h]);
  }
  return {key,status:stuck?'unresolved':'excluded',boxes};
}

export function checkReadings(calc,loop,path,marginal,cfg,observed){
  const entries=observed.map(([id,v])=>[path.indexOf(id),v]);
  const tests=[],budget=12000;
  let boxes=0;
  if(entries.length)for(const p of marginal){
    const x=jointFit(calc,loop,p,cfg,entries,Math.min(384,budget-boxes));
    tests.push(x);boxes+=x.boxes;
  }
  return {marginalCount:marginal.length,boxes,budget,tests,
    excluded:tests.filter(t=>t.status==='excluded').map(t=>t.key),
    unresolved:tests.filter(t=>t.status==='unresolved').map(t=>t.key)};
}
