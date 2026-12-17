import {check,named,busNetlist,busFormat,list,token} from './rs485-source.mjs';
import {record} from './netlist.mjs';

export const kitSchema='boardlink-rs485-kit/1';
export const bindingSchema='boardlink-rs485-bindings/1';
export const readingSchema='boardlink-rs485-readings/1';
export const fieldScenarios=Object.freeze({
  normal:'正确装配',crossed:'两段反接',sealed:'反接端已封胶',split:'拆散双绞对',misplaced:'末端电阻装在中间',
  extra:'漏拔临时终端',sag:'源端跌至 9.7 V'
});

export function stationIDs(config){
  check(config?.schema===busFormat,'需要 '+busFormat+' 主干配置');
  const ids=list(config.stations,2,64,'站点').map(s=>token(s?.id,'站点编号'));
  check(new Set(ids).size===ids.length,'站点编号重复');
  return ids;
}

export function portableKit(raw){
  named(raw,['schema','config','netlists','meter','power'],'便携总线数据');
  check(raw.schema===kitSchema&&record(raw.netlists),'请输入 '+kitSchema+' 和各站 JLCEDA 网表');
  const ids=stationIDs(raw.config);
  check(ids.length===Object.keys(raw.netlists).length&&ids.every(id=>Object.hasOwn(raw.netlists,id)),'网表列表与站点编号不符');
  for(const k of ['meter','power'])check(raw[k]===undefined||record(raw[k]),k+' 需要配置对象');
  return {schema:kitSchema,config:structuredClone(raw.config),
    netlists:Object.fromEntries(ids.map(id=>[id,busNetlist(raw.netlists[id])])),
    ...(raw.meter?{meter:structuredClone(raw.meter)}:{}),...(raw.power?{power:structuredClone(raw.power)}:{})};
}

export function fieldScenario(raw,scenario='normal'){
  check(Object.hasOwn(fieldScenarios,scenario),'未知示例工况 '+scenario);
  const kit=portableKit(raw),c=kit.config;
  check(c.cables.length===2&&c.cables[0].id==='W1'&&c.cables[1].id==='W2'&&
    c.stations.map(s=>s.id).join(',')==='CTRL,LINE,END','预置工况仅适用于原始三站示例');
  if(scenario==='crossed'||scenario==='sealed')for(const h of c.cables){
    const a=h.wires[2],b=h.wires[3];[a.b,b.b]=[b.b,a.b];
    if(scenario==='sealed')a.lockB=b.lockB=true;
  }
  if(scenario==='split'){
    const w=c.cables[0].wires;
    [w[2].pair,w[5].pair]=[w[5].pair,w[2].pair];
    for(const k of [2,5]){w[k].lockA=false;w[k].lockB=false;}
    // The example explicitly permits the swapped cores to be returned
    // to data and ground service. The physical pair labels remain fixed.
    w[2].allowed=['g','p'];w[5].allowed=['p','g'];
    // Core W1:6 moves from return to data. Keep only the seven physical
    // power/return contingencies common to both assignments in this demo.
    kit.power.watch=kit.power.watch.filter(k=>k!=='W1:6');
  }
  if(scenario==='misplaced'||scenario==='extra'){
    if(scenario==='misplaced')c.stations[2].unfitted=['R3'];
    c.external.push({id:'PLUG',station:'LINE',ohm:120});
  }
  if(scenario==='sag')c.stations[0].feed.voltage[0]=9.7;
  return kit;
}

export function readObservations(raw){
  named(raw,['schema','source','readings'],'测阻记录');
  check(raw.schema===readingSchema&&['simulation','bench'].includes(raw.source),'请标明读数来自 simulation 示例或 bench 自录');
  check(record(raw.readings)&&Object.keys(raw.readings).length>0,'测阻记录至少填写一站');
  return {schema:readingSchema,source:raw.source,readings:{...raw.readings}};
}
