import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {loadBus,readBusJSON} from './rs485-load.mjs';
import {kitSchema,bindingSchema} from './rs485-kit.mjs';
import {assessBus} from './rs485-review.mjs';
import {loadSystem,rigNames} from './system-io.mjs';
import {root} from './library.mjs';
import {checkSeat} from './keying-sites.mjs';
import {fieldSeats,fieldModels} from './keying-field.mjs';
import {assessKeying,adoptKeying} from './keying.mjs';
import {keySummary,keyingFiles,replayKeyEvent,priorSeats} from './keying-report.mjs';
import {buildKeyedField,requireFieldBuild} from './keying-build.mjs';

const fieldDir=join(root,'examples/field');
const json=x=>JSON.stringify(x,null,2)+'\n';
async function keySources(key,opts,provided){
  const {native,work,scenario}=opts;
  checkSeat(scenario===undefined||key==='field'&&!opts.profile,'预置工况仅限未指定外部配对清单的 field');
  const raw=key==='panel'||key==='field'||rigNames.includes(key)?null:await readBusJSON(key);
  const profile=provided??(opts.profile?await readBusJSON(opts.profile):null);
  if(key==='field'||[kitSchema,bindingSchema].includes(raw?.schema)){
    const {kit,proofs}=await loadBus(key,{native,work});
    const r=assessBus(kit),b=r.current.bus;
    checkSeat(r.status==='pass','请先在 RS-485 中确认线序、终端和供电');
    checkSeat(key==='field'||profile,'自有干线须给出 --profile 配对清单');
    return {kit,project:b.project,proofs,models:fieldModels(b),profile:profile??fieldSeats(b,scenario)};
  }
  if(key==='panel'){
    checkSeat(!native,'面板为独立的电气声明示例。使用 field 或绑定清单进行专业版实读');
    return {project:await readBusJSON(join(fieldDir,'panel-system.json')),profile:profile??await readBusJSON(join(fieldDir,'panel-keys.json'))};
  }
  checkSeat(profile,'整机输入需要 --profile 配对清单');
  const {project,proofs}=await loadSystem(key,{native,work});
  if(proofs)checkSeat(Object.values(proofs).every(p=>p.sourceUnchanged&&p.sessionClosed&&p.consistent&&p.offlineMatch!==false),
    '未能确认原生网表来源或会话状态');
  return {project,profile,proofs};
}
function integer(v,name){
  if(v===undefined)return undefined;
  checkSeat(typeof v==='string'&&/^[1-9]\d{0,6}$/.test(v),name+' 须为正整数');
  return Number(v);
}
async function createFolder(out){
  const dest=resolve(out);
  await mkdir(dirname(dest),{recursive:true});
  try{await mkdir(dest);}catch(e){
    if(e.code==='EEXIST')throw Error('输出目录已存在，请换新目录，原文件未覆盖');
    throw e;
  }
  return dest;
}
export async function runKeying(key,opts,provided){
  checkSeat(!opts.fix||opts.out,'--fix 须提供 --out 新目录保存目标选型');
  checkSeat(!opts.build||key==='field'&&opts.native&&opts.fix,'--build 仅支持 keying field --native --fix --out 新目录');
  checkSeat(!opts.use||opts.fix,'选定方案 --use 需要配合 --fix');
  const budget=integer(opts.budget,'--budget'),id=integer(opts.use,'--use');
  const {kit,project,models,profile,proofs}=await keySources(key,opts,provided);
  let r=assessKeying(project,profile,{models,budget});
  if(opts.fix&&(id||r.search.ready))r=adoptKeying(r,id??1);
  if(proofs)r.nativeProofs=proofs;
  r.identification=models?'原理图料号与板座规格已核对，线壳、线规和可达性为装配声明':'板座、线壳、线规和可达性均为装配声明';
  const files={};let written=new Set();
  if(opts.build&&r.applied)requireFieldBuild(r);
  if(opts.out){
    const dir=await createFolder(opts.out);
    if(opts.build&&r.applied){
      const made=await buildKeyedField({dir,kit,proofs,report:r,work:opts.work});
      r.built=made.built;written=made.written;Object.assign(files,made.files);
    }
    Object.assign(files,keyingFiles(r));
    for(let i=0;i<Math.min(12,priorSeats(r).events.length);i++)
      files['replay/'+String(i+1).padStart(2,'0')+'.json']=json(replayKeyEvent(r,i).project);
    for(const [name,data] of Object.entries(files)){
      if(written.has(name))continue;
      const path=join(dir,name);
      await mkdir(dirname(path),{recursive:true});await writeFile(path,data,{flag:'wx'});
    }
  }
  return {report:r,files};
}
export async function keyCommand(key,opts){
  const {report:r}=await runKeying(key,opts);
  console.log(opts.json?JSON.stringify(r,null,2):keySummary(r));
  process.exitCode={pass:0,conflict:2,pending:3}[r.status];
}
