import {decode} from './native-records.mjs';
import {auditCopper} from './copper.mjs';
import {mapContacts} from './pin-map.mjs';
import {checkProcess} from './fabrication.mjs';
import {selectConnectors,outlineOf} from './connectors.mjs';

const must=(ok,msg)=>{if(!ok)throw Error('生成工程复查失败 · '+msg);};
const all=(doc,type)=>doc.items.filter(r=>r.type===type);
function only(rows,what){
  must(rows.length===1,what+' 缺失或重复');
  return rows[0];
}
const pick=(docs,type)=>only(docs.filter(d=>d.type===type),type);
const prop=(doc,id,key)=>only(all(doc,'ATTR').filter(r=>r.data.parentId===id&&r.data.key===key),key).data.value;
const meta=d=>only(all(d,'META'),'META').data;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const coord=(x,y)=>x+','+y;

function schematicNets(sch,symbols,devices,specs,spares){
  must(!all(sch,'ATTR').some(a=>a.data.key==='NO_CONNECT'),'图页不能覆盖符号的预留声明');
  const inactive=new Set(spares);
  const pins=new Map(),links=new Map(),parts=new Map();
  for(const {id,data:p} of all(sch,'COMPONENT')){
    const ref=prop(sch,id,'Designator'),dev=prop(sch,id,'Device'),unique=prop(sch,id,'Unique ID');
    const symbol=only(symbols.filter(d=>d.uuid===prop(sch,id,'Symbol')),'符号');
    const device=only(devices.filter(d=>d.uuid===dev),'器件');
    const fp=prop(sch,id,'Footprint');
    must(!parts.has(ref)&&meta(device).attributes.Symbol===symbol.uuid&&meta(device).attributes.Footprint===fp&&
      JSON.parse(p.attrs.DeviceName).uuid===dev&&only(all(symbol,'PART'),'PART').id===p.partId,'符号与器件引用不一致');
    must(p.rotation===0&&!p.isMirror&&all(symbol,'PIN').length===specs.find(t=>t.ref===ref)?.count,'符号方向或针数不符');
    parts.set(ref,{dev,fp,unique,model:meta(device).attributes.Name,footprint:JSON.parse(meta(device).attributes.FootprintName).name});
    const nc=all(symbol,'ATTR').filter(a=>a.data.key==='NO_CONNECT');
    must(nc.length===spares.filter(k=>k.startsWith(ref+'.')).length,'预留脚声明数不符');
    for(const pin of all(symbol,'PIN')){
      const key=coord(p.x+pin.data.x,p.y+pin.data.y),number=prop(symbol,pin.id,'Pin Number');
      const name=ref+'.'+number,markers=nc.filter(a=>a.data.parentId===pin.id);
      must(inactive.has(name)?markers.length===1&&markers[0].data.value==='yes':!markers.length,name+' 非连接标识不符');
      must(!pins.has(key)&&![...pins.values()].includes(name),'重合原理图引脚或针号重复');pins.set(key,name);
      if(inactive.has(name))links.set(name,'');
    }
  }
  must(parts.size===2&&parts.has('J51')&&parts.has('J52'),'原理图连接器数量或位号不符');
  const occupied=new Set(),segments=all(sch,'LINE');
  let count=0;
  for(const w of all(sch,'WIRE')){
    const lines=segments.filter(r=>r.data.lineGroup===w.id).map(r=>r.data);
    const net=prop(sch,w.id,'NET');
    must(net&&lines.length===3,'原理图导线线段或网络名缺失');
    let prev;
    for(const line of lines){
      const {startX:x,startY:y,endX:x2,endY:y2}=line;
      must([x,y,x2,y2].every(Number.isFinite)&&(x===x2)!==(y===y2),'导线不是正交线段');
      const a=coord(x,y),b=coord(x2,y2);
      if(prev===undefined){
        must(pins.has(a)&&!inactive.has(pins.get(a))&&!occupied.has(a),'导线起点不在唯一的有效引脚上');
        links.set(pins.get(a),net);occupied.add(a);
      }else must(prev===a&&!pins.has(a),'导线中途断开或经过其他引脚');
      must(!occupied.has(b),'不同导线共用端点');
      occupied.add(b);prev=b;count++;
    }
    must(pins.has(prev)&&!inactive.has(pins.get(prev)),'导线末端未接到有效引脚');
    links.set(pins.get(prev),net);
  }
  must(links.size===pins.size&&count===segments.length,'存在漏接针脚或未归组导线');
  // A wire may cross another perpendicularly in its interior. A shared
  // endpoint, T-junction, or collinear overlap could change connectivity.
  const on=(l,x,y)=>x>=Math.min(l.startX,l.endX)&&x<=Math.max(l.startX,l.endX)&&
    y>=Math.min(l.startY,l.endY)&&y<=Math.max(l.startY,l.endY);
  for(const {data:a} of segments)for(const {data:b} of segments){
    if(a.lineGroup!==b.lineGroup)must(!on(a,b.startX,b.startY)&&!on(a,b.endX,b.endY),'原理图存在非预期分支或重叠线段');
  }
  return {parts,links};
}

/** Deserialize the exact records that will be saved. Never trust in-memory
 * connector coordinates, via counts or a layout's own success flag here. */
export function auditNative({files,entry},request,traceWidth,connectors){
  const {counts,spares,map}=mapContacts(request);
  const specs=selectConnectors(counts,connectors);
  const index=JSON.parse(files[entry]);
  const s=decode(files['sch/Interface/P1.esch2']),p=decode(files['pcb/PCB1.epcb2']);
  const config=pick(decode(files['sch/Interface/Interface.ecfg']),'SCH');
  const sch=pick(s,'SCH_PAGE'),pcb=pick(p,'PCB'),profile=index.profile;
  const board=meta(pcb).board;
  must(index.format==='folder'&&index.name+'.eprj3'===entry&&profile.boards[board]&&profile.pcbs[pcb.uuid]?.board===board&&
    profile.sheets[sch.uuid]?.schematic_uuid===config.uuid&&meta(sch).schematic===config.uuid&&
    meta(config).board===board&&profile.schematics[config.uuid]?.board===board,'原理图、PCB 和索引没有指向同一块板');
  const fpCount=new Set(specs.map(t=>t.footprint)).size;
  must(s.length===5+fpCount&&p.length===s.length&&p.filter(d=>d.type==='FOOTPRINT').length===fpCount,'文档数量有误');
  const libs=s.filter(d=>d!==sch);
  must(same(libs,p.filter(d=>d!==pcb)),'两份文档内嵌的器件库不一致');
  const {parts,links}=schematicNets(sch,libs.filter(d=>d.type==='SYMBOL'),libs.filter(d=>d.type==='DEVICE'),specs,spares);
  const shape=only(all(pcb,'POLY'),'板框').data;
  const [,x,height,width,h,y,round]=shape.path;
  must(shape.layerId===11&&shape.polyType==='BOARD_OUTLINE'&&shape.path[0]==='R'&&x===0&&y===0&&height===h&&round===0,'板框定义不符');
  const padNets=all(pcb,'PAD_NET').map(r=>({key:JSON.parse(r.id),net:r.data.padNet}));
  must(padNets.length===counts[0]+counts[1],'焊盘网络数量异常');
  const allowed=new Set(['META','PRIMITIVE','CANVAS','LAYER','LAYER_PHYS','ACTIVE_LAYER','RULE_TEMPLATE','RULE','SILK_OPTS',
    'D3_ATTRIBUTE','PREFERENCE','PANELIZE','NET','POLY','PAD_NET','COMPONENT','ATTR','LINE','VIA','STRING']);
  must(pcb.items.every(r=>allowed.has(r.type)),'出现未审计的 PCB 图元');
  must(all(pcb,'STRING').every(r=>r.data.layerId===3)&&all(pcb,'ATTR').every(r=>r.data.layerId===3),'文字可能落在铜层');
  const components=all(pcb,'COMPONENT').map(({id,data:c})=>{
    const ref=prop(pcb,id,'Designator'),d=parts.get(ref);
    const spec=specs.find(t=>t.ref===ref);
    const fp=only(p.filter(v=>v.type==='FOOTPRINT'&&v.uuid===d?.fp),'目标封装');
    must(d&&spec&&d.model===spec.model&&d.footprint===spec.footprint&&meta(fp).title===spec.footprint&&
      prop(pcb,id,'Device')===d.dev&&prop(pcb,id,'Footprint')===d.fp&&JSON.parse(c.attrs.DeviceName).name===spec.model&&
      JSON.parse(c.attrs.DeviceName).uuid===d.dev&&c.attrs['Unique ID']===d.unique&&c.attrs['Channel ID']==='$1I'+d.unique.slice(3)&&c.layerId===1&&c.angle===spec.angle,'原理图与 PCB 器件关联、型号或方向不符');
    const [x0,y0,x1,y1]=outlineOf(spec),outline=only(all(fp,'POLY'),'端子外形').data;
    must(outline.layerId===48&&same(outline.path,[x0,y0,'L',x1,y0,x1,y1,x0,y1,x0,y0]),'封装外形与选择的端子不同');
    const sign=c.angle===180?-1:1;
    const records=all(fp,'PAD');
    must(new Set(records.map(p=>p.id)).size===records.length,'封装焊盘 ID 重复');
    const mechanical=records.filter(r=>r.data.plated===false).map(({id:pid,data:v})=>{
      must(v.num===''&&v.netName===''&&v.layerId===12&&v.hole.holeType==='ROUND'&&v.hole.width===v.hole.height&&
        v.defaultPad.padType==='ELLIPSE'&&v.defaultPad.width===v.hole.width&&v.defaultPad.height===v.hole.height&&
        v.specialPad.length===0&&v.padOffsetX===0&&v.padOffsetY===0&&
        !padNets.some(p=>p.key[1]===id&&p.key[3]===pid),'定位孔须为无编号、无网络、无铜环的非金属化圆孔');
      return {x:c.x+sign*v.centerX,y:c.y+sign*v.centerY,drill:v.hole.width,plated:false};
    });
    const pads=records.filter(r=>r.data.plated!==false).map(({id:pid,data:v})=>{
      const {net}=only(padNets.filter(a=>same(a.key,['PAD_NET',id,v.num,pid])),'焊盘网络');
      must(typeof net==='string'&&net===links.get(ref+'.'+v.num),'原理图引脚与 PCB 焊盘网络不同');
      must(v.plated===true&&v.layerId===12&&v.hole.holeType==='ROUND'&&v.hole.width===v.hole.height&&v.defaultPad.padType==='ELLIPSE'&&
        v.defaultPad.width===v.defaultPad.height&&!v.specialPad.length&&v.padOffsetX===0&&v.padOffsetY===0,'仅支持同心圆形金属化通孔');
      return {number:Number(v.num),net,x:c.x+sign*v.centerX,y:c.y+sign*v.centerY,diameter:v.defaultPad.width,drill:v.hole.width};
    });
    return {ref,x:c.x,y:c.y,pitch:spec.pitch,angle:c.angle,pads,mechanical};
  });
  const tracks=all(pcb,'LINE').map(({data:t})=>({layer:t.layerId,x1:t.startX,y1:t.startY,x2:t.endX,y2:t.endY,net:t.netName,width:t.width}));
  const vias=all(pcb,'VIA').map(({data:v})=>{
    must(v.viaType==='NORMAL'&&v.ruleName==='','仅支持贯穿双层的普通过孔');
    return {x:v.centerX,y:v.centerY,net:v.netName,diameter:v.viaDiameter,drill:v.holeDiameter};
  });
  const boardGeometry={components,tracks,vias,width,height,unit:'mil',traceWidth,connectors};
  const copper=auditCopper(boardGeometry,map);
  const marks=[...all(pcb,'STRING'),...all(pcb,'ATTR').filter(a=>a.data.valueVisible)].map(r=>r.data);
  const process=checkProcess(boardGeometry,copper,marks);
  return {pins:links.size,...(spares.length?{noConnect:spares}:{}),schematicWires:all(sch,'WIRE').length,tracks:tracks.length,copper,process};
}
