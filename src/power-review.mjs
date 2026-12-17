import {record} from './netlist.mjs';
import {powerReport} from './power.mjs';
import {planPower,planMargins} from './power-plan.mjs';

export const powerVerdict=Object.freeze({
  blocked:'先处理整机电气问题',open:'回路断开',pass:'通过',pending:'待确认',conflict:'未通过',
  incomplete:'未遍历完候选',optimal:'最少换芯方案',unchanged:'现有配置已达标',
  infeasible:'备料范围内无解',disconnected:'改线规无法恢复断路',unrated:'未设上限'
});
export const powerProblem=Object.freeze({
  UNDERVOLTAGE:'负载欠压',OVERVOLTAGE:'负载过压',CORE_OVERLOAD:'单芯超限',
  CONTACT_OVERLOAD:'触点超过设计上限',CONTACT_SHARING_REVIEW:'并联总流超过单触点表值，须复核均流',
  OPEN_BOTH:'正线和回地均断开',OPEN_FEED:'正线断开',OPEN_RETURN:'回地断开',
  NO_COMMON_REFERENCE:'两端无共地参考',LOGIC_HIGH:'高电平裕量不足',LOGIC_LOW:'低电平裕量不足',
  voltageReserve:'电压储备不足',logicReserve:'逻辑电平储备不足',open:'回路断开'
});
export const mv=(n,d=2)=>n==null?'—':Number(n.toFixed(d)).toFixed(d);
export const trialName=r=>r.open.length?r.open.join(' + '):'未断芯';
export const powerCases=r=>r.state==='blocked'?[]:[r.nominal,...r.trials,...(r.selected?[r.selected]:[])];
export const isRequired=t=>t.required!==false;
export const trialRole=t=>!t.open.length?'正常运行':t.required===true?'单芯目标':t.required===false?'额外排查':'指定断开';
export const caseText=r=>r.issues.length?r.issues.map(t=>t.id+' '+powerProblem[t.code]).join('、'):'已声明项通过';
const expected=r=>powerCases(r).filter(isRequired);
export function scorePower(r,goal){
  if(r.state!=='evaluated')return r;
  if(!goal)return r;
  for(const t of powerCases(r)){
    t.reserve=planMargins([t],goal);
    if(!t.reserve.pass&&isRequired(t))r.status='conflict';
  }
  r.goal=goal;
  return r;
}
export const casePassed=r=>r.status==='pass'&&r.reserve?.pass!==false;
export const caseLabel=r=>r.state==='open'?'回路断开':r.status!=='pass'?caseText(r):
  r.reserve?.pass===false?powerProblem[r.reserve.reason]:'已声明项通过';
export function assessPower(data,profile,{open=[],scan=false,stock,fix=false,budget}={}){
  if(!record(profile)||stock!==undefined&&!record(stock))throw Error('供电和备料清单需要 JSON 对象');
  if(fix&&!stock)throw Error('采用改线方案需要提供备料清单');
  const r=powerReport(data,profile,{open,scan});
  if(r.state==='blocked'||!stock)return r;
  const plan=planPower(data,profile,stock,{open,budget});
  scorePower(r,plan.goal);
  if(fix&&plan.exact&&plan.feasible){
    const after=scorePower(powerReport(data,plan.profile,{open,scan}),plan.goal);
    if(after.status!=='pass'||!expected(after).every(casePassed))throw Error('改线后独立复核失败，未采用候选');
    return {...after,applied:true,plan,before:r};
  }
  return {...r,plan,applied:false};
}
export function powerSummary(r){
  const lines=[r.title+'　·　线束供电复核　'+powerVerdict[r.status],
    '来源　'+(r.nativeProofs?'本次经专业版 CLI 读取 '+Object.keys(r.nativeProofs).length+' 份工程':'装配清单或离线网表')];
  if(r.state==='blocked')return [...lines,'原装电气检查未通过，未计算。'+r.electrical.codes.join('、')].join('\n');
  lines.push('工况　'+r.profile.title);
  if(r.goal)lines.push('另要求负载电压储备 '+r.goal.reserveMv+' mV、逻辑储备 '+r.goal.logicReserveMv+' mV。');
  for(const t of powerCases(r)){
    const name=trialRole(t)+'　'+trialName(t);
    lines.push(name+'　'+caseLabel(t)+(t.state==='solved'?'　最小负载裕量 '+mv(t.marginMv)+' mV · '+t.weakest:''));
    if(t.contactReview?.weakest){
      const w=t.contactReview.weakest;
      lines.push('  触点最小裕量 '+mv(w.marginMa)+' mA　'+w.pin+' · '+w.core+' · '+w.model+' · AWG '+w.awg+
        '　峰值 '+mv(w.peakMa)+' mA，表值 '+w.ratedMa+' mA，设计上限 '+mv(w.limitMa)+' mA');
    }
    if(t.state==='solved'&&(t===r.nominal||t===r.selected)){
      for(const d of t.loads)lines.push('  '+d.id+'　'+mv(d.minV,5)+'–'+mv(d.maxV,5)+' V，满载正线 '+mv(d.positiveMv)+
        ' mV，回地 '+mv(d.returnMv)+' mV，裕量 '+mv(d.marginMv)+' mV');
      for(const p of t.signals)lines.push('  '+p.id+(p.connected?'　高 / 低裕量 '+mv(p.highMarginMv)+' / '+mv(p.lowMarginMv)+' mV':'　无共地参考'));
    }
  }
  if(r.contactScope)lines.push(r.contactScope);
  if(r.nominal.unrated?.length)lines.push('未设电流上限　'+r.nominal.unrated.join('、'));
  if(r.scan)lines.push('额外排查仅供定位，不计入指定目标。');
  if(r.plan){
    const p=r.plan;
    lines.push(powerVerdict[p.state]+'　已核算 '+p.checked+' 组　'+(r.applied?'已在新配置复算':'未更改配置'));
    for(const t of p.changes??[])lines.push('  '+t.id+'　AWG '+t.oldAwg+' → '+t.awg+'，'+t.candidate+'，'+t.lengthMm+' mm');
    if(r.applied)lines.push('最低目标工况电压裕量 '+mv(Math.min(...p.scores.map(v=>v.voltage)))+' mV');
    lines.push(p.scope);
  }
  return [...lines,r.scope].join('\n');
}

const field=v=>{
  let s=String(v??'');
  if(typeof v==='string'&&(/^\s*[=+@\-＝＋＠－]/u.test(s)||/[\t\r\n]/.test(s)))s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
};
const csv=rows=>'\uFEFF'+rows.map(row=>row.map(field).join(',')).join('\r\n')+'\r\n';
const num=(x,n=6)=>x==null?'':Number(x.toFixed(n));
export function powerCSV(r){
  const rows=[['用途','断开线芯','计入目标','结果','负载针','来源针','回地针','最大需求_mA','正线满载_mV',
    '回地满载_mV','最小电压_V','最大电压_V','要求下限_V','要求上限_V','最小裕量_mV','最不利电压的满载支路','工况说明']];
  if(r.state==='blocked')rows.push(['电气拦截','','是',powerVerdict[r.status],...Array(12).fill(''),r.electrical.codes.join(' / ')]);
  for(const t of powerCases(r)){
    const prefix=[trialRole(t),trialName(t),isRequired(t)?'是':'否',casePassed(t)?'通过':'未通过'];
    if(t.state==='open'){
      for(const issue of t.issues)rows.push([...prefix,issue.id,...Array(11).fill(''),powerProblem[issue.code]]);
      continue;
    }
    for(const d of t.loads)rows.push([...prefix,d.id,d.sourcePin,d.loadReturn,d.ma,num(d.positiveMv),num(d.returnMv),
      num(d.minV,9),num(d.maxV,9),...d.allowedV,num(d.marginMv),d.corner.join(' / '),caseLabel(t)]);
  }
  return csv(rows);
}
export function currentCSV(r){
  const rows=[['用途','断开线芯','支路','类别','A针','B针','单程_mm','AWG','线阻依据','20℃_mΩ每米','导体_℃','A端_mΩ','B端_mΩ',
    '支路_mΩ','满载_A到B_mA','最小_A到B_mA','最大_A到B_mA','峰值绝对值_mA','上限_mA','余量_mA','满载损耗_mW','电流核对']];
  for(const t of powerCases(r))for(const e of t.branches??[]){
    rows.push([trialRole(t),trialName(t),e.id,e.kind==='mating'?'固定插合':e.net==='feed'?'正线':'回流',
      e.a,e.b,e.lengthMm,e.awg,e.kind==='mating'?'固定阻值':e.specified?'指定值':'标准退火铜',e.dcr20,e.temperatureC,
      e.endsMohm?.[0],e.endsMohm?.[1],num(e.mohm),num(e.ma),num(e.current.min),num(e.current.max),num(e.peakMa),e.maxMa,
      num(e.marginMa),num(e.lossMw),powerVerdict[e.status]]);
  }
  return csv(rows);
}
export function contactCSV(r){
  const rows=[['装配','验收工况','断开线芯','计入目标','线芯','实际针脚','板座','总孔数','压接件','AWG','绝缘外径_mm',
    '峰值_mA','全回路表值_mA','使用比例_%','设计上限_mA','余量_mA','触点核对','并联线芯','并联组峰值_mA','最小单触点表值_mA','并联复核','原厂资料']];
  for(const x of r.before?[r.before,r]:[r])for(const t of powerCases(x)){
    const audit=t.contactReview;
    if(!audit)continue;
    const groups=new Map(audit.parallel.flatMap(g=>g.cores.map(id=>[id,g])));
    for(const v of audit.contacts){
      const g=groups.get(v.core);
      rows.push([x===r?'当前':'改前',trialRole(t),trialName(t),isRequired(t)?'是':'否',v.core,v.pin,v.model,v.count,v.contact,
        v.awg,v.odMm,num(v.peakMa),v.ratedMa,v.usePct,num(v.limitMa),num(v.marginMa),powerVerdict[v.status],g?.cores.join(' / '),
        num(g?.peakMa),g?.ratedMa,g?(g.review?'须专项复核':'未超单触点表值'):'',v.source]);
    }
  }
  return csv(rows);
}
export function wirePlanCSV(plan){
  if(!plan?.exact||!plan.feasible)throw Error('没有已完整复算的最少换芯方案');
  const rows=[['线芯','A针','B针','备料','旧AWG','新AWG','绝缘外径_mm','长度_mm','原电阻_mΩ','新电阻_mΩ','保留限流_mA',
    'A端拟选板座','A端线壳','A端压接件','B端拟选板座','B端线壳','B端压接件','实际复测_mΩ','复核人代号']];
  for(const c of plan.changes)rows.push([c.id,c.from,c.to,c.candidate,c.oldAwg,c.awg,c.odMm,c.lengthMm,
    num(c.oldMohm),num(c.mohm),c.maxMa,...c.ends.flatMap(e=>[e.model,e.mate,e.contact]),'','']);
  return csv(rows);
}
