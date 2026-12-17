import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {root,rigLibrary} from './library.mjs';
import {join,resolve,dirname} from 'node:path';
import {assembleRig} from './rig.mjs';
import {parseJSON,readNetlist} from './netlist.mjs';
import {normalizeSystem} from './system.mjs';
import {digest,readProject} from './eda.mjs';
import {batchCSV,systemCSV,systemHTML} from './system-report.mjs';
import {patchAssembly,bindingManifest,BINDING_SCHEMA} from './bindings.mjs';

export const rigNames=['v1','v2','locked','overload','unknown','crossed'];
export const samplePath=id=>join(root,'examples/system/eda',id,'BL-'+id+'.eprj3');
export async function loadSystem(key,{native=false,work,onBoard}={}){
  if(!rigNames.includes(key)) {
    const input=parseJSON(await readFile(key,'utf8'));
    if(input?.schema===BINDING_SCHEMA){
      const {template,entries}=bindingManifest(input);
      const updates=Object.create(null),proofs=Object.create(null);
      for(const entry of entries){
        const {id,schematic}=entry;
        const file=native?entry.project:entry.netlist;
        if(!file)throw Error(id+' 缺少'+(native?'原生工程路径':'网表路径，请提供离线文件或启用 --native'));
        const target=resolve(dirname(key),file);
        if(onBoard)onBoard(id);
        const live=native?await readProject(target,{work,schematic}):null;
        const text=live?live.text:await readFile(target,'utf8');
        updates[id]={netlist:parseJSON(text),sha256:digest(text)};
        if(live)proofs[id]=live.proof;
      }
      return {...patchAssembly(template,updates),proofs};
    }
    if(native)throw new Error('原生重读需要提供含 .eprj3 路径的 boardlink-bindings/1 清单');
    return {project:normalizeSystem(input.project??input)};
  }
  const kit=rigLibrary(),proofs={};
  if(native){
    for(const id of Object.keys(kit.netlists)){
      if(id==='motor-v2'&&!['v2','locked'].includes(key))continue;
      if(onBoard)onBoard(id);
      const r=await readProject(samplePath(id),{work});
      const n=readNetlist(r.text);
      const compact=JSON.stringify(n.components.map(c=>[c.ref,c.pins.map(p=>[p.number,p.net])]));
      const frozen=readNetlist(kit.netlists[id]);
      const same=compact===JSON.stringify(frozen.components.map(c=>[c.ref,c.pins.map(p=>[p.number,p.net])]));
      kit.netlists[id]=parseJSON(r.text);kit.sources[id]=digest(r.text);
      proofs[id]={...r.proof,offlineMatch:same};
    }
  }
  const project=assembleRig(kit,key),baseline=assembleRig(kit,'v1');
  return {project,baseline,proofs};
}
export async function writeSystem(dir,r){
  const path=resolve(dir);
  await mkdir(dirname(path),{recursive:true});
  await mkdir(path);
  const output={'system.json':JSON.stringify(r.project,null,2)+'\n','report.json':JSON.stringify(r,null,2)+'\n',
    'report.html':systemHTML(r),'wiring.csv':systemCSV(r)};
  if(r.campaign)output['campaign.csv']=batchCSV(r.campaign);
  for(const [name,content] of Object.entries(output))await writeFile(join(path,name),content,{flag:'wx'});
}
