import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {parseJSON,record} from './netlist.mjs';
import {loadSystem} from './system-io.mjs';
import {assessPower,powerSummary,powerCSV,currentCSV,contactCSV,wirePlanCSV} from './power-review.mjs';
import {powerHTML} from './power-html.mjs';

const json=v=>JSON.stringify(v,null,2)+'\n';
const read=async path=>parseJSON(await readFile(path,'utf8'),'供电或备料清单');
const series=x=>{
  if(x===undefined)return [];
  const a=x.split(',').map(k=>k.trim());
  if(a.some(k=>!k)||new Set(a).size!==a.length)throw Error('请给出不重复的线芯编号，如 H1:2,H1:9');
  return a;
};
export async function runPower(key,opts){
  if(!opts.profile)throw Error('请用 --profile 指定供电配置，例如 examples/system/power/rover.json');
  if(opts.fix&&(!opts.stock||!opts.out))throw Error('采用方案需要 --stock 备料清单和 --out 新目录');
  if(opts.budget!==undefined&&(!opts.stock||!/^[1-9]\d*$/.test(opts.budget)||Number(opts.budget)>50000))
    throw Error('使用 --stock 时可指定 --budget 1 至 50000');
  const profile=await read(opts.profile),stock=opts.stock===undefined?undefined:await read(opts.stock);
  if(!record(profile))throw Error('供电配置需要 JSON 对象');
  if(opts.watch!==undefined)profile.watch=series(opts.watch);
  const open=series(opts.disconnect),optsEval={open,scan:!!opts.scan,stock,fix:!!opts.fix,
    budget:opts.budget===undefined?undefined:Number(opts.budget)};
  const {project,proofs}=await loadSystem(key,opts);
  const r=assessPower(project,profile,optsEval);
  if(opts.native)r.nativeProofs=proofs;
  if(opts.out){
    const out=resolve(opts.out);
    await mkdir(dirname(out),{recursive:true});
    try{await mkdir(out);}catch(e){
      if(e.code==='EEXIST')throw Error('输出目录已存在，请另选新目录，原文件不会被覆盖');
      throw e;
    }
    const files={'system.json':json(project),'report.json':json(r),'index.html':powerHTML(r),
      'profile.json':json(r.profile??profile),'loads.csv':powerCSV(r)};
    if(r.state==='evaluated')files['currents.csv']=currentCSV(r);
    if(r.contactScope)files['terminal-current.csv']=contactCSV(r);
    if(r.applied)files['before-profile.json']=json(r.before.profile);
    if(stock)files['stock.json']=json(stock);
    if(r.plan?.exact&&r.plan.feasible&&r.plan.changes.length){
      files['wire-changes.csv']=wirePlanCSV(r.plan);
      if(!r.applied)files['proposed-profile.json']=json(r.plan.profile);
    }
    for(const [name,content] of Object.entries(files))await writeFile(join(out,name),content,{flag:'wx'});
  }
  console.log(opts.json?json(r).trimEnd():powerSummary(r));
  process.exitCode={pass:0,conflict:2,pending:3}[r.status];
}
