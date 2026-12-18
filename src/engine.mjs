import { record, clean } from './netlist.mjs';

export const STATUS = Object.freeze({pass:'通过',pending:'待确认',conflict:'冲突'});
export const ROLES = Object.freeze({
  unknown:'未声明', supply:'电源输出', load:'电源输入', gnd:'地',
  tx:'UART TX', rx:'UART RX', out:'信号输出', in:'信号输入', 'diff+':'差分正端', 'diff-':'差分负端', nc:'禁止连接'
});
export const SCHEMA = 'boardlink/1';
const power = new Set(['supply','load']);
const signal = new Set(['tx','rx','out','in']);
export const differential=role=>role==='diff+'||role==='diff-';
const output = new Set(['supply','tx','out']);
const label = p => p.ref + '.' + p.number;
const volts = v => v ? (v[0] === v[1] ? String(v[0]) : v.join('–')) + ' V' : '未声明';
export { volts };

export function normalizeBoard(data) {
  if (!record(data) || !Array.isArray(data.pins) || !data.pins.length || data.pins.length > 512) {
    throw new Error('每个连接器需要 1 至 512 个针脚');
  }
  const name=clean(data.name,'板名',100), ref=clean(data.ref,'位号',80), seen=new Set();
  const pins=data.pins.map(pin => {
    if (!record(pin)) throw new Error(ref+' 针脚格式错误');
    const number=clean(pin.number,ref+' 针号',64), key=ref+'.'+number;
    if (seen.has(number)) throw new Error(key+' 针号重复');
    seen.add(number);
    const role=pin.role ?? 'unknown', required=pin.required ?? null, voltage=pin.voltage ?? null;
    if (typeof role!=='string' || !Object.hasOwn(ROLES,role)) throw new Error(key+' 接口类型无效');
    if (required !== null && typeof required !== 'boolean') throw new Error(key+' 必接性只能是布尔值或 null');
    if (role==='nc' && required) throw new Error(key+' 不能同时声明必接和禁止连接');
    if (voltage !== null && (!Array.isArray(voltage) || voltage.length!==2 ||
        !voltage.every(Number.isFinite) || voltage[0]>voltage[1])) {
      throw new Error(key+' 电压必须是 [下限, 上限]，下限不得高于上限');
    }
    if(differential(role)&&voltage!==null)throw new Error(key+' 差分正负端只校验极性，不能沿用单端电压声明');
    let logic;
    if (pin.logic!=null) {
      if (!signal.has(role) || !record(pin.logic)) throw new Error(key+' 仅信号针允许设置逻辑阈值');
      const {lowMax,highMin}=pin.logic;
      if (![lowMax,highMin].every(Number.isFinite) || lowMax>=highMin) throw new Error(key+' 逻辑阈值应满足低电平上限小于高电平下限');
      logic={lowMax,highMin};
    }
    const service=clean(pin.service??'','功能标识',80,true);
    const extra=service?{service}:{};
    for(const [field,kind] of [['maxMa','supply'],['drawMa','load']]){
      const v=pin[field];
      if(v==null)continue;
      if(role!==kind||!Number.isFinite(v)||v<0||v>1e7)throw Error(key+' 请按供电方向填写非负的电流声明 (mA)');
      extra[field]=v;
    }
    return {number,net:clean(pin.net ?? '','网络名',512,true),role,voltage,required,...(logic?{logic}:{}),...extra};
  });
  const board = {name,ref,pins};
  if (data.source != null) {
    const {type,sha256,projectSha256} = data.source;
    if (!['JLCEDA','eprj3','manual'].includes(type)) throw new Error('未知来源类型');
    for (const hash of [sha256,projectSha256]) {
      if (hash!==undefined && (typeof hash!=='string' || !/^[0-9a-f]{64}$/i.test(hash))) throw new Error('来源摘要格式无效');
    }
    board.source={type,...(sha256?{sha256}:{}),...(projectSha256?{projectSha256}:{})};
  }
  return board;
}

export function makeWires(left,right,order='straight') {
  const to = right.pins.map(p=>p.number);
  const targets = new Set(to);
  if (Array.isArray(order) && order.length!==left.pins.length) throw new Error('线序长度应等于 A 端针数，缺芯处请填 null');
  if (!Array.isArray(order) && !['straight','reverse','empty'].includes(order)) throw new Error('未知线序模式');
  return left.pins.map((p,i)=>{
    const b = Array.isArray(order) ? order[i] : order==='straight' ?
      (targets.has(p.number) ? p.number : null) : order==='reverse' ? to[to.length-1-i] : null;
    return {id:String(i+1),a:p.number,b:b == null || b==='' ? null : String(b)};
  });
}

function normalizeWires(wires) {
  if (!Array.isArray(wires) || wires.length>1024) throw new Error('线束应为数组，最多 1024 芯');
  const ids=new Set(), left=new Set(), right=new Set();
  return wires.map((w,i)=>{
    if (!record(w)) throw new Error('线芯格式无效');
    const id=clean(w.id ?? i+1,'线芯编号',64);
    if (ids.has(id)) throw new Error('线芯编号 '+id+' 重复');
    ids.add(id);
    if(w.locked!=null&&typeof w.locked!=='boolean')throw Error('锁定标志应为布尔值');
    const pair={id,...(w.locked?{locked:true}:{})};
    for (const [side,used] of [['a',left],['b',right]]) {
      const pin=w[side] == null || w[side]==='' ? null : clean(w[side],'针号',64);
      if (pin!==null && used.has(pin)) throw new Error(side.toUpperCase()+' 端 '+pin+' 针被重复占用，本版仅支持一对一线束');
      if (pin!==null) used.add(pin);
      pair[side]=pin;
    }
    if (pair.a===null && pair.b===null) throw new Error('第 '+id+' 芯两端均为空，请指定至少一端');
    return pair;
  });
}

export function normalizeProject(data) {
  if (!record(data) || data.schema!==SCHEMA) throw new Error('需要 boardlink/1 格式的配置');
  const left=normalizeBoard(data.left), right=normalizeBoard(data.right);
  const wires=normalizeWires(data.wires);
  const project={schema:SCHEMA,title:clean(data.title ?? '线束检查','项目名称',160),left,right,wires};
  if (data.baseline!=null) {
    if (!record(data.baseline)) throw new Error('旧版基线格式无效');
    project.baseline={left:normalizeBoard(data.baseline.left),right:normalizeBoard(data.baseline.right)};
  }
  return project;
}

const finding=(level,code,message)=>({level,code,message});
const fail=(c,m)=>finding('conflict',c,m);
const ask=(c,m)=>finding('pending',c,m);
const ok=(c,m)=>finding('pass',c,m);

export function judge(a,b) {
  const issues=[];
  for (const p of [a,b]) {
    if (!p.net) issues.push(ask('NET_UNKNOWN',label(p)+' 未提供网络，需在原理图确认连通性'));
    if (p.role==='unknown') issues.push(ask('ROLE_UNKNOWN',label(p)+' 未声明电气方向或功能'));
  }
  const x=a.role, y=b.role;
  if (x==='nc'||y==='nc') return [fail('NC_CONNECTED','明确标为禁止连接的针脚接入了线束'),...issues];
  if (x==='unknown'||y==='unknown') return issues;
  if (x==='gnd'&&y==='gnd') return issues.length ? issues : [ok('GROUND','两端均声明为地')];
  if (x==='gnd'||y==='gnd') {
    return [power.has(x)||power.has(y) ? fail('POWER_GROUND','电源与地相连，请核对排线方向') :
      fail('SIGNAL_GROUND','信号针接地，请核对接线'), ...issues];
  }
  if (power.has(x)!==power.has(y)) return [fail('POWER_SIGNAL','电源针误接信号针，接口类型不匹配'),...issues];
  if(differential(x)||differential(y)){
    if(!differential(x)||!differential(y))return [fail('PAIR_MIXED','差分端与单端信号混接'),...issues];
    if(x!==y)return [fail('PAIR_REVERSED','差分正端与负端接反，请按收发器真值表核对'),...issues];
    return issues.length?issues:[ok('PAIR_LEG','两侧极性一致，仍须复核成对关系、终端和总线拓扑')];
  }
  if (x===y) {
    const codes={tx:'TX_TX',rx:'RX_RX',supply:'SUPPLY_SUPPLY',load:'LOAD_LOAD',out:'OUT_OUT',in:'IN_IN'};
    const tips={tx:'双方同时发送',rx:'两端都在接收，缺少发送端',supply:'两个电源输出不可直接并接',
      load:'两端均为用电端，没有供电端',out:'两个输出可能争用',in:'两个输入没有驱动端'};
    return [fail(codes[x],ROLES[x]+' ↔ '+ROLES[y]+'，'+tips[x]),...issues];
  }
  if (signal.has(x) && output.has(x)===output.has(y)) {
    return [fail(output.has(x)?'OUT_OUT':'IN_IN', '两个信号端方向相同'),...issues];
  }
  if (signal.has(x) && (['tx','rx'].includes(x)!==['tx','rx'].includes(y))) {
    issues.push(ask('PROTOCOL_UNKNOWN','通用信号和 UART 的功能对应关系需要确认'));
  }
  const [src,dst] = output.has(x) ? [a,b] : [b,a];
  if (src.logic || dst.logic) {
    if (!src.logic || !dst.logic) issues.push(ask('LOGIC_UNKNOWN','缺少一侧的高低电平阈值'));
    else {
      const high=Number((src.logic.highMin-dst.logic.highMin).toFixed(6));
      const low=Number((dst.logic.lowMax-src.logic.lowMax).toFixed(6));
      const msg='高电平裕量 '+high+' V，低电平裕量 '+low+' V';
      issues.push(high<0||low<0?fail('LOGIC_MARGIN',msg+'，存在负裕量'):ok('LOGIC_MARGIN',msg));
    }
  }
  if (!src.voltage) issues.push(ask('OUTPUT_VOLTAGE_UNKNOWN',label(src)+' 缺少输出电压范围'));
  if (!dst.voltage) issues.push(ask('INPUT_VOLTAGE_UNKNOWN',label(dst)+' 缺少输入允许范围'));
  if (src.voltage && dst.voltage) {
    const [lo,hi]=src.voltage, [min,max]=dst.voltage;
    if (lo<min || hi>max) issues.unshift(fail('VOLTAGE_RANGE',label(src)+' 输出 '+volts(src.voltage)+
      '，超出 '+label(dst)+' 允许的 '+volts(dst.voltage)));
  }
  return issues.length ? issues : [ok('COMPATIBLE',ROLES[src.role]+' → '+ROLES[dst.role]+
    '，'+volts(src.voltage)+' 落在 '+volts(dst.voltage)+' 范围内')];
}

/** A pair carries only one endpoint per side. Current declarations refer to
 * the complete rail, never a multiplier for the number of parallel contacts.
 * The system graph has its own aggregate service and load checks. */
export function pairJudge(a,b) {
  const issues=judge(a,b);
  if(issues.some(i=>i.level==='conflict'))return issues;
  if(a.service||b.service){
    if(!a.service||!b.service)issues.push(ask('SERVICE_UNKNOWN',label(a)+' 与 '+label(b)+' 只有一侧声明了通道，请补齐功能标识'));
    else if(a.service!==b.service)issues.push(fail('SERVICE_MISMATCH','功能标识 '+a.service+' 与 '+b.service+' 不同'));
  }
  if(a.role==='supply'&&b.role==='load'||b.role==='supply'&&a.role==='load'){
    const [src,dst]=a.role==='supply'?[a,b]:[b,a];
    if(src.maxMa!=null||dst.drawMa!=null){
      if(src.maxMa==null||dst.drawMa==null)issues.push(ask('BUDGET_UNKNOWN','请同时声明电源上限和负载峰值电流'));
      else{
        const margin=Number((src.maxMa-dst.drawMa).toFixed(6));
        issues.push(margin<0?fail('OVER_BUDGET','电源上限 '+src.maxMa+' mA，负载需 '+dst.drawMa+' mA'):
          ok('BUDGET','电流余量 '+margin+' mA，同一电源轨仅计一次'));
      }
    }
  }
  return issues;
}

// Two individually compatible wires may still bridge independent PCB nets.
// Stay conservative even for two grounds, e.g. analog and isolated returns.
function checkPairNets(rows){
  for(const [one,other] of [['a','b'],['b','a']]){
    const groups=new Map();
    for(const row of rows){
      const net=row[one]?.net;
      if(!net||!row[other]?.net)continue;
      if(!groups.has(net))groups.set(net,[]);
      groups.get(net).push(row);
    }
    for(const [net,items] of groups){
      if(items.length<2)continue;
      const targets=[...new Set(items.map(r=>r[other].net))];
      const functions=new Set(items.map(r=>pinFunction(r[one])));
      const outputs=new Set(items.filter(r=>output.has(r[other].role)).map(r=>r[other].net));
      const problem=functions.size>1?fail('NET_DECLARATION',one.toUpperCase()+' 端同网 '+net+' 的功能或额定值声明不一致'):
        outputs.size>1?fail('NET_DRIVER_BRIDGE',net+' 把多个输出网络 '+[...outputs].join('、')+' 接到一起'):
        targets.length>1?ask('NET_BRIDGE',net+' 桥接对侧不同网络 '+targets.join('、')+'，请确认是否允许共接'):null;
      if(problem)for(const row of items){row.items.push(problem);row.status=severity(row.items);}
    }
  }
}
export function pinFunction(p){
  return JSON.stringify([p.role,p.service??'',p.voltage,p.logic,p.maxMa,p.drawMa]);
}

function absent(p) {
  if (p.required===true) return fail('REQUIRED_OPEN',label(p)+' 已声明必接，但没有接到对端');
  if (p.required===null && p.role!=='nc') return ask('REQUIRED_UNKNOWN',label(p)+' 未连接，请确认是否必接');
  return ok('OPTIONAL_OPEN',label(p)+' 允许不接');
}
function severity(items) {
  return items.some(i=>i.level==='conflict')?'conflict':items.some(i=>i.level==='pending')?'pending':'pass';
}
function endpointMap(board) {
  return new Map(board.pins.map(p=>[p.number,{board:board.name,ref:board.ref,...p}]));
}

function evaluate(left,right,wires) {
  const A=endpointMap(left), B=endpointMap(right), rows=[];
  const usedA=new Set(), usedB=new Set();
  const add=(key,id,a,b,items,wire)=>rows.push({key,id,a:a??null,b:b??null,status:severity(items),items,wire});
  for (const w of wires) {
    const a=A.get(w.a), b=B.get(w.b);
    const problems=[];
    if (w.a!==null && !a) problems.push(fail('PIN_REMOVED','A 端 '+left.ref+'.'+w.a+' 不存在，请检查改版后的针号'));
    if (w.b!==null && !b) problems.push(fail('PIN_REMOVED','B 端 '+right.ref+'.'+w.b+' 不存在，请检查改版后的针号'));
    if (a) usedA.add(a.number);
    if (b) usedB.add(b.number);
    if (a && b) problems.push(...pairJudge(a,b));
    else if (a || b) problems.push(absent(a||b));
    add('wire:'+w.id,w.id,a,b,problems,w);
  }
  for (const [side,map,used] of [['a',A,usedA],['b',B,usedB]]) {
    for (const [n,p] of map) if (!used.has(n)) {
      add(side+':'+n,null,side==='a'?p:null,side==='b'?p:null,[absent(p)],null);
    }
  }
  checkPairNets(rows);
  const totals={pass:0,pending:0,conflict:0,connected:0};
  for (const row of rows) {totals[row.status]++;if (row.a && row.b) totals.connected++;}
  return {status:severity(rows.map(r=>({level:r.status}))),totals,rows};
}

export function compare(previous,current) {
  const oldRows = new Map(previous.rows.map(r=>[r.key,r]));
  const changes=[];
  // A revision label alone does not change the pin's electrical assignment.
  const fields=p=>p && [p.ref,p.number,p.net,p.required,pinFunction(p)];
  const signature=r=>JSON.stringify([fields(r?.a),fields(r?.b),r?.status,r?.items]);
  for (const row of current.rows) {
    const old=oldRows.get(row.key);
    oldRows.delete(row.key);
    if (signature(old)===signature(row)) continue;
    let kind='changed';
    if (row.status==='conflict' && old?.status!=='conflict') kind='newConflict';
    else if (old?.status==='conflict' && row.status==='pass') kind='resolved';
    else if (row.status==='pending' && old?.status!=='pending') kind='newPending';
    changes.push({kind,key:row.key,id:row.id,before:old??null,after:row});
  }
  for (const row of oldRows.values()) changes.push({kind:'removed',key:row.key,id:row.id,before:row,after:null});
  return {changes,newConflicts:changes.filter(c=>c.kind==='newConflict'),
    resolved:changes.filter(c=>c.kind==='resolved'),newPending:changes.filter(c=>c.kind==='newPending')};
}

export function inspect(data) {
  const project=normalizeProject(data);
  const current=evaluate(project.left,project.right,project.wires);
  const baseline=project.baseline ? evaluate(project.baseline.left,project.baseline.right,project.wires) : null;
  return {project,current,baseline,diff:baseline ? compare(baseline,current) : null};
}

/** A deterministic bipartite matching. Only fully declared, passing edges are candidates.
 * Avoid guessing if two different assignments can satisfy the same declarations.
 */
export function suggest(data) {
  const p=normalizeProject(data);
  const A=endpointMap(p.left), B=endpointMap(p.right);
  if (A.size!==B.size || p.wires.length!==A.size || A.size>64 || p.wires.some(w=>!A.has(w.a))) return null;
  const choices=p.wires.map(w=>[...B.values()].filter(b=>(!w.locked||w.b===b.number)&&severity(pairJudge(A.get(w.a),b))==='pass').map(b=>b.number));
  if (choices.some(c=>!c.length)) return null;
  function match(banIndex=-1,banPin=null) {
    const owner=new Map();
    function visit(i,seen) {
      for (const n of choices[i]) {
        if (seen.has(n) || (i===banIndex && n===banPin)) continue;
        seen.add(n);
        if (!owner.has(n) || visit(owner.get(n),seen)) {owner.set(n,i);return true;}
      }
      return false;
    }
    for(let i=0;i<choices.length;i++) if(!visit(i,new Set())) return null;
    const result=Array(choices.length);
    for (const [pin,i] of owner) result[i]=pin;
    return result;
  }
  const order=match();
  if (!order || order.some((pin,i)=>choices[i].length>1 && match(i,pin))) return null;
  const changed=p.wires.filter((w,i)=>w.b!==order[i]).map(w=>w.id);
  if (!changed.length) return null;
  const wires=p.wires.map((w,i)=>({...w,b:order[i]}));
  if(evaluate(p.left,p.right,wires).status!=='pass')return null;
  return {changed,wires};
}
