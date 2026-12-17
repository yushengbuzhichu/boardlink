import {decode} from './native-records.mjs';
import {auditThroughBoard} from './through-audit.mjs';
import {stationLegend} from './station-legend.mjs';
import {isDeepStrictEqual as same} from 'node:util';

function need(v,m){if(!v)throw Error('采集站工程复核 · '+m);}
const all=(d,t)=>d.items.filter(r=>r.type===t);
function unique(a,label){
  need(a.length===1,label+' 缺失或重复');
  return a[0];
}
const pick=(list,type,uuid)=>unique(list.filter(r=>r.type===type&&(!uuid||r.uuid===uuid)),type);
const field=(d,id,key)=>unique(all(d,'ATTR').filter(r=>r.data.parentId===id&&r.data.key===key),key).data.value;
const meta=d=>unique(all(d,'META'),'META').data;
const physicalKey=(x,y)=>x+','+y;
const unplated=(p,h)=>p.plated===false&&p.num===''&&p.netName===''&&p.layerId===12&&p.centerX===h.x&&p.centerY===h.y&&
  p.hole.holeType==='ROUND'&&p.hole.width===h.drill&&p.hole.height===h.drill&&p.defaultPad.padType==='ELLIPSE'&&
  p.defaultPad.width===h.drill&&p.defaultPad.height===h.drill&&p.padOffsetX===0&&p.padOffsetY===0&&!p.specialPad.length;

function schematics(docs,sch,b){
  const pins=new Map(),instances=new Map();
  for(const {id,data:p} of all(sch,'COMPONENT')){
    const ref=field(sch,id,'Designator'),dev=field(sch,id,'Device'),uniqueId=field(sch,id,'Unique ID');
    const part=unique(b.parts.filter(t=>t.ref===ref),ref),fp=field(sch,id,'Footprint');
    const symbol=pick(docs,'SYMBOL',field(sch,id,'Symbol')),device=meta(pick(docs,'DEVICE',dev)).attributes;
    need(!instances.has(ref)&&device.Symbol===symbol.uuid&&device.Footprint===fp&&device.Name===part.name&&
      JSON.parse(p.attrs.DeviceName).uuid===dev&&unique(all(symbol,'PART'),'符号单元').id===p.partId,'符号或型号不符 '+ref);
    need(!p.isMirror&&p.rotation===0&&all(symbol,'PIN').length===part.pads.length,'针数或方向变化 '+ref);
    instances.set(ref,{dev,uniqueId,fp});
    for(const pin of all(symbol,'PIN')){
      const key=physicalKey(p.x+pin.data.x,p.y+pin.data.y),n=field(symbol,pin.id,'Pin Number');
      const target=unique(part.pads.filter(t=>String(t.number)===n),ref+'.'+n);
      need(field(symbol,pin.id,'Pin Name')===target.name&&!pins.has(key),'引脚重合或名称不符 '+ref+'.'+n);
      pins.set(key,{ref,n,net:target.net});
    }
  }
  const used=new Set(),segments=all(sch,'LINE'),wires=all(sch,'WIRE');
  need(instances.size===b.parts.length&&segments.length===wires.length,'器件或引线数量异常');
  for(const {id} of wires){
    const net=field(sch,id,'NET');
    const {startX:x,startY:y,endX:u,endY:v}=unique(segments.filter(t=>t.data.lineGroup===id),'端口引线').data;
    need(y===v&&x!==u&&[x,y,u].every(k=>Number.isFinite(k)&&k%5===0),'引线偏离栅格');
    let hits=0;
    for(const [key,item] of pins){
      const [px,py]=key.split(',').map(Number);
      if(py!==y||px<Math.min(x,u)||px>Math.max(x,u))continue;
      need((px===x||px===u)&&!used.has(key)&&item.net===net,'原理图网络偏离设计 '+item.ref+'.'+item.n);
      hits++;used.add(key);
    }
    need(hits>0,'孤立的原理图网络 '+net);
    for(const {data:q} of segments)if(q.lineGroup!==id&&q.startY===y)
      need(Math.max(x,u)<Math.min(q.startX,q.endX)||Math.min(x,u)>Math.max(q.startX,q.endX),'重叠引线 '+net);
  }
  need(used.size===pins.size,'原理图存在未连接针脚');
  return {pins:used.size,instances,wires:wires.length};
}

/** Verify serialized records against the requested station layout, then
 * recompute physical connectivity from the actual line and via records. */
export function auditStation({entry,files},b){
  const idx=JSON.parse(files[entry]),profile=idx.profile;
  const s=decode(files['sch/Interface/P1.esch2']),p=decode(files['pcb/PCB1.epcb2']);
  const sch=pick(s,'SCH_PAGE'),pcb=pick(p,'PCB'),cfg=pick(decode(files['sch/Interface/Interface.ecfg']),'SCH');
  const board=meta(pcb).board;
  need(idx.name+'.eprj3'===entry&&idx.format==='folder'&&profile.boards[board]&&profile.pcbs[pcb.uuid]?.board===board&&
    profile.sheets[sch.uuid]?.schematic_uuid===cfg.uuid&&meta(sch).schematic===cfg.uuid&&meta(cfg).board===board,'工程索引与设计文件不匹配');
  need(same(s.filter(d=>d!==sch),p.filter(d=>d!==pcb)),'两份文档里的器件库不一致');
  const {pins,instances,wires}=schematics(s,sch,b);
  const layoutBox=unique(all(pcb,'POLY'),'板框').data;
  need(layoutBox.layerId===11&&layoutBox.polyType==='BOARD_OUTLINE'&&same(layoutBox.path,['R',0,b.height,b.width,b.height,0,0]),'板框尺寸异常');
  const boardAllowed=new Set(['META','PRIMITIVE','CANVAS','LAYER','LAYER_PHYS','ACTIVE_LAYER','RULE_TEMPLATE','RULE','SILK_OPTS',
    'D3_ATTRIBUTE','PREFERENCE','PANELIZE','NET','POLY','PAD_NET','COMPONENT','ATTR','LINE','VIA','STRING','PAD']);
  need(pcb.items.every(r=>boardAllowed.has(r.type))&&[...all(pcb,'STRING'),...all(pcb,'ATTR')].every(t=>t.data.layerId===3),'存在未经核对的板上图元');
  const nets=all(pcb,'PAD_NET'),seen=new Set(),legend=stationLegend(b);
  const silk=all(pcb,'STRING').map(({data:t})=>{
    need(t.angle===0&&!t.mirror&&!t.reverse&&t.origin==='CENTER_MIDDLE','丝印方向异常');
    return [t.text,t.x,t.y,t.fontSize];
  });
  need(same(silk,legend.marks.map(t=>[t.text,t.x,t.y,t.size])),'板名、极性或机械键位丝印与设计不同');
  need(nets.length===pins&&all(pcb,'PAD').length===b.mounting.length,'焊盘或安装孔数不符');
  for(const h of b.mounting)unique(all(pcb,'PAD').filter(r=>unplated(r.data,h)),'安装孔');
  for(const {id,data:c} of all(pcb,'COMPONENT')){
    const ref=field(pcb,id,'Designator'),item=instances.get(ref),part=unique(b.parts.filter(q=>q.ref===ref),ref);
    need(item&&!seen.has(ref)&&c.layerId===1&&c.angle===0&&part.x===c.x&&part.y===c.y&&c.attrs['Unique ID']===item.uniqueId&&
      field(pcb,id,'Footprint')===item.fp&&field(pcb,id,'Device')===item.dev&&JSON.parse(c.attrs.DeviceName).uuid===item.dev,'器件位置、方向或关联不符 '+ref);
    const pos=legend.placement[ref],label=unique(all(pcb,'ATTR').filter(a=>a.data.parentId===id&&a.data.key==='Designator'),ref).data;
    need(label.valueVisible&&Object.entries(pos).every(([k,v])=>label[k]===v),'位号未按防碰撞位置写入 '+ref);
    const fp=pick(p,'FOOTPRINT',item.fp),pads=all(fp,'PAD'),[x0,y0,x1,y1]=part.box;
    const path=unique(all(fp,'POLY').filter(a=>a.data.layerId===48),'器件外形').data.path;
    need(meta(fp).title===part.foot&&same(path,[x0,y0,'L',x1,y0,x1,y1,x0,y1,x0,y0])&&all(fp,'POLY').every(r=>[3,48].includes(r.data.layerId)),'封装或器件外形异常 '+ref);
    need(pads.length===part.pads.length+part.mechanical.length,'焊盘数异常 '+ref);
    for(const h of part.mechanical)unique(pads.filter(r=>unplated(r.data,{...h,x:h.x-c.x,y:h.y-c.y})),'定位孔');
    for(const a of part.pads){
      const {data:u,id:pid}=unique(pads.filter(r=>r.data.num===String(a.number)),ref+'.'+a.number);
      const net=unique(nets.filter(r=>r.id===JSON.stringify(['PAD_NET',id,u.num,pid])),'焊盘网络').data.padNet;
      need(a.net===net&&u.plated===true&&u.layerId===12&&u.centerX+c.x===a.x&&u.centerY+c.y===a.y&&
        u.hole.holeType==='ROUND'&&u.hole.width===a.drill&&u.hole.height===a.drill&&u.defaultPad.padType==='ELLIPSE'&&
        u.defaultPad.width===a.diameter&&u.defaultPad.height===a.diameter&&!u.specialPad.length&&u.padOffsetX===0&&u.padOffsetY===0,
        '焊盘位置、网络或规格偏离设计 '+ref+'.'+a.number);
    }
    seen.add(ref);
  }
  need(seen.size===instances.size,'板上器件有遗漏');
  const tracks=all(pcb,'LINE').map(({data:t})=>({net:t.netName,width:t.width,layer:t.layerId,x1:t.startX,y1:t.startY,x2:t.endX,y2:t.endY}));
  const vias=all(pcb,'VIA').map(({data:v})=>{
    need(v.viaType==='NORMAL'&&!v.ruleName,'过孔类型不符');
    return {net:v.netName,x:v.centerX,y:v.centerY,diameter:v.viaDiameter,drill:v.holeDiameter};
  });
  need(same(tracks,b.tracks)&&same(vias,b.vias),'铜箔或过孔与已审计的布局不同');
  const audit=auditThroughBoard(b,{tracks,vias});
  need(same(audit,b.audit),'铜箔复算与布线阶段不一致');
  return {pins,wires,audit};
}
