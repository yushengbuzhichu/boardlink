import {clean,record} from './netlist.mjs';
import {normalizeBoard,judge,differential} from './engine.mjs';

export const SYSTEM_SCHEMA='boardlink-system/1';
const flags = ['supply','load','gnd','tx','rx','out','in','nc','unknown','passive','diff+','diff-'];
const isSignal=p=>['tx','rx','in','out'].includes(p.role);
const signalOut=p=>['tx','out'].includes(p.role);
const signalIn=p=>['rx','in'].includes(p.role);
const polarity=p=>p.role==='supply'||p.role==='load';
const keyOf=(unit,ref,pin)=>unit+'/'+ref+'.'+pin;
const token=(v,k)=>{
  const t=clean(v,k,60);
  if (!/^[\p{L}\p{N}_+-]+$/u.test(t)) throw new Error(k+' 仅允许字母、数字、汉字、下划线和加减号');
  return t;
};
const list=(v,k,max)=>{
  if (!Array.isArray(v)||!v.length||v.length>max) throw new Error(k+' 数量应在 1 到 '+max+' 之间');
  return v;
};
function unique(set,k,label){
  if(set.has(k))throw new Error(label+' 重复 '+k);
  set.add(k);
}
function current(value,name) {
  if (value==null)return null;
  if (!Number.isFinite(value)||value<0||value>1e7) throw new Error(name+' 必须是非负的 mA 数值');
  return value;
}

/** Only explicit cable cores and declared fixed mating contacts cross boards. */
export const cablesOf=system=>system.harnesses.filter(h=>h.kind!=='mating');
export function normalizeSystem(data) {
  if(!record(data)||data.schema!==SYSTEM_SCHEMA)throw new Error('需要 boardlink-system/1 格式的系统清单');
  const units=new Set(), ports=new Map(), connectors=new Set(), cableIds=new Set();
  let total=0;
  const boards=list(data.boards,'板卡',64).map(raw=>{
    const id=token(raw.id,'板卡编号'), name=clean(raw.name,'板名',100);
    unique(units,id,'板卡编号');
    const mapped=list(raw.ports,'端口',64).map(port=>{
      const ref=token(port.ref,'连接器位号'),k=id+'/'+ref;
      if(ports.has(k))throw new Error('端口重复 '+k);
      const rawPins=list(port.pins,'针脚',512);
      const parsed=normalizeBoard({name,ref,pins:rawPins.map(({service,maxMa,drawMa,...p})=>({...p,role:p.role==='passive'?'unknown':p.role}))});
      const pins=parsed.pins.map((p,i)=>{
        const src=rawPins[i],role=src.role??'unknown';
        if(!flags.includes(role)) throw new Error('未知功能 '+role);
        const number=token(p.number,'针号');
        return {...p,number,role,service:clean(src.service??'','功能标识',80,true),
          maxMa:current(src.maxMa,'供电上限'),drawMa:current(src.drawMa,'用电需求')};
      });
      total+=pins.length;
      ports.set(k,new Set(pins.map(p=>p.number)));
      return {ref,pins};
    });
    if(total>4096)throw new Error('单个系统最多处理 4096 个针脚');
    const source=raw.source;
    if(source && !/^[a-f0-9]{64}$/i.test(source))throw new Error('板卡网表摘要无效');
    return {id,name,ports:mapped,...(source?{source}:{})};
  });
  const harnesses=list(data.harnesses,'线束',128).map(raw=>{
    const id=token(raw.id,'线束编号');
    if(raw.kind!==undefined&&!['mating','cable'].includes(raw.kind))throw Error('未知连接类型 '+id);
    unique(cableIds,id,'线束');
    const from=clean(raw.from,'线束起点'),to=clean(raw.to,'线束终点');
    if(!ports.has(from)||!ports.has(to))throw new Error(id+' 引用了不存在的端口');
    for(const key of [from,to])unique(connectors,key,'连接器已被其他线束占用');
    const aSet=new Set(),bSet=new Set(),ids=new Set();
    const wires=list(raw.wires,'线芯',512).map((w,i)=>{
      const no=token(w.id??i+1,'芯号');
      unique(ids,no,'线芯');
      const a=token(w.a,'A 端针号'),b=w.b==null?null:token(w.b,'B 端针号');
      if(!ports.get(from).has(a)||(b!==null&&!ports.get(to).has(b))) throw new Error(id+'-'+no+' 端点不存在');
      unique(aSet,a,'A 端针脚');
      if (b!==null)unique(bSet,b,'B 端针脚');
      if(w.locked!=null && typeof w.locked!=='boolean')throw new Error('锁定标志应为布尔值');
      return {id:no,a,b,locked:w.locked===true};
    });
    if(raw.kind==='mating'){
      if(wires.length!==ports.get(from).size||wires.length!==ports.get(to).size||
          wires.some(w=>w.a!==w.b||!w.locked))throw Error(id+' 固定插合必须完整、同号且锁定');
      return {id,kind:'mating',from,to,wires};
    }
    return {id,from,to,wires};
  });
  if(!cablesOf({harnesses}).length)throw Error('整机需要至少一条实际线束');
  return {schema:SYSTEM_SCHEMA,title:clean(data.title??'整机线束核对','项目名'),boards,harnesses};
}

function circuit(system,observed) {
  const vertices=new Map(), adj=new Map(), attached=new Set(), wires=[],contacts=[];
  const edge=(a,b,type,tag)=>{
    if (!adj.has(a))adj.set(a,[]);
    if (!adj.has(b))adj.set(b,[]);
    adj.get(a).push({to:b,type,tag});adj.get(b).push({to:a,type,tag});
  };
  for(const board of system.boards)for(const port of board.ports)for(const pin of port.pins) {
    const id=keyOf(board.id,port.ref,pin.number);
    vertices.set(id,{...pin,id,unit:board.id,board:board.name,ref:port.ref});
    adj.set(id,[]);
    if (pin.net) edge(id,'@'+board.id+'/'+pin.net,'net',pin.net);
  }
  for(const cable of system.harnesses)for(const w of cable.wires) {
    if(cable.id===observed?.harness)continue;
    const a=cable.from+'.'+w.a,b=w.b===null?null:cable.to+'.'+w.b;
    const tag=cable.id+':'+w.id;
    const mate=cable.kind==='mating';
    if (b!==null) {edge(a,b,mate?'mating':'wire',tag);attached.add(a);attached.add(b);}
    (mate?contacts:wires).push({id:tag,cable:cable.id,core:w.id,a,b,locked:w.locked});
  }
  // A measured bridge can join more than two pins or two pins on the
  // same side. Keep the PCB net graph, replace only the selected cable.
  if(observed)for(const {a,b,seq} of observed.edges){
    if(!vertices.has(a)||!vertices.has(b))throw Error('读数含装配中不存在的测点');
    edge(a,b,'observed',seq);attached.add(a);attached.add(b);
  }
  const components=[],seen=new Set();
  for(const start of vertices.keys()){
    if(seen.has(start))continue;
    const pins=[],links=new Set(),queue=[start];seen.add(start);
    for(let i=0;i<queue.length;i++){
      const k=queue[i];
      if(vertices.has(k))pins.push(vertices.get(k));
      for(const e of adj.get(k)){
        if(e.type==='wire')links.add(e.tag);
        if(!seen.has(e.to)){queue.push(e.to);seen.add(e.to);}
      }
    }
    components.push({pins,wires:[...links]});
  }
  return {vertices,adj,components,wires,contacts,attached};
}

function route(graph,start,end) {
  if(!start||!end)return [];
  if(start===end)return [{pin:start,via:null}];
  const seen=new Map([[start,null]]),queue=[start];
  for(let i=0;i<queue.length&&!seen.has(end);i++)for(const e of graph.adj.get(queue[i])??[]) {
    if(seen.has(e.to))continue;
    seen.set(e.to,{from:queue[i],type:e.type,tag:e.tag});queue.push(e.to);
  }
  if(!seen.has(end))return [];
  const path=[];
  for(let k=end;k;){
    const e=seen.get(k);
    if(graph.vertices.has(k))path.push({pin:k,via:e?{type:e.type,tag:e.tag}:null});
    k=e?.from;
  }
  return path.reverse();
}
/** Fresh graph for independent physical fault analysis. Net labels have
 * board scope. Mating contacts and removable cores remain distinguishable. */
export function connectionGraph(data){return circuit(normalizeSystem(data));}
export function traceSystem(data,start,end) {
  const g=circuit(normalizeSystem(data));
  if(!g.vertices.has(start)||!g.vertices.has(end))throw new Error('追踪针脚不存在');
  return route(g,start,end);
}

function analyze(system,brief=false,g=circuit(system)) {
  const findings=[],budgets=[];
  for(const group of g.components){
    const pins=group.pins, active=pins.filter(p=>g.attached.has(p.id));
    const roles=role=>pins.filter(p=>p.role===role);
    const sources=roles('supply'),loads=roles('load'),grounds=roles('gnd');
    const drivers=pins.filter(signalOut),inputs=pins.filter(signalIn);
    function add(code,title,detail,a,b,level='conflict'){
      if (brief) {findings.push({code,level});return;}
      const path=route(g,a?.id,b?.id??a?.id);
      findings.push({code,title,level,detail,path,
        pathWires:path.filter(p=>p.via?.type==='wire').map(p=>p.via.tag),
        affected:pins.map(p=>p.id),boards:[...new Set(pins.map(p=>p.unit))],wires:group.wires.slice()});
    }
    const pending=(...args)=>add(args[0],args[1],args[2],args[3],args[4],'pending');
    for(const p of pins){
      if(!g.attached.has(p.id)){
        if(p.required===true)add('REQUIRED_OPEN','必接针没有线芯',p.id+' 必须连接到线束',p);
        else if(p.required===null&&p.role!=='nc')pending('REQUIRED_UNKNOWN','必接性未声明',p.id+' 是否允许未接需确认',p);
      } else if(p.role==='nc')add('NC_CONNECTED','禁接针被接入',p.id+' 必须保持悬空',p);
      if(g.attached.has(p.id)&&(!p.net||p.role==='unknown'))pending('INCOMPLETE','网络或功能缺失',p.id+' 需要补充声明',p);
    }
    if(!active.length)continue;
    const legs=pins.filter(p=>differential(p.role));
    if(legs.length){
      const first=legs[0],wrong=legs.find(p=>p.role!==first.role);
      const mixed=pins.find(p=>polarity(p)||isSignal(p)||p.role==='gnd');
      if(mixed)add('PAIR_MIXED','差分线与其他电气功能混接',first.id+' 与 '+mixed.id+' 在同一网络上',first,mixed);
      if(wrong)add('PAIR_REVERSED','差分正负端接反',first.id+' 至 '+wrong.id+' 的极性不一致，请按收发器真值表核对',first,wrong);
      const anchor=legs.find(p=>p.service),other=legs.find(p=>p.service&&p.service!==anchor?.service);
      if(other)add('SERVICE_MISMATCH','差分通道串接',anchor.service+' 与 '+other.service+' 属于不同通道',anchor,other);
      if(!wrong&&!mixed&&new Set(legs.map(p=>p.unit)).size<2)
        pending('PAIR_ENDPOINT','差分端点待确认','同极性网络只到达一个已声明的板卡，无法确认远端',first);
    }
    if(sources.length && grounds.length){
      const src=sources[0],target=grounds.find(p=>p.unit===src.unit)??grounds[0];
      add('POWER_SHORT','电源与地形成通路',src.net+' 经线束和板内同网连接到 '+target.net+'，请断电核对回线',src,target);
      continue;
    }
    if(sources.length>1)add('SOURCE_FIGHT','多个电源输出并联','未声明均流或隔离机制',sources[0],sources[1]);
    const sig=pins.find(isSignal);
    if(sig&&(sources.length||loads.length||grounds.length)){
      add('POWER_SIGNAL','供电或地误接信号',sig.id+' 与电源类网络连通',sources[0]??grounds[0]??loads[0],sig);
      continue;
    }
    if(grounds.length&&loads.length)add('LOAD_GROUND','用电端接地','电源输入与地连通',loads[0],grounds[0]);
    if(loads.length&&!sources.length&&!grounds.length)add('NO_SUPPLY','负载缺少供电端','该网络只有用电端和无源转接点',loads[0],loads[1]);
    if(sources.length===1){
      const src=sources[0], limit=src.maxMa;
      if(!loads.length)pending('LOAD_UNKNOWN','电源终点待确认','没有带负载声明的端点',src);
      for(const load of loads){
        for(const issue of judge(src,load)) if(issue.level!=='pass') {
          add(issue.code,'供电电压核对',issue.message,src,load,issue.level);
        }
        if(src.service && load.service && src.service!==load.service) add('RAIL_MISMATCH','供电域不符',src.service+' 与 '+load.service+' 不同',src,load);
      }
      const known=limit!==null&&loads.length>0&&loads.every(p=>p.drawMa!==null);
      const demand=known?loads.reduce((n,p)=>n+p.drawMa,0):null;
      budgets.push({source:src.id,net:src.net,maxMa:limit,drawMa:demand,marginMa:known?limit-demand:null,
        loads:loads.map(p=>({pin:p.id,drawMa:p.drawMa}))});
      if(!known&&loads.length)pending('BUDGET_UNKNOWN','电流预算不完整','请声明电源上限以及每个独立负载的最大需求',src,loads[0]);
      else if(known&&demand>limit)add('OVER_BUDGET','共享供电超出上限',src.net+' 的 '+loads.length+' 路负载共需 '+demand+
        ' mA，声明上限 '+limit+' mA，超出 '+(demand-limit)+' mA',src,loads.at(-1));
    }
    if(drivers.length>1)add(drivers.every(p=>p.role==='tx')?'TX_TX':'DRIVER_FIGHT','多个信号输出争用','同一网络有 '+drivers.length+' 个输出端',drivers[0],drivers[1]);
    if(inputs.length&&!drivers.length)add(inputs.length>1&&inputs.every(p=>p.role==='rx')?'RX_RX':'NO_DRIVER',
      '接收网络缺少发送端','此信号网络有 '+inputs.length+' 个输入，没有驱动端',inputs[0],inputs[1]);
    if(drivers.length===1){
      const driver=drivers[0];
      if(!inputs.length)add('NO_RECEIVER','信号没有接收端',driver.id+' 的信号没有到达输入端',driver);
      if(driver.role==='tx'&&inputs.length>1)pending('UART_FANOUT','UART 多接收端','请核实该串口是否允许广播',driver,inputs[0]);
      for(const sink of inputs) {
        if(driver.service&&sink.service&&driver.service!==sink.service) add('SERVICE_MISMATCH','通道接错',
          driver.service+' 接入 '+sink.service+'，电平相容也无法替代通道核对',driver,sink);
        for(const issue of judge(driver,sink)) if(issue.level!=='pass') add(issue.code,'信号电平与方向',issue.message,driver,sink,issue.level);
      }
    }
    if(!pins.some(p=>polarity(p)||isSignal(p)||p.role==='gnd')&&pins.every(p=>p.role==='passive')) {
      pending('PASSIVE_ONLY','只连接了转接点','网络没有声明源端或终端',pins[0],pins.at(-1));
    }
    if(brief&&findings.length)break;
  }
  const conflict=findings.filter(f=>f.level==='conflict').length,pending=findings.length-conflict;
  const status=conflict?'conflict':pending?'pending':'pass';
  if(brief)return status;
  const byId=Object.fromEntries(g.vertices);
  return {status,counts:{boards:system.boards.length,cables:cablesOf(system).length,
    ...(g.contacts.length?{contacts:g.contacts.length}:{}),
    wires:g.wires.length,connected:g.wires.filter(w=>w.b!==null).length,nets:g.components.length,
    conflict,pending},findings,budgets,wires:g.wires,contacts:g.contacts,pins:byId,
    networks:g.components.map(c=>({pins:c.pins.map(p=>p.id),wires:c.wires}))};
}

export function inspectSystem(data){return analyze(normalizeSystem(data));}
export function projectContinuity(data,harness,tests,readings){
  const project=normalizeSystem(data),h=cablesOf(project).find(x=>x.id===harness);
  if(!h||typeof readings!=='string'||!/^[01]+$/.test(readings)||readings.length!==tests.length)
    throw Error('只有完整的无源线束读数才能代入装配');
  const id=value=>(value.startsWith('A.')?h.from:h.to)+'.'+value.slice(2);
  const edges=tests.flatMap((t,i)=>readings[i]==='1'?[{a:id(t.p),b:id(t.q),seq:t.seq}]:[]);
  const graph=circuit(project,{harness,edges});
  const {status,findings,budgets}=analyze(project,false,graph);
  return {status,findings,budgets};
}
export function compareSystem(before,after){
  const a=normalizeSystem(before),b=normalizeSystem(after);
  const wiring=s=>s.harnesses.flatMap(h=>h.wires.map(w=>[h.kind??'cable',h.id,w.id,h.from,w.a,h.to,w.b])).map(v=>JSON.stringify(v)).sort();
  if(JSON.stringify(wiring(a))!==JSON.stringify(wiring(b)))throw new Error('版本对比必须固定旧线束。修改线序后请使用复查记录。');
  const previous=analyze(a),current=analyze(b);
  const signature=f=>f.code+'|'+f.affected.slice().sort().join('|');
  const isNew=(f,list)=>!list.some(x=>signature(x)===signature(f));
  const changedPins=Object.keys(current.pins).filter(id=>{
    const old=previous.pins[id],now=current.pins[id];
    return !old||['net','role','voltage','service','maxMa','drawMa','required'].some(k=>JSON.stringify(old[k])!==JSON.stringify(now[k]));
  });
  const removedPins=Object.keys(previous.pins).filter(id=>!Object.hasOwn(current.pins,id));
  return {previous,current,changedPins,removedPins,added:current.findings.filter(f=>isNew(f,previous.findings)),
    cleared:previous.findings.filter(f=>isNew(f,current.findings))};
}

/** Enumerate all B-end permutations for one harness. Only the selected unlocked
 * terminal positions vary. A valid plan must pass the entire graph with no unknowns.
 */
export function solveHarness(data,id) {
  const s=normalizeSystem(data);
  const cable=s.harnesses.find(h=>h.id===id);
  if(!cable)throw new Error('线束不存在');
  if(cable.kind==='mating')throw Error('固定插合不能参与线束换序');
  const slots=cable.wires.filter(w=>!w.locked);
  if(slots.length>8)throw new Error('精确求解最多开放 8 芯，请先锁定其他端子');
  if(cable.wires.some(w=>w.b===null))throw new Error('缺芯线束不能用换序补全，请先补齐线芯');
  const original=slots.map(w=>w.b),used=new Set();
  let checked=0,feasible=0,minMoves=Infinity,bestCount=0,plan=null;
  const distribution=Array(slots.length+1).fill(0);
  function search(i,cost){
    if(i===slots.length){
      checked++;distribution[cost]++;
      if(analyze(s,true)!=='pass')return;
      feasible++;
      if(cost<minMoves){
        minMoves=cost;bestCount=1;plan=cable.wires.map(w=>({...w}));
      }else if(cost===minMoves)bestCount++;
      return;
    }
    for(const pin of original){
      if(used.has(pin))continue;
      used.add(pin);slots[i].b=pin;
      search(i+1,cost+Number(pin!==original[i]));
      used.delete(pin);
    }
    slots[i].b=original[i];
  }
  search(0,0);
  const moves=plan?plan.flatMap((w,i)=>w.b===cable.wires[i].b?[]:[{core:w.id,from:cable.wires[i].b,to:w.b}]):[];
  const verified=plan?inspectSystem({...s,harnesses:s.harnesses.map(h=>h.id===id?{...h,wires:plan}:h)}):null;
  if(verified && verified.status!=='pass')throw new Error('候选未通过独立复核');
  return {harness:id,checked,feasible,bestCount,minMoves:plan?minMoves:null,distribution,plan,moves,
    locked:cable.wires.filter(w=>w.locked).map(w=>w.id),verified:verified?.status??null};
}

export function applyPlan(data,result){
  const s=normalizeSystem(data), h=s.harnesses.find(h=>h.id===result.harness);
  if(!h||!result.plan||result.bestCount!==1||result.plan.length!==h.wires.length)throw new Error('没有唯一最优方案，不能直接采用');
  for(let i=0;i<h.wires.length;i++){
    const old=h.wires[i],w=result.plan[i];
    if(old.id!==w.id||old.a!==w.a||old.locked!==w.locked||(old.locked&&old.b!==w.b))throw new Error('候选与当前锁定条件不一致');
  }
  h.wires=result.plan.map(w=>({...w}));
  const safe=normalizeSystem(s);
  if(analyze(safe).status!=='pass')throw new Error('条件已改变，候选不再通过，请重新求解');
  return safe;
}

/** Remove exactly one harness to define independent, fixed copper components.
 * Re-attaching the same sets of contacts in any order preserves attachment
 * flags. The actual group predicates are shared with full system inspection. */
export function transferProblem(data,harness){
  const system=normalizeSystem(data),h=system.harnesses.find(x=>x.id===harness);
  if(!h||h.kind==='mating')throw Error('请选择实际线束');
  if(h.wires.length<2||h.wires.length>16||h.wires.some(w=>w.b===null))
    throw Error('自动合成限 2 至 16 根两端已接好的线芯');
  const g=circuit({...system,harnesses:system.harnesses.filter(x=>x!==h)});
  const byId=new Map(g.components.flatMap(c=>c.pins.map(p=>[p.id,c])));
  const touched=new Map();
  function component(id){
    const c=byId.get(id);g.attached.add(id);
    if(!touched.has(c))touched.set(c,touched.size);
    return touched.get(c);
  }
  const left=h.wires.map(w=>component(h.from+'.'+w.a));
  const right=h.wires.map(w=>component(h.to+'.'+w.b));
  const groups=[...touched.keys()];
  const valid=components=>analyze(system,true,{attached:g.attached,components})==='pass';
  const fixedOK=valid(g.components.filter(c=>!touched.has(c)));
  const accept=indices=>valid([{pins:indices.flatMap(k=>groups[k].pins)}]);
  function verify(chosen){
    const check=structuredClone(system),c=check.harnesses.find(x=>x.id===harness);
    if(new Set(chosen).size!==h.wires.length||chosen.length!==h.wires.length)throw Error('候选不是完整排列');
    // This is a hypothetical transfer across a new board. Never unlock or
    // modify the original physical harness, even on the returned plan.
    c.wires.forEach((w,i)=>w.b=h.wires[chosen[i]].b);
    if(inspectSystem(check).status!=='pass')throw Error('映射未通过独立整机复查');
    return c.wires;
  }
  return {left,right,fixedOK,accept,verify};
}
