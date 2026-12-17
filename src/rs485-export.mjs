import {busText,beforeView,placeText,issuesOf,canIssue} from './rs485-review.mjs';
import {legLabels} from './rs485-source.mjs';
import {powerCSV,currentCSV,contactCSV} from './power-review.mjs';
import {powerHTML} from './power-html.mjs';
import {busHTML} from './rs485-html.mjs';
import {meterTicket,meterTemplate} from './rs485-ticket.mjs';

const json=x=>JSON.stringify(x,null,2)+'\n';
const csvField=v=>{
  let s=String(v??'');
  if(typeof v==='string'&&(/^\s*[=+@\-＝＋＠－]/u.test(s)||/[\r\n\t]/.test(s)))s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
};
const csv=rows=>'\uFEFF'+rows.map(row=>row.map(csvField).join(',')).join('\r\n')+'\r\n';
const round=x=>x===null?'开路':Number(x.toFixed(8));
const yn=v=>v?'是':'否';

export function busContacts(b){
  const rows=[['线束','长度_m','芯号','物理线对','A端','A针','A锁定','A网名','A功能','B端','B针','B锁定','B网名','B功能','功能相容','芯线限制','允许数据对']];
  for(const s of b.segments)for(const w of s.rows)rows.push([s.id,s.lengthM,w.id,w.pair,s.from,w.a,yn(w.lockA),w.aNet,
    legLabels[w.source],s.to,w.b,yn(w.lockB),w.bNet,legLabels[w.destination],yn(w.compatible),
    w.allowed?.map(k=>legLabels[k]).join(' / '),s.dataPairs?.join(' / ')]);
  return csv(rows);
}

export function busWorkOrder(q){
  if(!q.ready)throw Error('方案未完成全部复算，不能导出返工单');
  const rows=[['组号','断电作业','站点或接口','线束','芯号或位号','物理对','原针','目标针','用途或电阻','实物已确认','返工后复测','复核代号']];
  let group=0;
  for(const cycle of q.groups){
    group++;
    for(const m of cycle)rows.push([group,'同组全部退出后再逐根复位',m.port,m.cable,m.core,m.pair,m.from,m.to,m.label,'','','']);
  }
  for(const a of q.actions)rows.push([++group,busText[a.action],a.station,'',a.ref,'','','',a.ohm+' Ω','','','']);
  return csv(rows);
}

export function busRanges(m){
  const rows=[['候选装配','沿途数量','配置声明','目标装法','站点','允许测量','理想读数_Ω','下限_Ω','上限_Ω','录入读数_Ω','符合全部读数','联合检查']];
  for(const p of m.patterns)for(const [i,id] of m.path.entries()){
    const a=p.ranges[i],t=m.joint.tests.find(x=>x.key===p.key);
    rows.push([placeText(m,p.key),p.key,yn(p.key===m.design),yn(p.key===m.target),id,yn(m.settings.access.includes(id)),
      round(a.nominal),round(a.lo),round(a.hi),m.observed[id],m.state==='unmeasured'?'未测':t?.status==='unresolved'?'未定':yn(m.candidates.includes(p.key)),
      t?busText[t.status]:m.state==='unmeasured'?'未测':'单站范围不符']);
  }
  return csv(rows);
}

export async function busFiles(kit,r){
  const b=r.current.bus,m=r.current.survey,p=r.current.power,initial=beforeView(r).bus;
  const files={'index.html':busHTML(r),'report.json':json(r),'kit.json':json(r.applied?{...kit,config:r.plan.proposed}:kit),
    'system.json':json(b.project),'contacts.csv':busContacts(b)};
  if(r.applied){
    files['original-kit.json']=json(kit);
    files['original-contacts.csv']=busContacts(initial);
  }else if(r.plan.ready)files['proposed-kit.json']=json({...kit,config:r.plan.proposed});
  if(canIssue(r))files['work-order.csv']=busWorkOrder(r.plan);
  const findings=[['阶段','检查码','位置','等级','说明','关联线芯']];
  for(const [step,view] of [['原装',beforeView(r)],...(r.applied?[['副本复核',r.current]]:[])])
    for(const f of issuesOf(view.bus))findings.push([step,f.code,f.at,busText[f.level],f.detail,f.wires.join(' / ')]);
  files['findings.csv']=csv(findings);
  if(m?.patterns){
    files['ranges.csv']=busRanges(m);
    const ticket=await meterTicket(r.current);
    files['meter-sheet.csv']=meterTemplate(ticket);
    if(r.observations)files['meter-return.csv']=meterTemplate(ticket,r.observations);
  }
  if(r.originalObservations){
    files['original-readings.json']=json(r.originalObservations);
    if(r.before.survey?.patterns)files['original-meter-return.csv']=meterTemplate(await meterTicket(r.before),r.originalObservations);
  }
  if(r.observations)files['readings.json']=json(r.observations);
  if(p?.state==='evaluated'){
    files['power.html']=powerHTML(p);files['loads.csv']=powerCSV(p);files['currents.csv']=currentCSV(p);
    if(p.contactScope)files['terminal-current.csv']=contactCSV(p);
  }
  return files;
}
