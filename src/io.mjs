import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve,join,extname,dirname } from 'node:path';
import { readNetlist, selectBoard, parseJSON } from './netlist.mjs';
import { readProject, digest } from './eda.mjs';
import { normalizeProject, makeWires, SCHEMA } from './engine.mjs';
import { toHTML,toCSV } from './report.mjs';
import { library,root } from './library.mjs';
import { makeSample } from './samples.mjs';

export async function openInput(file, options={}) {
  if (!file || typeof file!=='string') throw new Error('请指定输入文件');
  const native=extname(file).toLowerCase()==='.eprj3';
  const live=native?await readProject(file,options):null;
  const text=live?.text ?? await readFile(file,'utf8');
  const netlist=readNetlist(text);
  const source={type:native?'eprj3':'JLCEDA',sha256:digest(text)};
  if (native) source.projectSha256=live.proof.before.sha256;
  return {netlist,source,text,proof:live?.proof};
}

export async function example(id,options={}) {
  const data=library();
  if (!Object.hasOwn(data.cases,id)) throw new Error('示例编号无效，可选 '+Object.keys(data.cases).join('、'));
  const proofs={};
  if (options.native) for (const key of new Set(['controller',data.cases[id].right,data.cases[id].baseline].filter(Boolean))) {
    const result=await openInput(join(root,'examples/eda',key,'BL-'+key+'.eprj3'),options);
    data.netlists[key]=parseJSON(result.text);
    data.sources[key]=result.source;
    proofs[key]=result.proof;
  }
  return {project:makeSample(data,id),proofs};
}

export async function config(file, options={}) {
  const conf=parseJSON(await readFile(file,'utf8'),'配置');
  const original=conf?.format==='boardlink-report/1'?conf.project:conf;
  const proofs={};
  if (original?.schema===SCHEMA) return {project:normalizeProject(original),proofs};
  if (original?.schema!=='boardlink-input/1') throw new Error('请选择板间通配置或输入清单');
  async function load(spec, label) {
    if (!spec || typeof spec.file!=='string') throw new Error(label+' 缺少工程或网表路径');
    const r=await openInput(resolve(dirname(file),spec.file),{...options,schematic:spec.schematic});
    if (r.proof) proofs[label]=r.proof;
    return selectBoard(r.netlist,{...spec,source:r.source});
  }
  const left=await load(original.left,'left'),right=await load(original.right,'right');
  const baseline=original.baseline?{
    left:original.baseline.left?await load(original.baseline.left,'baseline-left'):left,
    right:original.baseline.right?await load(original.baseline.right,'baseline-right'):right
  }:undefined;
  const wires=original.wires??makeWires(left,right,original.order);
  return {project:normalizeProject({schema:SCHEMA,title:original.title,left,right,wires,baseline}),proofs};
}

export async function writeReport(dir,result) {
  const path=resolve(dir);
  await mkdir(dirname(path),{recursive:true});
  try { await mkdir(path); } catch(e) {
    if (e.code==='EEXIST') throw new Error('输出目录已存在。请选择新目录，避免覆盖上次结果。');
    throw e;
  }
  for (const [filename,content] of Object.entries({
    'wiring.csv':toCSV(result),'report.html':toHTML(result),
    'report.json':JSON.stringify(result,null,2)+'\n',
    'project.json':JSON.stringify(result.project,null,2)+'\n'
  })) await writeFile(join(path,filename),content,{flag:'wx'});
}
