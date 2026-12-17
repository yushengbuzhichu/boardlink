import { readNetlist } from './netlist.mjs';
import { normalizeSystem, SYSTEM_SCHEMA } from './system.mjs';

export const rigNames=['v1','v2','locked','sealed','overload','unknown','crossed','redundant'];
export function boardIds(variant){
  if(variant==='redundant')return {CTRL:'control-9',HUB:'hub-9',DRV:'motor-v1',SEN:'sense-5'};
  return {CTRL:'control-8',HUB:'hub-3',DRV:['v2','locked','sealed'].includes(variant)?'motor-v2':'motor-v1',SEN:'sense-5'};
}
// Adding H1.9 changes the harness itself. The revision comparison is
// deliberately restricted to boards on an unchanged wire set.
export const comparisonRig=(data,key)=>key==='redundant'?null:assembleRig(data,'v1');
export const rigSources=key=>[...new Set([...Object.values(boardIds(key)),...(key==='redundant'?[]:Object.values(boardIds('v1')))])];
export function assembleRig(data,variant='v2') {
  if(!rigNames.includes(variant))throw new Error('整机工况不存在');
  const {spec,netlists,sources}=data;
  const ids=Object.values(boardIds(variant));
  const boards=ids.map(id=>{
    const info=spec.revision[id],parts=readNetlist(netlists[id]).components;
    return {id:info.id,name:info.name,source:sources?.[id],ports:Object.entries(info.ports).map(([ref,decl])=>{
      const part=parts.find(p=>p.ref===ref);
      if(!part|| (decl!=='passive'&&decl.length!==part.pins.length))throw new Error(id+' '+ref+' 针数与接口定义不符');
      const pins=part.pins.map(p=>{
        if(decl==='passive')return {...p,role:'passive',required:true};
        const row=decl[Number(p.number)-1];
        if(!row||row[0]!==p.net)throw new Error(ref+'.'+p.number+' 与网表不一致，需更新声明');
        const [,role,voltage,service,amps]=row;
        const pin={...p,role,voltage,service,required:true};
        if(role==='supply')pin.maxMa=amps;
        if(role==='load')pin.drawMa=amps;
        if(id==='sense-5'&&p.number==='1'){
          if(variant==='overload')pin.drawMa=380;
          if(variant==='unknown')pin.drawMa=null;
        }
        return pin;
      });
      return {ref,pins};
    })};
  });
  const harnesses=spec.cables.map(([id,from,to,n])=>({id,from,to,wires:Array.from({length:variant==='redundant'&&id==='H1'?9:n},(_,i)=>{
    const a=String(i+1);
    const b=variant==='crossed'&&id==='H1'?({3:'6',6:'3'}[a]??a):a;
    return {id:a,a,b,locked:id==='H2'&&(variant==='sealed'||variant==='locked'&&i===0)};
  })}));
  return normalizeSystem({schema:SYSTEM_SCHEMA,title:spec.title,boards,harnesses});
}
