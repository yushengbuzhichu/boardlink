import {inspectBus} from './rs485.mjs';
import {repairBus} from './rs485-repair.mjs';
import {terminationSurvey,meterScope} from './rs485-meter.mjs';
import {check} from './rs485-source.mjs';
import {portableKit,readObservations} from './rs485-kit.mjs';
import {powerReport} from './power.mjs';

export const busText=Object.freeze({
  pass:'声明项通过',pending:'待确认',conflict:'存在冲突',straight:'同向',reversed:'反向',unknown:'未确认',
  split:'拆对',paired:'同一绞对',ambiguous:'仍有歧义',blocked:'已拦截',planned:'有返工建议',unchanged:'无须换针或改装',
  inconsistent:'读数不相容',unique:'模型内唯一',unresolved:'联合求解未定',unmeasured:'未录入读数',
  populate:'按预留焊位补装',omit:'改为不装',unplug:'拔除外接终端',bench:'用户自录，未经独立核验',simulation:'模拟读数',
  witness:'已找到共同取值',excluded:'联合排除'
});
export const ohmText=(v,d=2)=>v===null?'开路':Number(v).toFixed(d)+' Ω';
export const placeText=(m,key)=>m.patterns.find(p=>p.key===key)?.placements.join(' + ')||'无终端';
export const intervalText=i=>i.nominal===null?'开路':i.lo.toFixed(2)+'–'+i.hi.toFixed(2)+' Ω';
export const beforeView=r=>r.before??r.current;
export const issuesOf=b=>[...b.issues,...b.electrical.findings.map(f=>({code:f.code,level:f.level,
  at:f.path[0]?.pin??'整机',detail:f.detail,wires:f.pathWires}))];
const worst=states=>states.includes('conflict')?'conflict':states.includes('pending')?'pending':'pass';

function measure(report,meter,obs){
  check(!obs||meter,'检查读数前请提供测阻配置');
  if(!meter)return null;
  const available=report.topology.linear&&report.topology.path.length<=12&&report.electrical.status==='pass'&&
    !report.terms.unknown&&report.segments.every(s=>s.loopOhm!==null&&s.polarity==='straight'&&s.rows.every(w=>w.compatible))&&
    !report.issues.some(i=>['PORT_LEGS','GROUND_PIN','UNMAPPED','INCOMPLETE','NO_COMMON'].includes(i.code));
  if(!available)return {state:'blocked',scope:meterScope,reason:'需要 2–12 站线形接线、各段往返电阻、完整功能针和可识别的并联终端。先核对线序及电气问题。'};
  const term=report.terms;
  if(term.known>meter.maxCount||term.rows.some(row=>row.known.some(t=>Math.abs(t.ohm-meter.ohm)>1e-9)))
    return {state:'blocked',scope:meterScope,reason:'已装终端的标称值或总数不在所选模型内。'};
  return terminationSurvey(report,meter,obs?.readings);
}

function observationsVerdict(m,obs){
  if(!obs)return 'pass';
  if(m.state==='blocked')return 'pending';
  if(m.state==='inconsistent'||!m.candidates.includes(m.design))return 'conflict';
  return m.state==='unique'?'pass':'pending';
}
function evaluate(bus,kit,obs){
  const survey=measure(bus,kit.meter,obs),readingStatus=observationsVerdict(survey,obs);
  const power=kit.power?powerReport(bus.project,kit.power):null;
  if(power?.state==='evaluated'){
    if(power.profile.terminals){
      const names=new Map(bus.stations.flatMap(s=>s.ports.map(p=>[p.port,p.model])));
      for(const t of power.nominal.contactReview?.contacts??[])
        check(names.get(t.port)===t.model,t.port+' 载流声明板座与原理图料号不符');
    }
    const distances=new Map(bus.segments.map(s=>[s.id,1000*s.lengthM]));
    for(const w of power.nominal.branches)if(w.kind==='wire')check(Math.abs(distances.get(w.cable)-w.lengthMm)<1e-6,
      w.id+' 的供电长度与干线单程长度不一致');
  }
  const status=worst([bus.status,power?.status,readingStatus,survey?.state==='blocked'?'pending':'pass']);
  return {status,bus,power,survey,readingStatus};
}

function readingsFor(kit,data){
  const obs=data===undefined?null:readObservations(data);
  if(obs)for(const [id,v] of Object.entries(obs.readings)){
    check(kit.config.stations.some(s=>s.id===id)&&(!kit.meter?.access||kit.meter.access.includes(id)),'无效或不可达测点 '+id);
    check(v==='open'||Number.isFinite(v)&&v>=0&&v<=1e8,id+' 需填有效阻值或 open');
  }
  return obs;
}

// Keep pre-repair evidence separate. A retest can invalidate the returned
// copy without changing the decision that led to making it in the first place.
export function assessBus(input,{observations,fix=false,initialReadings,retest}={}){
  check(!fix||observations===undefined,'原装读数不能用作返工后复测，请另行导出方案，再为新配置录入读数');
  check(fix||initialReadings===undefined&&retest===undefined,'仅返工副本可保留原装读数并单独复测');
  const kit=portableKit(input),obs=readingsFor(kit,fix?initialReadings:observations);
  const after=readingsFor(kit,retest);
  const original=inspectBus(kit.config,kit.netlists);
  const initial=evaluate(original,kit,obs);
  const plan=repairBus(kit.config,kit.netlists);
  let candidate=null;
  if(plan.state==='planned'){
    try{
      const proposed={...kit,config:plan.proposed};
      candidate=evaluate(inspectBus(proposed.config,proposed.netlists),proposed,null);
      if(candidate.status!=='pass')plan.blocks.push({at:'复算',detail:'新配置未通过全部已声明的供电、线序和终端前提'});
      if(plan.roleAssignments!=='1')plan.blocks.push({at:'换针',detail:'并列最优用途分配有 '+plan.roleAssignments+' 种，须人工选定'});
    }catch(e){plan.blocks.push({at:'复算',detail:e.message});}
  }
  if(obs&&initial.readingStatus!=='pass'&&plan.state==='planned')
    plan.blocks.push({at:'测阻',detail:'现场读数与原装声明不一致或尚有歧义，请先核实实际装配'});
  const ready=!!candidate&&!plan.blocks.length&&candidate.status==='pass';
  const applied=!!fix&&ready;
  check(!after||applied,'尚未生成有效返工副本，不能附加复测读数');
  const current=after?evaluate(candidate.bus,{...kit,config:plan.proposed},after):applied?candidate:initial;
  return {format:'boardlink-rs485-review/1',title:original.title,status:current.status,applied,current,
    before:applied?initial:null,plan:{...plan,ready},observations:applied?after:obs,
    ...(applied&&obs?{originalObservations:obs}:{})};
}

export const canIssue=r=>r.plan.ready&&(!r.applied||r.status==='pass');
export function busSummary(r){
  const {bus:b,power:p,survey:m}=r.current,t=b.topology,terms=b.terms;
  const lines=[r.title+'　·　RS-485　'+busText[r.status],
    '来源　'+(r.nativeProofs?'本次专业版实读 '+Object.keys(r.nativeProofs).length+' 站，源文件哈希已核对':'离线网表与装配声明'),
    '主干　'+(t.linear?t.path.join(' → '):'非线形')+'　'+t.lengthM+' m',
    '终端　'+terms.known+' 只已知，'+terms.unknown+' 只未确认　忽略线阻的并联值 '+
      (terms.equivalentOhm===null?'未确定':ohmText(terms.equivalentOhm))+'　'+(terms.positionOK?'位置与阻值符合':'待处理')];
  if(r.before)lines.push('原装　'+busText[r.before.status]+'　'+issuesOf(r.before.bus).map(x=>x.at+' '+x.code).join('、'));
  if(r.originalObservations)lines.push('原装读数　'+busText[r.originalObservations.source]+'　'+busText[r.before.survey.state]);
  if(r.applied&&r.status!=='pass')lines.push('副本复测未通过，暂停签发工单。');
  for(const x of b.reach)lines.push('  '+x.id+'　'+x.metres+' m　'+busText[x.polarity]+'　'+x.trace.map(p=>p.pin).join(' → '));
  for(const f of issuesOf(b))lines.push(f.code+'　'+f.at+'　'+f.detail);
  const q=r.plan;
  lines.push('方案　'+(r.applied?'已在新副本复查':q.ready?'可在副本中复算':q.blocks.length?'已拦截':busText[q.state])+
    (q.moves!==null?'　移动 '+q.moves+' 个触点，调整 '+q.actions.length+' 处终端':''));
  if(q.ready)for(const g of q.groups)lines.push('  '+g[0].port+'　'+g.map(v=>v.cable+':'+v.core+' 针 '+v.from+' → '+v.to).join('，'));
  if(q.ready)for(const a of q.actions)lines.push('  '+a.station+'/'+a.ref+'　'+busText[a.action]+'　'+ohmText(a.ohm));
  for(const x of q.blocks)lines.push('  '+x.at+'　'+x.detail);
  if(p?.state==='evaluated'){
    lines.push('供电　'+busText[p.status]+'　指定断芯 '+p.trials.length+' 项，未过 '+p.failed.length+' 项');
    for(const d of p.nominal.loads)lines.push('  '+d.id+'　最低 '+d.minV.toFixed(4)+' V　裕量 '+d.marginMv.toFixed(2)+' mV');
    if(p.trials.length)lines.push('  最差断芯裕量 '+(p.trials.some(c=>c.state==='open')?'存在开路':Math.min(...p.trials.map(c=>c.marginMv)).toFixed(2)+' mV'));
  }else if(p)lines.push('供电　请先修正电气问题');
  if(m?.state==='blocked')lines.push('测阻　'+m.reason);
  else if(m){
    lines.push('验首末　'+m.verifyEnds.stations.join(' + ')+'　可区分 '+m.verifyEnds.distinguishable+'/'+m.verifyEnds.pairs+' 对',
      '位置模型　'+m.patterns.length+' 种装法　'+m.fixed.ambiguous+' 对区间无法保证分开');
    if(r.observations){
      lines.push(busText[r.observations.source]+'　'+busText[m.state]+'　剩余 '+m.candidates.length+' 种　联合排除 '+m.joint.excluded.length+' 种');
      for(const key of m.candidates.slice(0,8))lines.push('  '+placeText(m,key));
      if(m.remaining)lines.push('建议再测 '+m.remaining.id+'，按区间最坏剩 '+m.remaining.worstRemaining+' 种');
      if(m.state==='inconsistent')lines.push('请复测并检查额外并联路径、线阻与仪表设置。');
    }
  }
  if(m)lines.push(m.scope);
  return [...lines,b.scope,q.scope].join('\n');
}
