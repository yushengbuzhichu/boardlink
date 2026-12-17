import {readFile} from 'node:fs/promises';
import {dirname,resolve,join} from 'node:path';
import {root} from './library.mjs';
import {readProject,digest} from './eda.mjs';
import {parseJSON,record,clean} from './netlist.mjs';
import {check,named,busNetlist} from './rs485-source.mjs';
import {bindingSchema,kitSchema,portableKit,stationIDs,fieldScenario,fieldScenarios} from './rs485-kit.mjs';

export const fieldFile=join(root,'examples/stations/field.json');
export const readBusJSON=async path=>parseJSON(await readFile(path,'utf8'),'总线输入');
const pathText=(raw,label)=>clean(raw,label,2048);
// Compare electrical data, not editor UUIDs, private project paths or
// annotation order. Keep component value and chip identity in the digest.
export function netSignature(netlist){
  return digest(JSON.stringify(busNetlist(netlist).components.map(c=>
    [c.designator,c.name,c.value||c.name,c.pins.map(p=>[p.number,p.net])])));
}
export async function loadBus(key,{native=false,work,onBoard,scenario}={}){
  const sample=key==='field',file=sample?fieldFile:resolve(key);
  check(!scenario||sample&&Object.hasOwn(fieldScenarios,scenario),'--scenario 仅适用于 field 的预置工况');
  const raw=await readBusJSON(file);
  if(raw?.schema===kitSchema){
    check(!native,'便携包没有工程路径，请用含 project 的绑定清单执行 --native');
    return {kit:portableKit(raw),proofs:null};
  }
  named(raw,['schema','config','bindings','meter','power'],'总线绑定');
  check(raw.schema===bindingSchema&&record(raw.bindings),'需要 '+bindingSchema+' 或 '+kitSchema);
  const abs=(v,label)=>resolve(dirname(file),pathText(v,label));
  const config=await readBusJSON(abs(raw.config,'总线配置'));
  const ids=stationIDs(config);
  check(ids.length===Object.keys(raw.bindings).length&&ids.every(id=>Object.hasOwn(raw.bindings,id)),'绑定表须逐一对应站点');
  const entries=ids.map(id=>{
    const e=named(raw.bindings[id],['project','netlist','schematic'],id+' 绑定');
    const target=abs(native?e.project:e.netlist,id+(native?' 缺少工程路径':' 缺少网表路径'));
    check(native===target.toLowerCase().endsWith('.eprj3'),id+' 请区分 .eprj3 工程和 JLCEDA 网表路径');
    return {id,target,schematic:e.schematic===undefined?undefined:pathText(e.schematic,'原理图名'),
      frozen:native&&e.netlist?abs(e.netlist,'离线网表'):null};
  });
  const data={schema:kitSchema,config,netlists:Object.create(null)},proofs=Object.create(null);
  for(const k of ['meter','power'])if(raw[k]!==undefined)data[k]=await readBusJSON(abs(raw[k],k));
  for(const {id,target,schematic,frozen} of entries){
    if(onBoard)onBoard(id);
    if(!native){data.netlists[id]=await readBusJSON(target);continue;}
    const snapshot=frozen?netSignature(await readBusJSON(frozen)):null;
    const live=await readProject(target,{work,schematic});
    const net=busNetlist(live.text),actual=netSignature(net),p=live.proof;
    check(!snapshot||snapshot===actual,id+' 实读网表、型号或器件值与离线基线不同，须先核对变更');
    data.netlists[id]=net;
    proofs[id]={version:p.version,mode:p.mode,editor:p.editor,pages:p.pages,consistent:p.consistent,
      sourceUnchanged:p.sourceUnchanged,sessionClosed:p.sessionClosed,projectSha256:p.before.sha256,
      afterSha256:p.after.sha256,netlistSha256:actual,offlineMatch:snapshot?true:null};
  }
  return {kit:sample?fieldScenario(data,scenario):portableKit(data),proofs:native?proofs:null};
}
