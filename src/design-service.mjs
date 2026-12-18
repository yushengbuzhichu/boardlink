import {randomBytes} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {buildDesign} from './design-io.mjs';
import {packageZip} from './zip.mjs';
import {record} from './netlist.mjs';
import {digest} from './eda.mjs';

export async function serveDesign(input,{work,sources,local}){
  if(!record(input)||Object.keys(input).some(k=>!['project','harness','order','traceWidth','draft','connectors','direct','inspection'].includes(k))||
      typeof input.draft!=='boolean'||input.direct!==undefined&&typeof input.direct!=='boolean'||
      input.inspection!==undefined&&!record(input.inspection)||input.project!==undefined&&!record(input.project)||
      input.harness!==undefined&&(typeof input.harness!=='string'||input.harness.length>60)||
      input.order!==undefined&&!Array.isArray(input.order)&&!record(input.order)||input.connectors!==undefined&&!record(input.connectors))
    throw Error('生成参数无效，不接受工程路径或命令');
  const dir=resolve(work??join(tmpdir(),'boardlink'));
  const folder=join(dir,'design-'+randomBytes(12).toString('hex'));
  const result=await buildDesign(folder,{...input,work:dir});
  const {report,record:adapter,images}=result;
  const bytes=packageZip(result.files);
  const prefix=report.lead?.source?.origin==='demo'?'SIMULATED-':'';
  const response={report,name:prefix+'BL-ADP-'+report.code+(input.draft?'-draft':'')+'.zip',
    archive:bytes.toString('base64'),archiveSha256:digest(bytes)};
  if(!input.draft){
    const entry={id:'local-'+(local.length+1),label:adapter.name};
    const proof=report.native;
    const summary={editor:proof.editor,version:proof.version,mode:proof.mode,sourceUnchanged:proof.sourceUnchanged,
      consistent:proof.consistent,sessionClosed:proof.sessionClosed,files:Object.keys(proof.before.files).length};
    const views=Object.fromEntries(Object.entries(images).map(([k,image])=>[k,{image,check:adapter.checks[k]}]));
    sources.set(entry.id,result.index);local.push(entry);
    Object.assign(response,{entry,views,proof:summary,adapter:{...adapter,id:entry.id,proof:summary,input:'J51',output:'J52'}});
  }
  return response;
}
