import {readFile} from 'node:fs/promises';
import {dirname,join,basename} from 'node:path';
import {digest,executable,invokeCLI,readProject,snapshot} from './eda.mjs';
import {cleanAdapterNetlist} from './adapter-io.mjs';
import {inspectAdapter} from './adapter.mjs';
import {auditNative} from './audit-native.mjs';

const need=(ok,message)=>{if(!ok)throw Error(message);};
export async function checkWritten(index,generated){
  const {files,entry,layout}=generated;
  const snap=await snapshot(index),names=Object.keys(files).sort();
  need(basename(index)===entry&&JSON.stringify(Object.keys(snap.files).sort())===JSON.stringify(names),
    '实际写出的目录工程文件集合不同');
  const disk={};
  for(const name of names){
    disk[name]=await readFile(join(dirname(index),name),'utf8');
    need(digest(files[name])===snap.files[name]&&disk[name]===files[name],'写出的工程内容已经变化，停止验证');
  }
  const written=auditNative({entry,files:disk},layout.order,layout.traceWidth);
  return {written,snapshot:snap};
}

export async function verifyGenerated(index,generated,{work}={}){
  const checked=await checkWritten(index,generated),base=dirname(index),format={};
  const binary=await executable();
  for(const name of Object.keys(generated.files).filter(k=>/\.(ecfg|esch2|epcb2)$/.test(k))){
    const result=await invokeCLI(binary,['format','validate','--file',join(base,name)]);
    const s=result?.summary;
    need(result?.ok&&s?.error===0&&s?.warning===0,basename(name)+' 没有通过专业版格式检查，停止采用');
    format[name]={error:s.error,warning:s.warning,info:s.info,byCode:s.byCode};
  }
  const {width,height,order}=generated.layout;
  // The 4.1 headless PCB screenshot excludes the right-hand property pane.
  // Use the full canvas aspect ratio, with the board centered in its visible
  // region. Verified with 2, 4 and 16 pins. No design coordinates are changed.
  const span=Math.max(height*1.13,width*.93);
  const view=await readProject(index,{work,views:{drc:true,pcbNetlist:true,
    pcbFrame:{x1:width/2-.67*span,x2:width/2+1.13*span,y1:(height-span)/2,y2:(height+span)/2},
    schematicFrame:{x1:50,x2:1010,y1:50,y2:565+40*(order.length-1)}}});
  const {proof,views:{schematic:sch,pcb:board}}=view;
  need(proof.sourceUnchanged&&proof.sessionClosed&&proof.consistent&&proof.before.sha256===checked.snapshot.sha256&&
    proof.after.sha256===checked.snapshot.sha256,'专业版读取的工程与生成时不一致');
  need(board?.netlist&&sch.image&&board.image,'缺少完整的双网表和专业版画布');
  const schematic=cleanAdapterNetlist(view.text),pcb=cleanAdapterNetlist(board.netlist);
  const record={id:'generated-'+generated.code,name:generated.layout.order.length+' 芯自动转接板 '+generated.code,
    sha256:digest(JSON.stringify(schematic)),projectSha256:checked.snapshot.sha256,schematic,pcb,
    checks:{schematic:sch.check,pcb:board.check},live:true};
  const read=inspectAdapter(record),routes=generated.layout.routes;
  need(read.order.length===routes.length&&read.order.every((p,i)=>
    p.from===String(routes[i].from)&&p.to===String(routes[i].to)&&p.net===routes[i].net),
  '原生回读的网络、针号或连接关系与布局目标不符');
  const images={schematic:sch.image,pcb:board.image};
  return {...checked,record,proof,format,images,order:read.order};
}
