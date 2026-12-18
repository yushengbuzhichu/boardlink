import {readNetlist,record,clean} from './netlist.mjs';
import {normalizeBoard} from './engine.mjs';
import {emptyPair,planConnection} from './connect.mjs';

export const interfaceSchema='boardlink-interfaces/1';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
function fields(o,allowed,label){
  check(record(o),label+' 需要对象');
  for(const key of Object.keys(o))check(allowed.includes(key),label+' 未识别字段 '+key);
}
const connector=/^(?:J|P|CN|CON|X|H|XS|XP|JP|HDR)[_-]?\d/i;
export const connectorLike=ref=>connector.test(ref);

// Model names are needed only to validate explicit anchor declarations.
// No library paths, author fields, user names or component UUIDs are returned.
export function interfaceNetlist(raw){
  const parsed=readNetlist(raw);
  check(!parsed.warnings.length,'存在无法解析的器件，不能据此排除接口。请先核对网表。');
  const models=new Map(Object.values(raw.components).map(c=>[
    String(c.props?.Designator??c.designator??c.Designator).trim(),c.props?.Name??c.name
  ]));
  return {version:parsed.version,components:parsed.components.map(c=>{
    const value=models.get(c.ref),name=value==null?'':clean(value,'型号',260,true);
    return {designator:c.ref,name,pins:c.pins.map(({number,net})=>({number,net}))};
  })};
}

function anchorContact(raw,index,parts,side){
  const where=side+' 端功能 '+(index+1);
  fields(raw,['ref','number','net','model','role','service','voltage','logic','maxMa','drawMa','contacts'],where);
  const ref=clean(raw.ref,where+' 位号',80),number=clean(raw.number,where+' 针号',64);
  const part=parts.get(ref),key=side+'/'+ref+'.'+number;
  check(part,key+' 的参考器件不存在');
  const contact=part.pins.find(p=>p.number===number);
  check(contact?.net,key+' 未接入已命名网络');
  const net=contact.net;
  if(raw.model!==undefined)check(clean(raw.model,'参考型号',260)===part.name,key+' 型号发生变化，请重新核对器件引脚表');
  if(raw.net!==undefined)check(clean(raw.net,'基线网络',512)===net,key+' 实际网络 '+net+' 与已声明网络不同，不能沿用旧定义');
  const contacts=raw.contacts??1;
  check(Number.isInteger(contacts)&&contacts>=1&&contacts<=64,key+' 要求的触点数应为 1 至 64');
  const {pins:[pin]}=normalizeBoard({name:side,ref,pins:[{...raw,number,net,required:true}]});
  check(pin.role!=='unknown'&&pin.role!=='nc',key+' 需要确认用途和电气方向');
  return {ref,number,net,model:part.name,contacts,pin};
}

export function discoverPorts(spec,data,side,forcedRef){
  fields(spec,['name','signals','refs','project','netlist','schematic'],side+' 端');
  const name=clean(spec.name,'板名',100),netlist=interfaceNetlist(data.netlist);
  const parts=new Map(netlist.components.map(c=>[c.designator,c]));
  check(Array.isArray(spec.signals)&&spec.signals.length>=1&&spec.signals.length<=64,side+' 端需要 1 至 64 条功能声明');
  const anchors=spec.signals.map((x,i)=>anchorContact(x,i,parts,side));
  const nets=new Map(anchors.map(a=>[a.net,a]));
  check(nets.size===anchors.length,side+' 端多个功能落在同一网络，请检查原理图。并联触点数请用 contacts 声明');
  check(anchors.reduce((sum,v)=>sum+v.contacts,0)<=64,side+' 端所需触点超过 64 个');
  let refs=spec.refs??[...parts.keys()].filter(connectorLike);
  check(Array.isArray(refs)&&refs.length>0&&refs.length<=64,side+' 端请用 refs 指定 1 至 64 个连接器位号');
  refs=refs.map(x=>clean(x,side+' 端连接器',80));
  check(new Set(refs).size===refs.length&&refs.every(r=>parts.has(r)),side+' 端含重复或不存在的连接器');
  if(forcedRef!==undefined){
    check(refs.includes(forcedRef),side+' 端所选连接器不在候选列表中');refs=[forcedRef];
  }
  const ports=refs.map(ref=>{
    const {name:model,pins}=parts.get(ref);
    const need=anchors.map(a=>{
      const available=pins.filter(p=>p.net===a.net).map(p=>p.number);
      return {ref:a.ref,number:a.number,net:a.net,contacts:a.contacts,available,short:Math.max(0,a.contacts-available.length)};
    });
    const missing=need.reduce((s,e)=>s+e.short,0);
    const result={ref,model,count:pins.length,need,missing,eligible:!missing&&pins.length<=64};
    if(pins.length>64)result.note='端口超过 64 针，请拆分接口';
    if(!result.eligible)return result;
    const used=new Map();
    const declared=pins.map(p=>{
      const a=nets.get(p.net);
      // A pin outside the requested functions must remain open in this
      // connection. This is a wiring constraint, not a claim about the chip.
      if(!a)return {...p,role:'nc',required:false};
      const count=(used.get(p.net)??0)+1;used.set(p.net,count);
      return {...a.pin,number:p.number,required:count<=a.contacts};
    });
    result.board=normalizeBoard({name,ref,pins:declared,source:data.source});
    return result;
  });
  ports.sort((a,b)=>a.missing-b.missing||a.count-b.count);
  return {name,components:parts.size,anchors,ports};
}

export function scanInterfaces(input,sources,{from,to}={}){
  fields(input,['schema','title','left','right','externalReturn'], '互联需求');
  check(input.schema===interfaceSchema,'需要 '+interfaceSchema+' 格式的互联需求');
  const title=clean(input.title??'按功能寻找双板接口','任务标题',160);
  if(input.externalReturn!==undefined)check(typeof input.externalReturn==='boolean','外部回路声明必须为布尔值');
  const left=discoverPorts(input.left,sources.left,'A',from),right=discoverPorts(input.right,sources.right,'B',to);
  const a=left.ports.filter(x=>x.eligible),b=right.ports.filter(x=>x.eligible);
  check(a.length*b.length<=128,'能覆盖需求的接口组合较多，请通过 refs 或 --from、--to 缩小范围');
  const candidates=[],ready=[];
  for(const x of a)for(const y of b){
    const r=planConnection(emptyPair(title,x.board,y.board),{externalReturn:input.externalReturn});
    const record={from:x.ref,to:y.ref,state:r.state,status:r.status,minimumCores:r.minimumCores??null,
      mode:r.mode??null,problems:r.problems};
    candidates.push(record);if(r.state==='ready')ready.push(record);
  }
  const selected=ready.length===1?ready[0]:candidates.length===1?candidates[0]:null;
  const pair=selected?planConnection(emptyPair(title,a.find(p=>p.ref===selected.from).board,b.find(p=>p.ref===selected.to).board),
    {externalReturn:input.externalReturn}):null;
  const state=pair?.state??(ready.length>1?'choose':candidates.some(c=>c.status==='pending')?'incomplete':
    [...left.ports,...right.ports].some(p=>p.note&&!p.missing)?'incomplete':'blocked');
  const status=pair?.status??(state==='blocked'?'conflict':'pending');
  const summary=side=>({...side,ports:side.ports.map(({board,...rest})=>rest)});
  const notes=ready.length>1?'多个端口组合满足同一目标，请明确选择要占用的连接器。':
    candidates.length?'请核对各组合的电气结论，补充缺项或选择端口查看明细。':'没有一对端口同时覆盖全部功能和触点数量。请核对需要的供电、回线和通道。';
  return {format:'boardlink-port-scan/1',title,state,status,left:summary(left),right:summary(right),
    combinations:left.ports.length*right.ports.length,candidates,matched:ready.length,choice:selected,pair,
    ...(pair?.project?{project:pair.project}:{}),problems:pair?.problems??[{code:'PORT_SELECTION',message:notes}]};
}
