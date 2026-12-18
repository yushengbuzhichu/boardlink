import {readFile} from 'node:fs/promises';
import {dirname,join,basename} from 'node:path';
import {digest,executable,invokeCLI,readProject,snapshot} from './eda.mjs';
import {cleanAdapterNetlist,electricalPcbNetlist} from './adapter-io.mjs';
import {inspectMappedAdapter} from './adapter.mjs';
import {mapContacts} from './pin-map.mjs';
import {selectConnectors,locatingHoles} from './connectors.mjs';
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
  const written=auditNative({entry,files:disk},layout.map??layout.order,layout.traceWidth,layout.connectors);
  return {written,snapshot:snap};
}

// The editor represents the rendered coordinates in tenths of a mil. Check
// both pad axes and the through layer. Reject absent numbers and coercions.
export function verifyConnectorPads(layout,pads){
  const {counts}=mapContacts(layout.map??layout.order);
  const specs=selectConnectors(counts,layout.connectors);
  const near=(v,w)=>Number.isFinite(v)&&Math.abs(v-w)<=.2;
  const holeCount=specs.filter(t=>t.mechanical).length;
  need(Array.isArray(pads)&&pads.length===counts[0]+counts[1]+holeCount,'专业版返回的焊盘数量与双端设计不符');
  const keys=new Set();
  for(const p of pads){
    const spec=specs.find(t=>t.ref===p?.ref),key=p?.ref+'.'+p?.number;
    need(spec&&typeof p.number==='string'&&!keys.has(key),'专业版返回未知位号或重复焊盘');
    keys.add(key);
    const component=layout.components.find(c=>c.ref===p.ref);
    if(p.number===''){
      const [h]=locatingHoles(spec,component.x,component.y);
      need(h&&p.net===''&&p.plated===false&&p.layer===12&&near(p.x,h.x)&&near(p.y,h.y)&&
        Array.isArray(p.hole)&&p.hole.length===2&&p.hole[0]==='ROUND'&&near(p.hole[1],h.drill)&&
        Array.isArray(p.shape)&&p.shape.length===3&&p.shape[0]==='ELLIPSE'&&
        near(p.shape[1],h.drill)&&near(p.shape[2],h.drill),p.ref+' 专业版定位孔缺失或形状、镀层、网络及位置不符');
      continue;
    }
    const want=component?.pads.find(t=>String(t.number)===p.number);
    need(want&&p.net===want.net&&near(p.x,want.x)&&near(p.y,want.y)&&p.layer===12&&p.plated===true&&
      Array.isArray(p.hole)&&p.hole.length===2&&p.hole[0]==='ROUND'&&near(p.hole[1],spec.drill)&&
      Array.isArray(p.shape)&&p.shape.length===3&&p.shape[0]==='ELLIPSE'&&
      near(p.shape[1],spec.diameter)&&near(p.shape[2],spec.diameter),
      key+' 专业版焊盘形状、层、尺寸、位置或网络不符');
  }
  return pads.map(({ref,number,net,x,y,hole,shape,plated,layer})=>({ref,number,net,x,y,hole,shape,plated,layer}));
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
    connectorPads:true,
    schematicFrame:{x1:50,x2:1010,y1:50,y2:565+40*(Math.max(order.length,generated.layout.map?.outputs??0)-1)}}});
  const {proof,views:{schematic:sch,pcb:board}}=view;
  need(proof.sourceUnchanged&&proof.sessionClosed&&proof.consistent&&proof.before.sha256===checked.snapshot.sha256&&
    proof.after.sha256===checked.snapshot.sha256,'专业版读取的工程与生成时不一致');
  need(board?.netlist&&sch.image&&board.image&&Array.isArray(board.pads),'缺少完整的双网表、焊盘和专业版画布');
  const observed=verifyConnectorPads(generated.layout,board.pads);
  const connectorPads=observed.filter(p=>p.plated),locatingPads=observed.filter(p=>!p.plated);
  const schematic=cleanAdapterNetlist(view.text),pcb=electricalPcbNetlist(board.netlist,observed);
  const record={id:'generated-'+generated.code,name:generated.layout.metrics.nets+' 芯自动转接板 '+generated.code,
    sha256:digest(JSON.stringify(schematic)),projectSha256:checked.snapshot.sha256,schematic,pcb,
    checks:{schematic:sch.check,pcb:board.check},live:true};
  const read=inspectMappedAdapter(record,generated.layout.map??order),routes=generated.layout.routes;
  need(read.order.length===routes.length&&read.order.every((p,i)=>
    p.from===String(routes[i].from)&&p.to===String(routes[i].to)&&p.net===routes[i].net),
  '原生回读的网络、针号或连接关系与布局目标不符');
  const images={schematic:sch.image,pcb:board.image};
  return {...checked,record,proof,format,images,connectorPads,locatingPads,order:read.order};
}
