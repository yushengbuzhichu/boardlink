import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual as same} from 'node:util';
import {snapshot,digest} from './eda.mjs';
import {root} from './library.mjs';
import {readStationChange} from './station-key-change.mjs';
import {assessBus} from './rs485-review.mjs';
import {bindingSchema} from './rs485-kit.mjs';
import {checkSeat} from './keying-sites.mjs';
import {fieldModels} from './keying-field.mjs';
import {assessKeying} from './keying.mjs';

const kinds={CTRL:'master',LINE:'relay',END:'end'};
const json=x=>JSON.stringify(x,null,2)+'\n';
const base=join(root,'examples/stations');
export function requireFieldBuild(report){
  checkSeat(report.applied&&report.status==='pass','先采用通过复查的选型方案，再生成工程');
  const selected=report.search.choices.find(t=>t.id===report.selected);
  checkSeat(selected?.changes.some(t=>t.boardChange),'没有需要修改的板座');
  const p=report.profile.seats;
  checkSeat(p.length===4&&['CTRL/J2','LINE/J1','LINE/J2','END/J1'].every(id=>
    p.some(t=>t.port===id&&t.pin1==='bottom'&&t.cavities.join(',')==='1,2,3,4,5,6'&&/^bni-[abc]$/.test(t.family))),
    '原生改版仅支持三站的四个六针 BNI 接口，须保留实际孔序及朝向');
  return selected.changes.filter(t=>t.boardChange).map(t=>({...t,family:p.find(s=>s.port===t.port).family}));
}

// The only source for automatic regeneration is the built-in, previously
// audited board set. Other projects can use the analysis and a proposed BOM.
export async function buildKeyedField({dir,work,report,kit,proofs}){
  const changes=requireFieldBuild(report);
  const original=assessBus(kit);
  checkSeat(original.status==='pass'&&same(original.current.bus.project,report.project),'三站电气、终端或供电复核未通过');
  const model=fieldModels(original.current.bus);
  assessKeying(report.project,report.originalProfile,{models:model});
  const files={},written=new Set(),boards=[],sources={},next=structuredClone(kit);
  const config={schema:bindingSchema,config:'trunk.json',bindings:{},meter:'meter.json',power:'power.json'};
  for(const [station,kind] of Object.entries(kinds)){
    const name='BL-field-'+kind+'.eprj3',prefix='eda/'+kind+'/',folder=join(base,'eda',kind);
    const baseline=await snapshot(join(folder,name));
    const frozen=JSON.parse(await readFile(join(base,'evidence',kind+'-checks.json'),'utf8'));
    const p=proofs?.[station];
    checkSeat(p?.sourceUnchanged&&p.sessionClosed&&p.consistent&&p.offlineMatch&&p.projectSha256===baseline.sha256&&
      p.afterSha256===baseline.sha256&&same(baseline,frozen.proof.before),station+' 原生基准未核实或读取后有变化');
    const edits=changes.filter(t=>t.port.startsWith(station+'/'));
    let entry=name;
    if(edits.length){
      const x=await readStationChange(join(dir,prefix),station,edits,work);
      entry=x.bundle.entry;
      for(const [key,data] of Object.entries(x.bundle.files)){
        files[prefix+key]=data;written.add(prefix+key);
      }
      next.netlists[station]=x.sch;
      const e='evidence/'+kind+'-';
      files[e+'checks.json']=json(x.evidence);files[e+'pcb.json']=json(x.copper);files[e+'pads.json']=json(x.geometry);
      files[e+'schematic.png']=x.images.schematic;files[e+'pcb.png']=x.images.pcb;
      files['design/'+kind+'.json']=json(x.bundle.layout);
      files['design/'+kind+'-bom.csv']='\uFEFF'+[['位号','型号或参数','封装','X_mil','Y_mil','角度','针数','拟用线壳'],
        ...x.bundle.layout.parts.map(t=>[t.ref,t.name,t.foot,t.x,t.y,t.angle,t.pads.length,t.mate??''])].map(r=>
          r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n';
      boards.push({station,kind,entry:prefix+entry,proof:x.proof,drc:x.evidence.drc,sha256:x.evidence.proof.before.sha256,
        editor:x.evidence.proof.editor,schematic:e+'schematic.png',pcb:e+'pcb.png'});
      sources[station]=x.evidence.proof.before.sha256;
    }else{
      for(const key of [name,'sch/Interface/Interface.ecfg','sch/Interface/Interface.evar','sch/Interface/P1.esch2','pcb/PCB1.epcb2']){
        const bytes=await readFile(join(folder,key));
        checkSeat(digest(bytes)===baseline.files[key],'保留的基线文件有变化');
        files[prefix+key]=bytes;
      }
      sources[station]=baseline.sha256;
    }
    const netlist='netlists/'+kind+'.json';files[netlist]=json(next.netlists[station]);
    config.bindings[station]={netlist,project:prefix+entry};
  }
  const recheck=assessBus(next),bus=recheck.current.bus;
  const target=assessKeying(bus.project,report.profile,{models:fieldModels(bus)});
  checkSeat(recheck.status==='pass'&&target.status==='pass'&&target.search.parts===0&&
    same(bus.project,original.current.bus.project)&&same(recheck.current.power,original.current.power)&&
    same(recheck.current.survey,original.current.survey),'新版插回整机后线序、供电、测阻或键位结果异常');
  for(const k of ['config','meter','power'])files[config[k]]=json(next[k]);
  files['field.json']=json(config);files['kit.json']=json(next);files['original-kit.json']=json(kit);
  files['bus-check.json']=json(recheck);
  const built={boards,sources,models:fieldModels(bus),electrical:recheck.status,profile:target.status,
    unchanged:{system:true,power:true,meter:true},directionalBlocks:target.current.counts.blocked};
  return {built,files,written};
}
