import {readNetlist,record,clean} from './netlist.mjs';
import {normalizeSystem} from './system.mjs';

export const check=(ok,label)=>{if(!ok)throw Error('RS-485 · '+label);};
export const list=(a,lo,hi,name)=>{
  check(Array.isArray(a)&&a.length>=lo&&a.length<=hi,name+' 数量须为 '+lo+'–'+hi);
  return a;
};
export const named=(x,allowed,what)=>{
  check(record(x),what+' 需要对象');
  for(const k of Object.keys(x))check(allowed.includes(k),what+' 未知字段 '+k);
  return x;
};
export function token(x,what){
  const label=clean(x,what,60);
  check(/^[\p{L}\p{N}_+-]+$/u.test(label),what+' 无效 '+label);
  return label;
}
export const positive=(v,label,cap=1e6)=>{
  check(Number.isFinite(v)&&v>0&&v<=cap,label+' 须为正数且不超过 '+cap);
  return v;
};
const flag=(x,name)=>{
  check(x===undefined||typeof x==='boolean',name+' 需要布尔值');
  return x===true;
};
export const busFormat='boardlink-rs485/1';
export const legLabels=Object.freeze({p:'差分正端',n:'差分负端',g:'公共地',v:'供电',other:'未识别'});
export const transport=(a,b)=>a===b&&a!=='other';
const qty=(v,t)=>v==null?null:clean(v,t,200,true);
export function busNetlist(input){
  const raw=typeof input==='string'?JSON.parse(input.replace(/^\uFEFF/,'')):input;
  const parsed=readNetlist(raw);
  check(parsed.warnings.length===0,'网表有缺少位号或引脚的器件，请先核对');
  const values=new Map();
  for(const item of Object.values(raw.components)){
    const ref=clean(item.props?.Designator??item.designator??item.Designator,'位号',80);
    values.set(ref,{name:qty(item.props?.Name??item.name??item.props?.Value,'器件名'),
      value:qty(item.props?.Value??item.value,'器件值')});
  }
  return {version:parsed.version,components:parsed.components.map(c=>({designator:c.ref,...values.get(c.ref),
    pins:c.pins.map(({number,net})=>({number,net}))}))};
}

// Accept single resistor values, including IEC decimal notation. Do not
// treat the power rating, a package code, or a generic part number as ohms.
export function ohms(value){
  if(typeof value!=='string')return null;
  const s=value.trim().replaceAll('Ω','Ω').replace(/([\d.][kKM])\s*Ω(?=\s|$)/,'$1');
  const m=/^(\d+(?:\.\d+)?)(?:\s*([kKMRrΩ])(\d*)|(?:\s*ohms?))?(?=$|\s)/i.exec(s);
  if(!m||m[2]==='m'||m[1].includes('.')&&m[3])return null;
  if(m[0].length<s.length&&!m[2]&&!/ohms?/i.test(m[0])&&!/^\s+(?:±?\s*[\d.]+%|[\d.]+\s*W)(?:\s|$)/i.test(s.slice(m[0].length)))return null;
  const rest=s.slice(m[0].length).trim();
  if(rest&&!/^(?:(?:±\s*)?\d+(?:\.\d+)?\s*(?:%|W)(?:\s+|$))+$/i.test(rest))return null;
  const n=Number(m[1]+(m[3]?'.'+m[3]:''))*({K:1e3,M:1e6}[m[2]?.toUpperCase()]??1);
  return Number.isFinite(n)?n:null;
}

function station(def,netlist){
  named(def,['id','name','transceiver','ports','feed','unfitted'],'节点');
  const id=token(def.id,'板卡编号'),name=clean(def.name??id,'站名',100);
  const byRef=new Map(netlist.components.map(p=>[p.designator,p]));
  const get=(k,label)=>{
    const value=byRef.get(k);
    check(value,id+' 未找到'+label+' '+k);return value;
  };
  const at=(chip,n)=>{
    const pin=chip.pins.find(p=>p.number===String(n));
    check(pin?.net,id+'/'+chip.designator+'.'+n+' 未接入有效网络');return pin.net;
  };
  const t=named(def.transceiver,['ref','model','positive','negative','common'],id+' 收发器');
  const ref=token(t.ref,'收发器位号'),chip=get(ref,'收发器');
  if(t.model!==undefined)check(chip.name===t.model,id+'/'+ref+' 型号与已确认的引脚表不一致，请重新核对正负端');
  const terminal={p:token(t.positive,'正端'),n:token(t.negative,'负端'),g:token(t.common,'公共地')};
  const nets=Object.fromEntries(Object.entries(terminal).map(([leg,n])=>[leg,at(chip,n)]));
  let feed=null;
  if(def.feed!==undefined){
    feed=named(def.feed,['ref','number','role','voltage','maxMa','drawMa'],id+' 供电');
    nets.v=at(get(token(feed.ref,'供电参考位号'),'供电参考件'),token(feed.number,'供电参考针'));
    check(['load','supply','passive'].includes(feed.role),id+' 请说明本板的主干供电方向');
    if(feed.role==='load')check(feed.maxMa===undefined,id+' 负载不能填写源端上限');
    if(feed.role==='supply')check(feed.drawMa===undefined,id+' 电源不能填写负载电流');
    if(feed.role==='passive')check(['voltage','maxMa','drawMa'].every(k=>feed[k]===undefined),id+' 无源转接请勿声明负载');
  }
  check(new Set(Object.values(nets)).size===Object.keys(nets).length,id+' 板内的正端、负端、地或供电互相短接，请先核对原理图');
  const classify=net=>Object.keys(nets).find(k=>nets[k]===net)??'other';
  const refs=list(def.ports,1,16,id+' 干线接口').map(k=>token(k,'连接器'));
  check(new Set(refs).size===refs.length&&!refs.includes(ref),id+' 接口重复或与芯片位号相同');
  const contacts=[],unfitted=list(def.unfitted??[],0,64,id+' 不装清单').map(v=>token(v,'不装位号'));
  check(new Set(unfitted).size===unfitted.length,id+' 不装位号重复');
  const bridges=[];
  for(const c of netlist.components){
    if(c.designator===ref||refs.includes(c.designator)||c.pins.length!==2)continue;
    const keys=c.pins.map(p=>classify(p.net));
    if(!keys.includes('p')||!keys.includes('n'))continue;
    const resistor=/^R(?:T|TERM)?[_-]?\d+$/i.test(c.designator);
    const value=c.value||c.name;
    bridges.push({ref:c.designator,station:id,value,ohm:resistor?ohms(value):null,
      kind:resistor?'resistor':'unknown',fitted:!unfitted.includes(c.designator)});
  }
  for(const d of unfitted)check(bridges.some(x=>x.ref===d),id+' 不装清单中的 '+d+' 未跨接两条差分线');
  let powerPin;
  const ports=refs.map(port=>{
    const item=get(port,'干线接口');
    const pins=item.pins.map(({net,number})=>{
      const leg=classify(net),key=id+'/'+port+'.'+number;
      const p={number,net,role:({p:'diff+',n:'diff-',g:'gnd',v:'passive',other:'unknown'})[leg],required:true};
      if(leg==='p'||leg==='n')p.service='RS485';
      if(leg==='v'&&!powerPin&&feed.role!=='passive'){
        const {role,voltage,maxMa,drawMa}=feed;powerPin=key;
        Object.assign(p,{role,voltage,maxMa,drawMa,service:'BUS-POWER'});
      }
      return p;
    });
    contacts.push({port:id+'/'+port,model:item.name,pins:item.pins.map(({net,number})=>({number,net,leg:classify(net)}))});
    return {ref:port,pins};
  });
  if(feed&&feed.role!=='passive')check(powerPin,id+' 主干连接器未接到声明的供电参考针');
  return {id,name,board:{id,name,ports},contacts,bridges,chip:{ref,model:chip.name,terminal,nets},powerPin:powerPin??null};
}

export function bindBus(config,netlists){
  named(config,['schema','title','impedanceOhm','tolerancePct','stations','cables','external'],'总线配置');
  check(config.schema===busFormat,'需要 '+busFormat+' 总线配置');
  const title=clean(config.title??'双线 RS-485 干线','总线名称',120);
  const impedanceOhm=positive(config.impedanceOhm,'线缆特性阻抗 Ω',1000),tolerancePct=config.tolerancePct;
  check(Number.isFinite(tolerancePct)&&tolerancePct>=0&&tolerancePct<=25,'请指定 0–25% 的终端匹配容差');
  const nodes=list(config.stations,2,64,'站点').map(def=>{
    check(record(def)&&record(netlists)&&Object.hasOwn(netlists,def.id),'站点缺少网表 '+(def?.id??''));
    return station(def,busNetlist(netlists[def.id]));
  });
  const byId=new Map(nodes.map(t=>[t.id,t]));
  check(byId.size===nodes.length&&Object.keys(netlists).every(id=>byId.has(id)),'板号重复或有额外网表');
  const ports=new Map(nodes.flatMap(n=>n.contacts.map(c=>[c.port,c])));
  const cables=list(config.cables,1,128,'干线线束').map(h=>{
    named(h,['id','from','to','wires','lengthM','loopOhm','dataPairs'],'线束');
    const id=token(h.id,'线束编号'),from=clean(h.from,'起点'),to=clean(h.to,'终点');
    check(ports.has(from)&&ports.has(to)&&from!==to,id+' 端口不存在或起止相同');
    const lengthM=positive(h.lengthM,id+' 长度 m',1e5);
    const loopOhm=h.loopOhm===undefined?null:positive(h.loopOhm,id+' 差分对直流往返电阻 Ω',1e4);
    const wires=list(h.wires,1,32,id+' 的线芯').map(w=>{
      named(w,['id','a','b','pair','lockA','lockB','allowed'],id+' 线芯');
      const allowed=w.allowed===undefined?null:list(w.allowed,1,4,id+' 允许分配的用途').slice();
      if(allowed)check(new Set(allowed).size===allowed.length&&allowed.every(k=>['p','n','g','v'].includes(k)),id+' 线芯用途须为 p、n、g 或 v 且不能重复');
      return {allowed,id:token(w.id,'芯号'),a:token(w.a,'A 端针号'),b:w.b===null?null:token(w.b,'B 端针号'),
        pair:w.pair==null?null:token(w.pair,'双绞对编号'),lockA:flag(w.lockA,'A 端锁定'),lockB:flag(w.lockB,'B 端锁定')};
    });
    const dataPairs=h.dataPairs===undefined?null:list(h.dataPairs,1,16,id+' 已核对的数据线对').map(k=>token(k,'双绞对编号'));
    if(dataPairs)check(new Set(dataPairs).size===dataPairs.length&&dataPairs.every(k=>wires.filter(w=>w.pair===k).length===2),
      id+' 已核对的数据线对须各含两根芯且不能重复');
    return {id,from,to,lengthM,loopOhm,wires,dataPairs};
  });
  const external=list(config.external??[],0,128,'外接并联终端').map(row=>{
    named(row,['station','id','ohm'],'外接终端');
    check(byId.has(row.station),'外接终端所在板不存在');
    return {station:row.station,ref:token(row.id,'外接终端名'),ohm:positive(row.ohm,'终端阻值'),kind:'external',fitted:true};
  });
  const bridges=[...nodes.flatMap(n=>n.bridges),...external];
  check(new Set(bridges.map(r=>r.station+'/'+r.ref)).size===bridges.length,'终端位号重复');
  const project=normalizeSystem({schema:'boardlink-system/1',title,boards:nodes.map(n=>n.board),
    harnesses:cables.map(h=>({id:h.id,from:h.from,to:h.to,wires:h.wires.map(w=>({id:w.id,a:w.a,b:w.b,locked:w.lockB}))}))});
  return {title,impedanceOhm,tolerancePct,nodes,ports,cables,bridges,project};
}
