import {connectionGraph} from './system.mjs';

const requireState=(ok,msg)=>{if(!ok)throw Error(msg);};
const ids=edges=>edges.map(e=>e.id);
const unique=a=>[...new Set(a)];
const byName=(a,b)=>a<b?-1:a>b?1:0;
export const resilienceScope='仅评估所选两点的拓扑连通。板内同网与固定插合视为完好，锁定芯也可能断开。路径可共用板卡、插头、同束护套和板内铜箔。未证明载流、压降或整机容错。';

// Collapse only permanently connected vertices. Parallel wires keep separate
// identities, even when both of their endpoints share the same local nets.
function contract(g){
  const node=new Map(),adj=[];
  for(const v of g.adj.keys()){
    if(node.has(v))continue;
    const n=adj.length,q=[v];node.set(v,n);adj.push([]);
    for(let k=0;k<q.length;k++)for(const e of g.adj.get(q[k])){
      if(e.type==='wire'||node.has(e.to))continue;
      node.set(e.to,n);q.push(e.to);
    }
  }
  const edges=[];
  for(const w of g.wires){
    if(w.b===null)continue;
    const x=node.get(w.a),y=node.get(w.b);
    if(x===y)continue;
    const edge={...w,x,y,flow:0};
    edges.push(edge);
    adj[x].push({to:y,edge,sign:1});adj[y].push({to:x,edge,sign:-1});
  }
  return {node,adj,edges};
}

// Use the original pin graph, not the residual network, for every outage.
// A replay also checks that the electrical pin endpoints really exist.
function replayer(g,from,to){
  const cable=new Map(g.wires.map(w=>[w.id,w.cable]));
  return (cores=new Set(),bundles=new Set(),only=null)=>{
    const seen=new Set([from]),q=[from];
    for(let i=0;i<q.length;i++)for(const e of g.adj.get(q[i])){
      if(seen.has(e.to)||e.type==='wire'&&(cores.has(e.tag)||bundles.has(cable.get(e.tag))||only&&!only.has(e.tag)))continue;
      if(e.to===to)return true;
      q.push(e.to);seen.add(e.to);
    }
    return false;
  };
}
function search(adj,s,t,allow){
  const q=[s],prev=new Map([[s,null]]);
  for(let i=0;i<q.length;i++)for(const a of adj[q[i]]){
    if(prev.has(a.to)||!allow(a))continue;
    prev.set(a.to,{a,parent:q[i]});
    if(a.to===t){
      const path=[];
      for(let x=t;x!==s;){const p=prev.get(x);path.push(p.a);x=p.parent;}
      return {path:path.reverse()};
    }
    q.push(a.to);
  }
  return {seen:prev};
}

// One physical wire, capacity one shared across both directions. A residual
// traversal may cancel a previous route. Decompose the final integral flow,
// never report the augmenting paths themselves as disjoint witnesses.
function coreCut({adj,edges},s,t){
  let count=0,reachable;
  while(true){
    const r=search(adj,s,t,a=>a.edge.flow*a.sign<1);
    if(!r.path){reachable=r.seen;break;}
    for(const a of r.path)a.edge.flow+=a.sign;
    count++;
  }
  const cut=edges.filter(e=>reachable.has(e.x)!==reachable.has(e.y));
  requireState(cut.length===count,'最小断芯集与独立路径数不一致');
  const paths=[];
  for(let k=0;k<count;k++){
    const {path}=search(adj,s,t,a=>a.edge.flow===a.sign);
    requireState(path?.length,'无法还原独立路径');
    paths.push(path.map(({edge:e,sign})=>{
      e.flow=0;return {id:e.id,cable:e.cable,from:sign===1?e.a:e.b,to:sign===1?e.b:e.a};
    }));
  }
  return {cut,paths};
}

// Cutting a harness disables ALL its cores at once. A fictitious central
// node for a cable would incorrectly allow current to change wires. Instead,
// branch on the distinct harness IDs of a still-working path: every valid
// disconnection must hit at least one of them. On budget exhaustion the
// verified cut remains an upper bound and is never described as optimal.
function bundleCut(graph,s,t,cut,critical,budget){
  if(critical.length)return {cut:critical.slice(0,1),lower:1,upper:1,exact:true,states:0};
  let best=unique(cut.map(e=>e.cable)).sort(byName);
  const stack=[[]],visited=new Set();
  let states=0;
  while(stack.length&&best.length>2){
    const off=stack.pop();
    if(off.length>=best.length)continue;
    const hash=off.join(':');
    if(visited.has(hash))continue;
    if(states>=budget)return {cut:best,lower:2,upper:best.length,exact:false,states};
    visited.add(hash);states++;
    const disabled=new Set(off);
    const {path}=search(graph.adj,s,t,a=>!disabled.has(a.edge.cable));
    if(!path){best=off;continue;}
    if(off.length+1>=best.length)continue;
    for(const k of unique(path.map(a=>a.edge.cable)))stack.push([...off,k].sort(byName));
  }
  return {cut:best,lower:best.length,upper:best.length,exact:true,states};
}

export function auditResilience(data,from,to,{budget=12000}={}){
  const g=connectionGraph(data);
  requireState(g.vertices.has(from)&&g.vertices.has(to)&&from!==to,'请选两个存在且不同的实际针脚');
  requireState(Number.isSafeInteger(budget)&&budget>=0&&budget<=100000,'整束搜索预算无效');
  const graph=contract(g),s=graph.node.get(from),t=graph.node.get(to);
  const linked=replayer(g,from,to),initial=linked();
  const result={schema:'boardlink-resilience/1',from,to,scope:resilienceScope,
    state:!initial?'open':s===t?'fixed':'routed',
    totalCores:g.wires.length,totalCables:unique(g.wires.map(w=>w.cable)).length,
    missing:ids(g.wires.filter(w=>w.b===null)),paths:[],cut:[],criticalCores:[],criticalCables:[],
    minimumCores:null,bundles:null,replay:{cores:[],cables:[]}};
  if(!initial)return {...result,minimumCores:0};
  if(s===t)return result;
  const {cut,paths}=coreCut(graph,s,t);
  const affectedCores=ids(cut),all=paths.flat().map(v=>v.id);
  requireState(paths.length>0&&unique(all).length===all.length&&!linked(new Set(affectedCores))&&
    paths.every(p=>linked(undefined,undefined,new Set(ids(p)))),'断芯集或独立路径未通过针脚级重放');
  const cores=g.wires.filter(w=>w.b!==null).map(w=>({id:w.id,connected:linked(new Set([w.id]))}));
  const cables=unique(g.wires.map(w=>w.cable)).map(id=>({id,connected:linked(undefined,new Set([id]))}));
  const criticalCores=ids(cores.filter(o=>!o.connected)),criticalCables=ids(cables.filter(o=>!o.connected));
  requireState(Boolean(criticalCores.length)===(paths.length===1),'单芯重放与最小断芯数矛盾');
  const bundles=bundleCut(graph,s,t,cut,criticalCables,budget);
  requireState(!linked(undefined,new Set(bundles.cut)),'整束断开见证未通过重放');
  return {...result,paths,cut:affectedCores,minimumCores:paths.length,criticalCores,criticalCables,
    bundles,replay:{cores,cables}};
}

/** Replay a specific physical outage on the original graph, including the
 * two remaining sets of reachable pins when the selected endpoints split. */
export function replayOutage(data,from,to,kind,objects){
  const g=connectionGraph(data);
  requireState(g.vertices.has(from)&&g.vertices.has(to)&&from!==to,'重放需要两个不同的实际针脚');
  requireState(['cores','cables'].includes(kind)&&Array.isArray(objects)&&objects.length>0&&
    new Set(objects).size===objects.length,'断开对象类型或数量错误');
  const cables=new Set(g.wires.map(w=>w.cable)),present=new Set(g.wires.filter(w=>w.b!==null).map(w=>w.id));
  const selected=new Set(objects);
  requireState(objects.every(id=>(kind==='cores'?present:cables).has(id)),'找不到要模拟断开的已连接线芯或线束');
  const off=new Set(g.wires.filter(w=>w.b!==null&&selected.has(kind==='cores'?w.id:w.cable)).map(w=>w.id));
  const visit=first=>{
    const prev=new Map([[first,null]]),q=[first];
    for(let i=0;i<q.length;i++)for(const e of g.adj.get(q[i])){
      if(prev.has(e.to)||e.type==='wire'&&off.has(e.tag))continue;
      q.push(e.to);prev.set(e.to,{from:q[i],via:e});
    }
    return prev;
  };
  const a=visit(from),connected=a.has(to),pins=map=>[...map.keys()].filter(id=>g.vertices.has(id));
  const route=[];
  if(connected)for(let x=to;x!==from;){
    const {from:p,via}=a.get(x);
    if(via.type==='wire')route.push({id:via.tag,from:p,to:x});
    x=p;
  }
  return {kind,objects:objects.slice(),removed:[...off],connected,route:route.reverse(),
    ...(connected?{}:{fromSide:pins(a),toSide:pins(visit(to))})};
}
