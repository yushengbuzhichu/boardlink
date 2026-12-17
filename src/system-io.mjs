import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {root,rigLibrary} from './library.mjs';
import {join,resolve,dirname} from 'node:path';
import {assembleRig} from './rig.mjs';
import {parseJSON,readNetlist} from './netlist.mjs';
import {normalizeSystem} from './system.mjs';
import {digest,readProject} from './eda.mjs';
import {batchCSV,systemCSV,systemHTML} from './system-report.mjs';

export const rigNames=['v1','v2','locked','overload','unknown','crossed'];
export const samplePath=id=>join(root,'examples/system/eda',id,'BL-'+id+'.eprj3');
export async function loadSystem(key,{native=false,work,onBoard}={}){
  if(!rigNames.includes(key)) {
    if(native)throw new Error('自定义整机请用 EDA 联动读取后导出的系统配置');
    const input=parseJSON(await readFile(key,'utf8'));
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
