/** DC network kernel. Vectors of load currents are independent in [0,Imax].
 * Resistance in mΩ, currents in mA, internal potentials in µV.
 * Pin contraction, contact choices and voltage limits belong to the caller. */
const need=(ok,s)=>{if(!ok)throw Error(s);};
const validKey=k=>typeof k==='string'&&k.length>0;
function unique(items,title){
  const keys=new Set();
  for(const v of items){
    need(validKey(v?.id)&&!keys.has(v.id),title+'名称为空或重复');
    keys.add(v.id);
  }
}

// Choose one arbitrary zero per connected component. Only differences
// inside one component are observable. Never ground an open return for it.
function network(edges,loads,probes){
  const nodes=new Map(),adj=[];
  const node=id=>{
    need(validKey(id),'直流模型缺少电气节点');
    if(!nodes.has(id)){nodes.set(id,nodes.size);adj.push([]);}
    return nodes.get(id);
  };
  const wires=edges.map(e=>{
    const x=node(e.from),y=node(e.to);
    need(Number.isFinite(e.mohm)&&e.mohm>0,'支路电阻必须为正数');
    adj[x].push(y);adj[y].push(x);
    return {...e,x,y};
  });
  const taps=loads.map(l=>{
    need(Number.isFinite(l.ma)&&l.ma>=0,'负载电流必须是非负数');
    return {id:l.id,ma:l.ma,s:node(l.source),p:node(l.positive),n:node(l.negative),r:node(l.ref)};
  });
  const sense=probes.map(p=>({id:p.id,x:node(p.from),y:node(p.to)}));
  const island=new Array(adj.length),groups=[];
  for(let i=0;i<adj.length;i++)if(island[i]===undefined){
    const q=[i],id=groups.length;island[i]=id;
    for(let j=0;j<q.length;j++)for(const v of adj[q[j]])if(island[v]===undefined){
      q.push(v);island[v]=id;
    }
    need(q.length<=256,'单个供电或回流网络最多支持 256 个板内节点');
    groups.push(q);
  }
  const open=taps.filter(t=>island[t.s]!==island[t.p]||island[t.r]!==island[t.n])
    .map(t=>({id:t.id,positive:island[t.s]!==island[t.p],negative:island[t.r]!==island[t.n]}));
  for(const t of taps)need(island[t.s]!==island[t.r]&&island[t.p]!==island[t.n],'正向供电与回流网络不可短接');
  for(const p of sense)p.connected=island[p.x]===island[p.y];
  return {size:adj.length,wires,taps,sense,groups,island,open};
}

// Cholesky of the grounded conductance matrix. Reuse the factor for
// every load contribution and for a separate simultaneous-load solve.
function factor(group,edges){
  const n=group.length-1;
  const ix=new Map(group.map((v,i)=>[v,i-1]));
  const L=Array.from({length:n},()=>new Float64Array(n));
  for(const e of edges){
    if(e.x===e.y)continue;
    const i=ix.get(e.x),j=ix.get(e.y),g=1/e.mohm;
    if(i>=0)L[i][i]+=g;
    if(j>=0)L[j][j]+=g;
    if(i>=0&&j>=0)L[Math.max(i,j)][Math.min(i,j)]-=g;
  }
  for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
    let d=L[i][j];
    for(let k=0;k<j;k++)d-=L[i][k]*L[j][k];
    if(i===j){
      need(d>0&&Number.isFinite(d),'电导矩阵无法可靠求解，请核对电阻范围');
      L[i][j]=Math.sqrt(d);
    }else L[i][j]=d/L[j][j];
  }
  const b=new Float64Array(n);
  return (currents,potential)=>{
    for(let i=0;i<n;i++){
      let v=currents[group[i+1]];
      for(let j=0;j<i;j++)v-=L[i][j]*b[j];
      b[i]=v/L[i][i];
    }
    for(let i=n-1;i>=0;i--){
      let v=b[i];
      for(let j=i+1;j<n;j++)v-=L[j][i]*b[j];
      b[i]=v/L[i][i];potential[group[i+1]]=b[i];
    }
  };
}

const range=()=>({min:0,max:0});
const extend=(r,x)=>{r.min+=Math.min(0,x);r.max+=Math.max(0,x);};
const span=r=>Math.max(-r.min,r.max);
const within=(a,b)=>Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(a),Math.abs(b));

export function solveDC(edges,loads,probes=[]){
  need(Array.isArray(edges)&&Array.isArray(loads)&&Array.isArray(probes),'直流模型需要支路、负载和测点列表');
  need(loads.length>0&&loads.length<=128&&edges.length<=2048&&probes.length<=512,'直流模型支持 1–128 个负载、至多 2048 条支路和 512 组测点');
  unique(edges,'支路');unique(loads,'负载');unique(probes,'测点');
  const {size,wires,taps,sense,groups,island,open}=network(edges,loads,probes);
  if(open.length)return {state:'open',open};
  const partitions=groups.map(()=>[]);
  for(const w of wires)partitions[island[w.x]].push(w);
  const factors=groups.map((v,i)=>factor(v,partitions[i]));
  let maxResidualMa=0,maxImbalanceMw=0;
  function solve(active){
    const inj=new Float64Array(size),u=new Float64Array(size);
    for(const {s,p,n,r,ma} of active){
      inj[s]+=ma;inj[p]-=ma;inj[n]+=ma;inj[r]-=ma;
    }
    for(const fn of factors)fn(inj,u);
    const residual=inj.slice();
    const through=new Float64Array(wires.length);
    let dissipated=0,delivered=0;
    for(const [i,w] of wires.entries()){
      const ma=(u[w.x]-u[w.y])/w.mohm;
      residual[w.x]-=ma;residual[w.y]+=ma;
      through[i]=ma;dissipated+=ma*ma*w.mohm/1e6;
    }
    for(const [i,j] of inj.entries()){
      delivered+=j*u[i]/1e6;
      maxResidualMa=Math.max(maxResidualMa,Math.abs(residual[i]));
    }
    maxImbalanceMw=Math.max(maxImbalanceMw,Math.abs(delivered-dissipated));
    need(maxResidualMa<=1e-6&&within(delivered,dissipated),'节点电流或功率守恒复核未通过，请核对阻值与量级');
    return {u,through,dissipated};
  }
  const full=solve(taps);
  const branches=wires.map((w,i)=>({id:w.id,ma:full.through[i],mv:(full.u[w.x]-full.u[w.y])/1000,
    lossMw:full.through[i]**2*w.mohm/1e6,current:range()}));
  const results=taps.map(t=>({id:t.id,ma:t.ma,
    positiveMv:(full.u[t.s]-full.u[t.p])/1000,returnMv:(full.u[t.n]-full.u[t.r])/1000,
    drop:range(),contributions:[]}));
  const observed=sense.map(p=>p.connected?{id:p.id,connected:true,mv:(full.u[p.x]-full.u[p.y])/1000,offset:range()}:
    {id:p.id,connected:false});
  // A linear functional over a box attains both extrema at corners. The
  // positive and return terms of one load always switch on TOGETHER.
  for(const source of taps){
    const {u,through}=solve([source]);
    for(const [i,branch] of branches.entries())extend(branch.current,through[i]);
    for(const [i,t] of taps.entries()){
      const mv=((u[t.s]-u[t.p])+(u[t.n]-u[t.r]))/1000;
      extend(results[i].drop,mv);results[i].contributions.push({id:source.id,mv});
    }
    for(const [i,p] of sense.entries())if(p.connected)extend(observed[i].offset,(u[p.x]-u[p.y])/1000);
  }
  for(const row of results){
    row.dropMv=row.positiveMv+row.returnMv;
    need(within(row.dropMv,row.drop.min+row.drop.max),'回路压降叠加复核失败');
  }
  for(const b of branches){
    b.peakMa=span(b.current);
    need(within(b.ma,b.current.min+b.current.max),'支路电流叠加复核失败');
  }
  for(const p of observed)if(p.connected)need(within(p.mv,p.offset.min+p.offset.max),'测点压差叠加复核失败');
  return {state:'solved',loads:results,branches,probes:observed,lossMw:full.dissipated,
    audit:{nodes:size,islands:groups.length,solves:1+taps.length,maxResidualMa,maxImbalanceMw}};
}
