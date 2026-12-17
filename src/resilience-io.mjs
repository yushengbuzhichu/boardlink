import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {loadSystem} from './system-io.mjs';
import {resilienceReport,resilienceSummary,resilienceCSV,resilienceHTML} from './resilience-report.mjs';

const json=x=>JSON.stringify(x,null,2)+'\n';
export async function runResilience(key,opts){
  if(!opts.from||!opts.to)throw Error('请同时指定 --from 和 --to，如 CTRL/J10.2 与 DRV/J30.2');
  const number=(v,d,max)=>{
    if(v===undefined)return d;
    if(!/^(0|[1-9]\d*)$/.test(v)||Number(v)>max)throw Error('容错目标须为 0 至 '+max+' 的整数');
    return Number(v);
  };
  const goal={from:opts.from,to:opts.to,cores:number(opts.cores,1,2048),bundles:number(opts.bundles,0,128)};
  const {project,proofs}=await loadSystem(key,opts);
  const r=resilienceReport(project,goal);
  if(opts.native)r.nativeProofs=proofs;
  if(opts.out){
    const out=resolve(opts.out);
    await mkdir(dirname(out),{recursive:true});await mkdir(out);
    for(const [name,content] of Object.entries({'system.json':json(project),'report.json':json(r),
      'outages.csv':resilienceCSV(r),'index.html':resilienceHTML(r)}))await writeFile(join(out,name),content,{flag:'wx'});
  }
  console.log(opts.json?json(r).trimEnd():resilienceSummary(r));
  process.exitCode={pass:0,conflict:2,pending:3}[r.status];
}
