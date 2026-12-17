import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {example,config} from './io.mjs';
import {loadSystem,rigNames} from './system-io.mjs';
import {STATUS,SCHEMA} from './engine.mjs';
import {library} from './library.mjs';
import {parseJSON} from './netlist.mjs';
import {repair,verifyOrder,printOrder,repinCSV,testCSV,checkReturn,instruction} from './repair.mjs';

export async function repairInput(key,opts){
  if(!opts.harness&&Object.hasOwn(library().cases,key.toUpperCase()))return example(key.toUpperCase(),opts);
  if(opts.harness)return loadSystem(key,opts);
  if(rigNames.includes(key))throw Error('整机工单需用 --harness 指定线束');
  const manifest=parseJSON(await readFile(key,'utf8'));
  if(![SCHEMA,'boardlink-input/1'].includes((manifest.project??manifest)?.schema))throw Error('整机工单需用 --harness 指定线束');
  if(opts.native)throw Error('外部双板清单请在 file 字段直接指定 .eprj3 路径');
  return config(key,opts);
}
async function writeFiles(dir,files){
  const root=resolve(dir);
  await mkdir(dirname(root),{recursive:true});await mkdir(root);
  for(const [name,s] of Object.entries(files)){
    await writeFile(join(root,name),typeof s==='string'?s:JSON.stringify(s,null,2)+'\n',{flag:'wx'});
  }
}
export async function runRepair(key,opts){
  const {project,proofs}=await repairInput(key,opts);
  const result=await repair(project,opts.harness);
  if(proofs&&Object.keys(proofs).length)result.nativeProofs=proofs;
  if(opts.out)await writeFiles(opts.out,{
    'work-order.json':result,'work-order.html':printOrder(result),'repin.csv':repinCSV(result),
    'retest.csv':testCSV(result),'original.json':result.original,'repaired.json':result.project
  });
  if(opts.json)console.log(JSON.stringify(result,null,2));
  else{
    console.log('工单 '+result.reference+'　'+result.from+' → '+result.to);
    console.log('移动 '+result.moved+' 个端子，共 '+result.cycles.length+' 组。修正后设计通过，未验证实物。');
    console.log(result.notice);
    for(const s of result.steps)console.log(s.number+'. '+instruction(s));
    console.log('复测共 '+result.tests.length+' 项，实测栏默认空白。'+(opts.out?'工单和可重算配置已导出。':'添加 --out 新目录 可保存文件。'));
  }
}
export async function runRetest(key,opts){
  if(!opts.read)throw Error('请用 --read 指定本工单的复测 CSV 文件');
  const order=await verifyOrder(parseJSON(await readFile(key,'utf8'))),result=checkReturn(order,await readFile(opts.read,'utf8'));
  if(opts.out)await writeFiles(opts.out,{'return.json':result,'readings.csv':testCSV(order,result.readings)});
  if(opts.json)console.log(JSON.stringify(result,null,2));
  else{
    console.log('工单 '+order.reference+'　回填核对 '+STATUS[result.status]+'　共 '+result.total+' 项，未测 '+result.missing.length+'，不符 '+result.wrong.length);
    for(const t of result.wrong.slice(0,30))console.log(t.seq+'　'+t.p+' ↔ '+t.q+'　'+t.issue);
    console.log(result.scope);
  }
  process.exitCode={pass:0,pending:3,conflict:2}[result.status];
}
