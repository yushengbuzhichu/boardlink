import {isDeepStrictEqual as same} from 'node:util';
import {electricalPcbNetlist,cleanAdapterNetlist} from './adapter-io.mjs';
import {readNetlist,parseJSON} from './netlist.mjs';
import {digest} from './eda.mjs';

const need=(v,msg)=>{if(!v)throw Error('采集站实读 · '+msg);};
export const stationViews=Object.freeze({drc:true,pcbNetlist:true,connectorPads:true,boardPads:true,
  schematicFrame:{x1:-50,x2:1950,y1:-25,y2:1260},pcbFrame:{x1:-100,x2:5160,y1:-140,y2:3290}});
const close=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<.11;
const matchPad=(seen,wanted)=>{
  const [form,w,h]=seen.shape??[],[type,drill]=seen.hole??[],d=wanted.diameter??wanted.drill;
  return seen.layer===12&&seen.net===(wanted.net??'')&&seen.number===String(wanted.number??'')&&
    seen.plated===(wanted.plated??true)&&close(seen.x,wanted.x)&&close(seen.y,wanted.y)&&
    form==='ELLIPSE'&&type==='ROUND'&&close(w,d)&&close(h,d)&&close(drill,wanted.drill);
};
const single=(list,tag)=>{
  need(list.length===1,'焊盘或孔缺失、重复或不符合设计 '+tag);
  return list[0];
};
/** getAll can include embedded pads on some editor builds. Reconcile every
 * extra record with a component pad by number, shape, net and coordinates. */
export function verifyPads(board,pads,all){
  const expected=board.parts.flatMap(p=>[...p.pads,...p.mechanical].map(a=>({...a,ref:p.ref})));
  need(Array.isArray(pads)&&Array.isArray(all)&&pads.length===expected.length,'器件焊盘与孔数量不符');
  for(const h of expected)single(pads.filter(t=>t.ref===h.ref&&matchPad(t,h)),h.ref+'.'+(h.number??'定位孔'));
  const mounting=board.mounting.map(h=>single(all.filter(t=>matchPad(t,h)),'安装孔'));
  const rest=all.filter(h=>!mounting.includes(h));
  need(!rest.length||rest.length===expected.length,'板上存在未能辨识的额外焊盘');
  if(rest.length)for(const h of expected)single(rest.filter(t=>matchPad(t,h)),h.ref+'.'+(h.number??'定位孔'));
  return {electrical:pads.filter(x=>x.plated).length,locating:pads.filter(x=>!x.plated).length,mounting:mounting.length};
}
export function compactStationNetlist(text,cleaned){
  const raw=parseJSON(text),rows=Object.values(raw.components);
  return {version:cleaned.version,components:cleaned.components.map(c=>{
    const props=single(rows.filter(t=>t.props?.Designator===c.designator),c.designator).props;
    need(typeof props.Name==='string'&&typeof props.FootprintName==='string','缺少型号或封装 '+c.designator);
    return {...c,name:props.Name,footprint:props.FootprintName};
  })};
}
export function verifyStationModel(b,netlist){
  const parsed=readNetlist(netlist);
  need(!parsed.warnings.length&&parsed.components.length===b.parts.length,'器件数量或位号异常');
  for(const p of b.parts){
    const row=single(netlist.components.filter(c=>c.designator===p.ref),p.ref);
    const actual=single(parsed.components.filter(c=>c.ref===p.ref),p.ref);
    need(p.name===row.name&&p.foot===row.footprint,'型号或封装不同 '+p.ref);
    need(same(actual.pins.map(({number,net})=>[number,net]),p.pads.map(({number,net})=>[String(number),net])),
      '针号或网络不同 '+p.ref);
  }
}
export function verifyStationRead(b,r,format){
  const {pcb,schematic}=r.views;
  need(r.proof.sessionClosed&&r.proof.sourceUnchanged&&r.proof.consistent&&same(r.proof.before,r.proof.after),'原始工程或会话状态异常');
  const sch=compactStationNetlist(r.text,cleanAdapterNetlist(r.text));
  const copper=compactStationNetlist(pcb.netlist,electricalPcbNetlist(pcb.netlist,pcb.pads));
  need(same(copper,sch),'两份网表的器件、针号、封装或网络不一致');
  verifyStationModel(b,sch);
  for(const check of [pcb.check,schematic.check])need(check?.passed&&check.count===0,'DRC 未通过');
  const drc={schematic:schematic.check,pcb:pcb.check};
  const pads=verifyPads(b,pcb.pads,pcb.boardPads);
  const holes=pcb.boardPads.filter(p=>b.mounting.some(h=>matchPad(p,h)));
  const geometry={components:pcb.pads,mounting:holes};
  return {sch,copper,geometry,evidence:{format,proof:r.proof,drc,pads,matching:true,kind:b.kind,
    netlistSha256:digest(JSON.stringify(sch)),geometrySha256:digest(JSON.stringify(geometry)),audit:b.audit,comparison:b.comparison}};
}
