import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {repairInput} from './repair-io.mjs';
import {parseJSON} from './netlist.mjs';
import {incomingPlan,blankReadings,simulateCable} from './continuity.mjs';
import {correctiveOrder,inspectionRecord,verifyInspection} from './inspection.mjs';
import {incomingCSV,matrixCSV,readIncoming} from './incoming-sheet.mjs';
import {incomingHTML,incomingSummary} from './incoming-report.mjs';
import {connectInput,interfaceExamples} from './connect-io.mjs';
import {verifyOrder,repinCSV,testCSV,printOrder} from './repair.mjs';
import {rigNames} from './system-io.mjs';
import {library} from './library.mjs';

const read=async file=>parseJSON(await readFile(file,'utf8'),'验收输入');
const json=v=>JSON.stringify(v,null,2)+'\n';
async function target(key,opts){
  if(interfaceExamples.includes(key)){
    if(opts.harness)throw Error('互联样例已确定两端，请省略 --harness');
    const result=await connectInput(key,opts);
    if(!result.project)throw Error('当前两板需求没有确定接法，请先用 connect 核对');
    return {project:result.project,proofs:result.nativeProofs};
  }
  if(!rigNames.includes(key)&&!Object.hasOwn(library().cases,key.toUpperCase())){
    const raw=await read(key);
    if(['boardlink-repin/1','boardlink-repin/2'].includes(raw?.format)){
      if(opts.native)throw Error('存档工单没有原生路径，不能指定 --native');
      const order=await verifyOrder(raw);
      if(opts.harness&&opts.harness!==order.harness)throw Error('所选线束与工单不符');
      return {project:order.project,harness:order.harness};
    }
    if(raw?.format==='boardlink-inspection/1'){
      if(opts.native)throw Error('验收存档没有工程路径，不能指定 --native');
      const {plan,record}=await verifyInspection(raw);
      if(opts.harness&&opts.harness!==plan.harness||opts.populated&&!plan.populated)throw Error('归档线束或测点范围与本次输入不一致');
      return {plan,record};
    }
  }
  return repairInput(key,opts);
}
export async function evaluateIncoming(key,opts={}){
  if(opts.read!==undefined&&opts.scenario!==undefined)throw Error('请分别使用演示工况或自录读数，不能混用');
  const data=await target(key,opts);
  const plan=data.plan??await incomingPlan(data.project,data.harness??opts.harness,{populated:opts.populated??false});
  const old=data.record;
  const unit=opts.unit??old?.unit??'';
  if(old&&unit!==old.unit)throw Error('样件编号与前一轮不一致，请另建记录');
  const origin=opts.scenario!==undefined?'demo':old?.origin??'entered';
  if(old&&origin!==old.origin)throw Error('不能把模拟读数追加到现场档案，请另建模拟样件');
  const selected={origin,unit};
  const bits=opts.scenario!==undefined?simulateCable(plan,opts.scenario):
    opts.read!==undefined?readIncoming(plan,await readFile(opts.read,'utf8'),selected):blankReadings(plan);
  const prior=old?.rounds.slice()??[];
  if(prior.length&&!/[^?]/.test(prior.at(-1).readings))prior.pop();
  const record=old&&opts.read===undefined&&opts.scenario===undefined?old:
    await inspectionRecord(plan,bits,{...selected,prior,scenario:opts.scenario??null});
  const order=opts.repin?await correctiveOrder(plan,record.rounds.at(-1).readings,{anchorA:opts.anchorA,origin:record.origin,unit:record.unit}):undefined;
  return {plan,record,order,proofs:data.proofs};
}
export function incomingFiles({plan,record,order,proofs}){
  const readings=record.rounds.at(-1).readings,demo=record.origin==='demo';
  const files={'inspection.json':json(record),'inspection.html':incomingHTML(plan,record),
    'blank.csv':incomingCSV(plan,undefined,{unit:record.unit}),'matrix.csv':matrixCSV(plan,undefined,{unit:record.unit}),
    'project.json':json(plan.project),'screen.json':json({reference:plan.reference,tests:plan.screen.map(seq=>plan.tests[seq-1]),
      notice:'稳定通断假设下的筛查顺序。不能代替全表直接测量。'})};
  if(record.result.measured){
    const prefix=demo?'simulated-':'';
    files[prefix+'readings.csv']=incomingCSV(plan,readings,record);
    files[prefix+'readings-matrix.csv']=matrixCSV(plan,readings,record);
  }
  if(proofs&&Object.keys(proofs).length)files['sources.json']=json(Object.fromEntries(Object.entries(proofs).map(([key,p])=>[key,
    {editor:p.editor,version:p.version,mode:p.mode,consistent:p.consistent,sourceUnchanged:p.sourceUnchanged,sessionClosed:p.sessionClosed,
      before:p.before?.sha256??p.before,after:p.after?.sha256??p.after,offlineMatch:p.offlineMatch}])));
  if(order)Object.assign(files,{'work-order.json':json(order),'work-order.html':printOrder(order),'repin.csv':repinCSV(order),'retest.csv':testCSV(order)});
  return files;
}
export async function runIncoming(key,opts){
  if(opts.repin&&!opts.out)throw Error('生成返工单请指定 --out 新目录');
  if(opts.anchorA&&!opts.repin)throw Error('--anchor-a 要与 --repin 一起使用');
  const r=await evaluateIncoming(key,opts);
  if(opts.out){
    const dir=resolve(opts.out),files=incomingFiles(r);
    await mkdir(dirname(dir),{recursive:true});await mkdir(dir);
    for(const [name,s] of Object.entries(files))await writeFile(join(dir,name),s,{flag:'wx'});
  }
  if(opts.json)console.log(JSON.stringify(r.record,null,2));
  else{
    console.log(incomingSummary(r.plan,r.record));
    if(r.order)console.log('返工 '+r.order.reference+'　移动 '+r.order.moved+' 个端子，完成后使用新空表复测');
  }
  process.exitCode={pass:0,pending:3,conflict:2}[r.record.status];
}
