import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {example,config,openInput} from './io.mjs';
import {library,root} from './library.mjs';
import {parseJSON,clean} from './netlist.mjs';
import {STATUS} from './engine.mjs';
import {buildReport,toCSV,toHTML} from './report.mjs';
import {digest} from './eda.mjs';
import {planConnection} from './connect.mjs';
import {interfaceSchema,scanInterfaces,interfaceNetlist} from './interfaces.mjs';
import {connectionHTML,connectionSummary} from './connect-report.mjs';

export const interfaceExamples=['drive','drive8','field'];
const load=async file=>parseJSON(await readFile(file,'utf8'),'互联输入');
const compactProof=p=>({version:p.version,editor:p.editor,mode:p.mode,pages:p.pages,consistent:p.consistent,
  sessionClosed:p.sessionClosed,sourceUnchanged:p.sourceUnchanged,before:p.before.sha256,after:p.after.sha256});
const compact=proofs=>Object.fromEntries(Object.entries(proofs??{}).map(([key,p])=>[key,compactProof(p)]));
const topology=raw=>interfaceNetlist(raw).components.map(c=>[c.designator,c.pins.map(p=>[p.number,p.net])]);

export async function loadInterfaces(file,profile,{work,native=false}={}){
  const sources={},proofs={};
  for(const [key,side] of [['left','A'],['right','B']]){
    const spec=profile[key],field=native?'project':'netlist';
    const path=resolve(dirname(file),clean(spec?.[field],side+' 端 '+field+' 路径',2048));
    if(native!==path.toLowerCase().endsWith('.eprj3'))throw Error('请在 project 填写 .eprj3 路径，netlist 填写 JLCEDA 网表');
    const r=await openInput(path,{work,schematic:spec.schematic}),netlist=parseJSON(r.text);
    sources[key]={netlist,source:r.source};
    if(!native)continue;
    let offlineMatch=null;
    if(spec.netlist){
      const frozen=await load(resolve(dirname(file),clean(spec.netlist,'基线网表',2048)));
      offlineMatch=JSON.stringify(topology(frozen))===JSON.stringify(topology(netlist));
      if(!offlineMatch)throw Error(side+' 端器件、针号或网络与基线不一致，请重新确认接口声明');
    }
    proofs[key]={...compactProof(r.proof),offlineMatch,netlistSha256:r.source.sha256,
      topologySha256:digest(JSON.stringify(topology(netlist)))};
  }
  return {sources,proofs};
}

export async function connectInput(key,opts={}){
  const sample=interfaceExamples.includes(key),demo=Object.hasOwn(library().cases,key.toUpperCase());
  const path=sample?join(root,'examples/connect',key+'.json'):resolve(key);
  const raw=demo?null:await load(path);
  if(raw?.format==='boardlink-link-kit/1'){
    if(opts.native)throw Error('工作文件没有工程路径，请使用带绑定的互联需求实读');
    const sources=Object.fromEntries(['left','right'].map(k=>{
      const netlist=interfaceNetlist(raw.netlists?.[k]);
      return [k,{netlist,source:{type:'JLCEDA',sha256:digest(JSON.stringify(netlist))}}];
    }));
    return scanInterfaces(raw.spec,sources,{from:opts.from??raw.filter?.from,to:opts.to??raw.filter?.to});
  }
  if(raw?.schema===interfaceSchema){
    const {sources,proofs}=await loadInterfaces(path,raw,opts);
    const result=scanInterfaces(raw,sources,opts);
    if(opts.native)result.nativeProofs=proofs;
    return result;
  }
  if(opts.from!==undefined||opts.to!==undefined)throw Error('--from、--to 仅适用于多端口互联需求');
  if(!demo&&opts.native)throw Error('实读两个自有工程请使用 boardlink-interfaces/1 清单');
  const loaded=demo?await example(key.toUpperCase(),opts):await config(path,opts);
  const result=planConnection(loaded.project);
  if(Object.keys(loaded.proofs??{}).length)result.nativeProofs=compact(loaded.proofs);
  return result;
}
export function connectionFiles(result){
  const json=v=>JSON.stringify(v,null,2)+'\n';
  const files={'connection.json':json(result),'connection.html':connectionHTML(result)};
  if(result.status==='pass'&&result.project){
    const report=buildReport(result.project);
    if(report.current.status!=='pass')throw Error('新接线未通过独立复查');
    Object.assign(files,{'project.json':json(result.project),'wiring.csv':toCSV(report),'check.html':toHTML(report)});
  }
  return files;
}
export async function runConnect(key,opts){
  const result=await connectInput(key,opts);
  if(opts.out){
    const dir=resolve(opts.out),files=connectionFiles(result);
    await mkdir(dirname(dir),{recursive:true});await mkdir(dir);
    for(const [name,contents] of Object.entries(files))await writeFile(join(dir,name),contents,{flag:'wx'});
  }
  if(opts.json)console.log(JSON.stringify(result,null,2));
  else{
    console.log('双板互联　'+STATUS[result.status]);
    console.log(connectionSummary(result));
    if(opts.out)console.log(result.project?'已导出接口依据、接线表和复核配置。':'已导出排查依据，尚未生成可用接线表。');
  }
  process.exitCode={pass:0,conflict:2,pending:3}[result.status];
}
