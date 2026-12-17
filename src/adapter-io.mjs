import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {root} from './library.mjs';
import {readNetlist,parseJSON} from './netlist.mjs';
import {digest,readProject,snapshot} from './eda.mjs';

const base=join(root,'examples/adapters');
export const adapterNames=Object.freeze({'bridge-6':'六芯电源与串口转接板','signal-6':'六芯串口转接板','bridge-4':'四芯电源与信号转接板'});
export const adapterPath=id=>join(base,'eda',id,'BL-'+id+'.eprj3');
export function adapterLibrary(){
  const read=name=>parseJSON(readFileSync(join(base,name),'utf8'));
  const manifest=read('evidence/netlist-digests.json');
  return Object.entries(adapterNames).map(([id,name])=>{
    const a=read('evidence/'+id+'-check.json'),schematic=read('netlists/'+id+'-sch.json'),pcb=read('netlists/'+id+'-pcb.json');
    const sha256=digest(JSON.stringify(schematic)),d=manifest[id];
    if(!d||sha256!==d.sch||digest(JSON.stringify(pcb))!==d.pcb||d.project!==a.proof.before.sha256||
       !a.matching||!a.proof.sourceUnchanged||d.project!==a.proof.after.sha256)throw Error(id+' 转接板存档与原生读取记录不一致');
    return {id,name,schematic,pcb,sha256,projectSha256:a.proof.before.sha256,
      checks:{schematic:a.schematic,pcb:a.pcb},live:false};
  });
}
// The native PCB netlist includes one empty entry per footprint with a
// locating bore. Remove only one-to-one matches supported by observed
// unplated, round, copper-free holes. Schematic input stays strict.
export function electricalPcbNetlist(text,pads){
  if(!Array.isArray(pads))throw Error('缺少定位孔对应的专业版焊盘记录');
  const bodies=pads.filter(p=>p.number===''||p.plated===false);
  if(!bodies.length)return cleanAdapterNetlist(text);
  const data=parseJSON(text,'PCB 网表');
  const seen=new Set();
  for(const h of bodies){
    const [kind,d]=h.hole??[],[s,w,v]=h.shape??[];
    const matches=Object.values(data.components??{}).filter(c=>c?.props?.Designator===h.ref);
    const map=matches[0]?.pinInfoMap,p=map?.[''];
    if(!h.ref||seen.has(h.ref)||matches.length!==1||h.net!==''||h.number!==''||h.plated!==false||h.layer!==12||
        ![h.x,h.y,d,w,v].every(Number.isFinite)||d<=0||kind!=='ROUND'||s!=='ELLIPSE'||Math.abs(d-w)>.2||
        Math.abs(d-v)>.2||!p||p.number!==''||p.name!==''||p.net!==''||p.netName)
      throw Error('无法在 PCB 网表和专业版实读中唯一确认无网络的非金属化定位孔');
    seen.add(h.ref);
    delete map[''];
  }
  return cleanAdapterNetlist(data);
}
export function cleanAdapterNetlist(text){
  const parsed=readNetlist(text);
  if(parsed.warnings.length)throw Error('转接板网表有未标注或缺少针号的器件');
  return {version:parsed.version,components:parsed.components.map(c=>({designator:c.ref,
    pins:c.pins.map(p=>({number:p.number,net:p.net}))}))};
}
export async function loadAdapters({native=false,work,ids=Object.keys(adapterNames)}={}){
  const rows=native?[]:adapterLibrary(),records=[];
  for(const id of ids){
    if(!Object.hasOwn(adapterNames,id))throw Error('未找到转接板 '+id);
    const project=adapterPath(id);
    if(!native){
      const sample=rows.find(r=>r.id===id);
      if((await snapshot(project)).sha256!==sample.projectSha256)throw Error(id+' 工程摘要已改变，请用 --native 获取实际连接');
      records.push(sample);continue;
    }
    const r=await readProject(project,{work,views:{drc:true,pcbNetlist:true}});
    if(!r.views.pcb?.netlist)throw Error('未能取得 '+id+' 的 PCB 网表');
    const schematic=cleanAdapterNetlist(r.text),pcb=cleanAdapterNetlist(r.views.pcb.netlist);
    records.push({id,name:adapterNames[id],schematic,pcb,sha256:digest(r.text),live:true,proof:r.proof,
      projectSha256:r.proof.before.sha256,checks:{schematic:r.views.schematic.check,pcb:r.views.pcb.check}});
  }
  return records;
}
