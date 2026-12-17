import {clean,record,readNetlist} from './netlist.mjs';
import {normalizeSystem,SYSTEM_SCHEMA} from './system.mjs';

export const BINDING_SCHEMA='boardlink-bindings/1';
export const emptySystem=(title='自定义装配')=>({schema:SYSTEM_SCHEMA,title,boards:[],harnesses:[]});
export function pinIdentity(p){return JSON.stringify([p.number,p.net]);}
export function matchBoard(board,source){
  if(!record(board)||!Array.isArray(board.ports)||!board.ports.length)throw Error('请先选择一个以上的连接器');
  const parsed=readNetlist(source.netlist);
  const changes=[];
  const ports=board.ports.map(port=>{
    const comp=parsed.components.find(c=>c.ref===port.ref);
    if(!comp)throw Error(board.id+' 缺少原有连接器 '+port.ref+'，请重新绑定');
    const base=new Map(port.pins.map(p=>[String(p.number),p]));
    const pins=comp.pins.map(p=>{
      const old=base.get(p.number);base.delete(p.number);
      if(old&&pinIdentity(old)===pinIdentity(p))return {...old,net:p.net,number:p.number};
      changes.push({pin:board.id+'/'+comp.ref+'.'+p.number,kind:old?'net':'added',before:old?.net??null,after:p.net});
      // A changed pin must never inherit direction, role, voltage or supply limits.
      return {...p,role:'unknown',required:null,voltage:null};
    });
    for(const p of base.values())changes.push({pin:board.id+'/'+comp.ref+'.'+p.number,kind:'removed',before:p.net,after:null});
    return {ref:comp.ref,pins};
  });
  return {board:{id:board.id,name:board.name,ports,source:source.sha256},changes};
}
export function patchAssembly(system,updates,{allowDrift=false}={}){
  const current=normalizeSystem(system);
  if(!record(updates)||!Object.keys(updates).length)throw Error('没有可绑定的工程');
  for(const id of Object.keys(updates))if(!current.boards.some(b=>b.id===id))throw Error('多余的板卡绑定 '+id);
  const modifications=[];
  const boards=current.boards.map(b=>{
    if(!Object.hasOwn(updates,b.id))return b;
    const {board,changes}=matchBoard(b,updates[b.id]);
    modifications.push(...changes);
    return board;
  });
  if(modifications.length&&!allowDrift){
    const names=modifications.slice(0,8).map(x=>x.pin+' '+(x.before??'—')+' → '+(x.after??'—'));
    throw Error('工程针脚与声明不同，拒绝沿用旧参数。请重新确认 '+names.join('，'));
  }
  const project=normalizeSystem({...current,boards});
  return {project,changes:modifications};
}
export function bindingManifest(data){
  if(!record(data)||data.schema!==BINDING_SCHEMA||!record(data.bindings))throw Error('整机输入需要 boardlink-bindings/1 清单');
  const template=normalizeSystem(data.template),keys=Object.keys(data.bindings);
  if(!keys.length||keys.some(k=>!template.boards.some(b=>b.id===k)))throw Error('清单包含未定义的板卡编号或没有工程绑定');
  const entries=keys.map(id=>{
    const item=data.bindings[id];
    if(!record(item)||(!item.netlist&&!item.project))throw Error(id+' 需要网表或工程路径');
    const path=(k,ext)=>{if(!item[k])return undefined;
      const name=clean(item[k],id+' '+k,2048);
      if(ext&&!name.toLowerCase().endsWith(ext))throw Error(id+' 需要 '+ext+' 目录工程索引');
      return name;
    };
    const netlist=path('netlist'),project=path('project','.eprj3');
    if(netlist?.toLowerCase().endsWith('.eprj3'))throw Error('请把 .eprj3 路径写在 project 中');
    return {id,netlist,project,schematic:item.schematic?clean(item.schematic,'原理图名'):undefined};
  });
  return {template,entries};
}

export function draftBoard(parsed,{id,name,refs,source,passive=false,template}){
  if(!Array.isArray(refs)||!refs.length||new Set(refs).size!==refs.length)throw Error('至少选择一个连接器，且不可重复');
  const ports=refs.map(ref=>{
    const part=parsed.components.find(c=>c.ref===ref);
    if(!part)throw Error('网表缺少 '+ref);
    const old=template?.ports.find(p=>p.ref===ref);
    return {ref,pins:part.pins.map(pin=>{
      const prior=old?.pins.find(p=>pinIdentity(p)===pinIdentity(pin));
      if(prior)return {...prior};
      return passive?{...pin,role:'passive',required:true}:{...pin};
    })};
  });
  const label=clean(id,'板卡编号',60);
  if(!/^[\p{L}\p{N}_+-]+$/u.test(label))throw Error('编号仅可用字母、数字、汉字、下划线、加减号');
  return {id:label,name:clean(name,'板名',100),ports,...(source?{source}:{})};
}
export function portMap(system){
  return new Map(system.boards.flatMap(b=>b.ports.map(port=>[b.id+'/'+port.ref,{...port,unit:b.id,name:b.name}])));
}
export function newHarness(system,{id,from,to,order='number'}){
  const ports=portMap(system),a=ports.get(from),b=ports.get(to),label=clean(id,'线束编号',60);
  if(!/^[\p{L}\p{N}_+-]+$/u.test(label))throw Error('线束编号仅可用字母、数字、汉字、下划线、加减号');
  if(!a||!b||from===to)throw Error('请选择两个不同端口');
  if(system.harnesses.some(h=>[h.from,h.to].some(k=>[from,to].includes(k))))throw Error('端口正被其他线束使用');
  if(system.harnesses.some(h=>h.id===label))throw Error('线束编号重复');
  if(!['number','ordinal','reverse','empty'].includes(order))throw Error('未知的初始线序');
  const numbers=b.pins.map(p=>p.number),used=new Set(numbers);
  const seq=order==='reverse'?numbers.slice().reverse():numbers;
  const wires=a.pins.map((pin,i)=>{
    const dest=order==='number'?(used.has(pin.number)?pin.number:null):order==='empty'?null:seq[i]??null;
    return {id:String(i+1),a:pin.number,b:dest,locked:false};
  });
  return {id:label,from,to,wires};
}
