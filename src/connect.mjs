import {SCHEMA,normalizeProject,inspect,pairJudge,pinFunction,differential} from './engine.mjs';
import {coverContacts} from './contact-matching.mjs';
import {record,clean} from './netlist.mjs';

export const connectScope='按实际针号与已声明的方向、额定值、通道和板内同网关系规划无源连接。须另核对插头视角、机械配合、负载、线损、时序、绝缘与实物。';
const required=p=>p.required===true;
const mark=(code,message)=>({code,message});
const uniq=values=>[...new Set(values)];
const num=p=>p.number;
const detail=p=>({pin:p.number,net:p.net,role:p.role});
const currentWire=(p,k)=>new Map(p.wires.filter(w=>w[k]!==null).map(w=>[w[k],w]));
const requiredOrFixed=(pin,fixed)=>required(pin)||fixed.get(pin.number)!=null;
const values=(list,attribute)=>list.map(p=>p[attribute]);

function constraints(p,fixed){
  if(!Array.isArray(fixed)||fixed.length>128)throw Error('固定关系需为针号对数组');
  const left=new Map(),right=new Map();
  const identify=(key,board)=>key===null?null:clean(key,board.ref+' 针号',64);
  const add=(side,pin,next,board,map)=>{
    if(pin===null)return;
    if(!board.pins.some(p=>p.number===pin))throw Error(side+' 端固定针号 '+pin+' 不存在，请检查工程改版');
    if(map.has(pin)&&map.get(pin)!==next)throw Error(side+'.'+pin+' 已占用，不能覆盖锁定位或指定两个目标');
    map.set(pin,next);
  };
  for(const item of [...p.wires.filter(w=>w.locked),...fixed]){
    if(!record(item)||item.a===undefined||item.b===undefined||item.a===null&&item.b===null)
      throw Error('固定关系需指定 a 和 b，空端明确填写 null');
    const a=identify(item.a,p.left),b=identify(item.b,p.right);
    add('A',a,b,p.left,left);add('B',b,a,p.right,right);
  }
  return {left,right};
}

// A named PCB net is an atomic functional choice. Contacts on that net can
// trade places only if all their electrical declarations agree. Never merge
// two distinct board nets merely because their roles or voltages coincide.
function groupPins(board,fixed){
  const buckets=new Map();
  board.pins.forEach((pin,i)=>{
    const key=pin.net||i;
    if(!buckets.has(key))buckets.set(key,[]);
    buckets.get(key).push(i);
  });
  return [...buckets.values()].map(ids=>{
    const pins=ids.map(i=>board.pins[i]);
    const signatures=uniq(pins.filter(p=>p.role!=='nc').map(pinFunction));
    return {net:pins[0].net,ids,pins,mandatory:pins.some(p=>requiredOrFixed(p,fixed)),mixed:signatures.length>1};
  });
}
function contacts(p,locks){
  const old=currentWire(p,'a');
  return p.left.pins.map(a=>p.right.pins.map(b=>{
    const restricted=locks.left.has(a.number)&&locks.left.get(a.number)!==b.number||
      locks.right.has(b.number)&&locks.right.get(b.number)!==a.number;
    const issues=pairJudge({...a,ref:p.left.ref},{...b,ref:p.right.ref});
    const severity=restricted||issues.some(q=>q.level==='conflict')?'conflict':issues.some(q=>q.level==='pending')?'pending':'pass';
    const previous=old.get(a.number);
    return {severity,issues:restricted?[{...mark('LOCK','与指定针位或锁定条件不符'),level:'conflict'},...issues]:issues,
      preference:10000+65*Number(previous?.b!=null&&previous.b!==b.number)+Number(a.number!==b.number)};
  }));
}
function solve(ctx,relaxed=false){
  const {a,b,needA,needB,edges}=ctx;
  const fits=(i,j)=>edges[i][j].severity==='pass'||relaxed&&edges[i][j].severity==='pending';
  const choices=a.map(left=>b.map(right=>{
    if(left.mixed||right.mixed||!left.mandatory&&!right.mandatory)return null;
    const needL=left.ids.map(i=>needA[i]),needR=right.ids.map(j=>needB[j]);
    const table=left.ids.map(i=>right.ids.map(j=>fits(i,j)?edges[i][j].preference:null));
    if(left.ids.length===1&&right.ids.length===1)return table[0][0]===null?null:
      {cost:1,pairs:[[left.ids[0],right.ids[0]]],options:[[right.ids[0]]],alternatives:false};
    if(!table.some(row=>row.some(x=>x!==null)))return null;
    const specific=coverContacts(needL,needR,table);
    if(!specific.feasible)return null;
    const tied=coverContacts(needL,needR,table.map(row=>row.map(c=>c===null?null:1)));
    const pairs=specific.chosen.flatMap((j,i)=>j===null?[]:[[left.ids[i],right.ids[j]]]);
    if(tied.cost!==pairs.length)throw Error('孔位优化改变了最少连线数');
    return {cost:pairs.length,pairs,alternatives:tied.optionsA.some(v=>v.length>1),
      options:tied.optionsA.map(row=>row.map(j=>j===null?null:right.ids[j]))};
  }));
  const result=coverContacts(values(a,'mandatory'),values(b,'mandatory'),choices.map(row=>row.map(v=>v?.cost??null)));
  if(!result.feasible){
    const pins=coverContacts(needA,needB,edges.map((row,i)=>row.map((e,j)=>fits(i,j)?1:null)));
    const byNet=pins.feasible,w=byNet?result.witness:pins.witness;
    const left=w.side==='A',groups=left?a:b,targets=left?b:a;
    const describe=(set,indices)=>indices.map(i=>byNet?{net:set[i].net,pins:set[i].pins.map(num)}:
      detail(set[i]));
    const witness={side:w.side,kind:byNet?'net':'pin',missing:w.missing,
      required:describe(byNet?groups:left?ctx.p.left.pins:ctx.p.right.pins,w.required),
      available:describe(byNet?targets:left?ctx.p.right.pins:ctx.p.left.pins,w.available)};
    return {feasible:false,witness};
  }
  const selected=result.chosen.flatMap((j,i)=>j===null?[]:[choices[i][j]]);
  const distinct=[];
  const collect=(side,from,to,options)=>options.forEach((indices,i)=>{
    if(indices.length<=1)return;
    distinct.push({side,net:from[i].net,pins:from[i].pins.map(num),options:indices.map(j=>
      j===null?null:{net:to[j].net,pins:to[j].pins.map(num)})});
  });
  collect('A',a,b,result.optionsA);collect('B',b,a,result.optionsB);
  const pinOptions=ctx.p.left.pins.map(()=>new Set());
  result.optionsA.forEach((ids,i)=>{
    for(const j of ids)a[i].ids.forEach((idx,k)=>{
      const options=j===null?[null]:choices[i][j].options[k];
      for(const opt of options)pinOptions[idx].add(opt===null?null:ctx.p.right.pins[opt].number);
    });
  });
  return {feasible:true,cost:result.cost,pairs:selected.flatMap(o=>o.pairs),distinct,
    equivalents:selected.filter(o=>o.alternatives).length,
    options:pinOptions.map((pins,i)=>({a:ctx.p.left.pins[i].number,targets:[...pins]}))};
}
function explain(ctx,witness){
  const {p,edges}=ctx,reverse=witness.side==='B';
  const [source,target]=reverse?[p.right,p.left]:[p.left,p.right];
  const nums=new Set(witness.required.flatMap(g=>g.pins??[g.pin]));
  const details=[];
  source.pins.forEach((pin,i)=>{
    if(!nums.has(pin.number))return;
    const candidates=target.pins.map((other,j)=>{
      const e=reverse?edges[j][i]:edges[i][j];
      const why=e.issues.filter(v=>v.level!=='pass');
      const rank=!why.length?0:why.some(r=>['LOGIC_MARGIN','VOLTAGE_RANGE','OVER_BUDGET','SERVICE_MISMATCH'].includes(r.code))?1:
        why.some(r=>r.code==='LOCK')?2:3;
      return {pin:other.number,net:other.net,why,rank};
    }).sort((a,b)=>a.rank-b.rank);
    details.push({side:witness.side,pin:pin.number,net:pin.net,candidates:candidates.slice(0,4).map(({rank,...other})=>other)});
  });
  return details;
}
function wirePlan(ctx,pairs){
  const {p}=ctx,old=currentWire(p,'a');
  const reserved=new Set(p.wires.map(w=>w.id)),used=new Set();
  const matches=new Map(pairs.map(([i,j])=>[p.left.pins[i].number,p.right.pins[j].number]));
  const wires=p.left.pins.map((pin,i)=>{
    const a=pin.number,b=matches.get(a)??null,existing=old.get(a);
    if(existing){used.add(existing.id);return {...existing,b};}
    let id=String(i+1);
    while(reserved.has(id)||used.has(id))id='N'+id;
    used.add(id);
    return {id,a,b};
  });
  // Keep a B-only physical lock on an intentionally unused contact.
  wires.push(...p.wires.filter(w=>w.locked&&w.a===null));
  const result=normalizeProject({...p,wires});
  const originalIndex=new Map(p.wires.map((w,i)=>[w.id,i]));
  result.wires.sort((x,y)=>(originalIndex.get(x.id)??Infinity)-(originalIndex.get(y.id)??Infinity));
  return result;
}
function topology(proposed,externalReturn){
  const problems=[],joined=inspect(proposed).current.rows.filter(row=>row.a&&row.b);
  if(!joined.length)return [mark('NO_GOAL','没有需要接通的针脚，请标记必接功能或指定针位')];
  const ground=joined.some(r=>r.a.role==='gnd'&&r.b.role==='gnd');
  if(!externalReturn&&!ground&&joined.some(r=>['load','supply','tx','rx','in','out'].includes(r.a.role)))
    problems.push(mark('RETURN_PATH','未找到参考地或电源回线，请将回流针设为必接，或明确确认独立回路'));
  const diffs=new Map();
  for(const {a,b} of joined)if(differential(a.role)){
    const service=a.service??'';
    if(!diffs.has(service))diffs.set(service,{pos:new Set(),neg:new Set()});
    diffs.get(service)[a.role==='diff+'?'pos':'neg'].add(JSON.stringify([a.net,b.net]));
  }
  for(const [name,{pos,neg}] of diffs)if(pos.size!==1||neg.size!==1)
    problems.push(mark('PAIR_INCOMPLETE',(name||'差分接口')+' 需要一对明确的正负网络，多路差分请分别标明通道'));
  return problems;
}

/** Two-stage exact cover: choose physical contacts within a pair of nets,
 * then cover mandatory nets on both boards. Minimize populated cores first.
 * Existing pin order is a tiebreaker only within one electrical assignment.
 * A physically convenient permutation cannot resolve functional ambiguity. */
export function planConnection(data,{fixed=[],externalReturn=false}={}){
  if(typeof externalReturn!=='boolean')throw Error('外部回路声明必须为布尔值');
  const p=normalizeProject(data),{left,right}=p;
  if(Math.max(left.pins.length,right.pins.length)>64)throw Error('自动配线每端支持 1 至 64 个针脚');
  const locks=constraints(p,fixed),ctx={p,a:groupPins(left,locks.left),b:groupPins(right,locks.right),
    needA:left.pins.map(pin=>requiredOrFixed(pin,locks.left)),needB:right.pins.map(pin=>requiredOrFixed(pin,locks.right)),
    edges:contacts(p,locks)};
  const start=inspect(p).current;
  const base={format:'boardlink-connect/1',original:p,conditions:{fixed:structuredClone(fixed),externalReturn},
    before:{status:start.status,totals:start.totals},scope:connectScope};
  const stop=(state,problems,extra={})=>({...base,state,status:state==='blocked'?'conflict':'pending',problems,...extra});
  const missing=[],mixed=[];
  for(const [side,groups] of [['A',ctx.a],['B',ctx.b]])for(const group of groups){
    if(group.mixed&&group.mandatory)mixed.push(mark('NET_DECLARATION',side+' 端同网 '+group.net+' 存在不同的电气声明，请先核对'));
    for(const pin of group.pins)if(pin.required===null&&pin.role!=='nc')
      missing.push(mark('REQUIRED_UNKNOWN',side+'.'+pin.number+' '+(pin.net||'空网络')+' 未声明必接性'));
  }
  if(mixed.length)return stop('incomplete',mixed);
  const strict=solve(ctx);
  if(!strict.feasible){
    const maybe=solve(ctx,true);
    if(!maybe.feasible){
      const w=maybe.witness,label=w.kind==='pin'?'针脚':'网络';
      const explanation=w.kind==='net'?'逐针能接，但会把独立板内网络并在一起。':'';
      return stop('blocked',[mark('CONTACT_SHORTAGE',explanation+w.side+' 端 '+w.required.length+' 个必接'+label+
        '仅有 '+w.available.length+' 个可用的对侧'+label+'，无法一对一接通')],{witness:w,details:explain(ctx,w)});
    }
    const needs=maybe.pairs.flatMap(([i,j])=>ctx.edges[i][j].issues.filter(t=>t.level==='pending').map(t=>
      mark(t.code,'A.'+left.pins[i].number+' ↔ B.'+right.pins[j].number+'　'+t.message)));
    return stop('incomplete',[...missing,...needs],{provisional:true});
  }
  if(missing.length)return stop('incomplete',missing);
  const stats={minimumCores:strict.cost,options:strict.options,equivalentGroups:strict.equivalents};
  if(strict.distinct.length)return stop('ambiguous',[mark('AMBIGUOUS','有不同功能网络可以满足同样的最少芯数。请指定针位或给两端填写相同的功能标识。')],
    {...stats,alternatives:strict.distinct});
  const project=wirePlan(ctx,strict.pairs),result=inspect(project).current;
  const problems=topology(project,externalReturn);
  if(problems.length)return stop('incomplete',problems,stats);
  if(result.status!=='pass')throw Error('候选没有通过独立逐芯复查');
  for(const w of p.wires.filter(w=>w.locked)){
    const after=project.wires.find(row=>row.id===w.id);
    if(!after?.locked||after.a!==w.a||after.b!==w.b)throw Error('候选改变了锁定线芯');
  }
  const links=result.rows.filter(r=>r.a&&r.b).map(r=>({core:r.id,a:r.a.number,b:r.b.number,
    netA:r.a.net,netB:r.b.net,roleA:r.a.role,roleB:r.b.role,service:r.a.service??'',locked:!!r.wire.locked,
    reasons:r.items.map(q=>q.message)}));
  const unused=(side,board)=>board.pins.filter(pin=>!links.some(r=>r[side]===pin.number)).map(detail);
  const spare={a:unused('a',left),b:unused('b',right)};
  const same=links.every(l=>l.a===l.b),full=!spare.a.length&&!spare.b.length;
  const mode=full?(same?'straight':'cross'):'selective';
  const old=currentWire(p,'a'),moved=links.filter(w=>old.get(w.a)?.b!==w.b).length;
  return {...base,...stats,state:'ready',status:'pass',mode,links,spare,moved,project,verified:result.totals,problems:[]};
}

export function emptyPair(title,left,right){
  return normalizeProject({schema:SCHEMA,title,left,right,wires:[]});
}
