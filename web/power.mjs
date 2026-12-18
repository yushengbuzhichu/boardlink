import {E,icon,badge,btn,section,stat,pick,busy} from './ui.mjs';
import {inspectSystem} from '/src/system.mjs';
import {verifySeatModels} from '/src/keying-field.mjs';
import {assembleRig,boardIds} from '/src/rig.mjs';
import {patchAssembly} from '/src/bindings.mjs';
import {powerHTML} from '/src/power-html.mjs';
import {powerVerdict as verdict,powerProblem,powerCases,casePassed,caseLabel,trialName,trialRole,
  mv,powerCSV,currentCSV,contactCSV,wirePlanCSV} from '/src/power-review.mjs';
import {canScan,powerTemplate,parameterView,readParameterView,terminalView,readTerminalView,fileView,listenUpload,readPowerFile} from './power-forms.mjs';
import {saveFile} from './dialogs.mjs';

const viewNames={redundant:'九芯双回地 · 演示',pump:'循环泵 · 断芯与触点',v1:'八芯单回地 · 演示',current:'使用整机检查中的装配'};
const json=v=>JSON.stringify(v,null,2)+'\n';
const tone=(n,goal=0)=>n==null?'':n+1e-7>=goal?'good':'bad';
const status=v=>v?'pass':'conflict';
const peak=x=>x==null?'—':mv(x,1);
const simple=(head,rows)=>`<div class="table-wrap"><table><thead><tr>${head.map(h=>'<th>'+E(h)+'</th>').join('')}</tr></thead>
  <tbody>${rows}</tbody></table></div>`;
const targetCases=r=>powerCases(r).filter(t=>t.required!==false);
const lowest=r=>r.state==='solved'?r.loads.find(d=>d.id===r.weakest):null;
const usable=j=>Object.entries(j.links).filter(([k,id])=>id&&!id.startsWith('upload-')&&j.system.boards.some(b=>b.id===k));
const enabled=(j,extra=false)=>j.busy||extra?'disabled':'';
const effective=j=>({...j,profile:j.report?.profile??j.profile});
const active=(j,r=j.report)=>powerCases(r)[j.focus]??r.nominal;

function heading(s,j){
  const r=j.report,source=j.proofs?'专业版实读 '+Object.keys(j.proofs).length+' 份工程':j.mode==='current'?'当前装配':j.mode==='pump'?'装配声明示例':j.origin??'工程网表回放';
  const demo=j.mode!=='current';
  return `<div class="heading pwr-head"><div><span class="eyebrow">线束供电　/　${E(source)}</span>
    <div class="row tight"><h1>压降与回流</h1>${r&&!j.busy?badge(r.status,r.state==='blocked'?'电气拦截':(r.applied?'改线后':'当前目标')+' · '+verdict[r.status]):''}</div></div>
    <div class="row end">${pick('pwr-source',viewNames,j.mode,'供电复核装配')}
    ${usable(j).length?btn('pwr-native','从专业版重读','refresh','',enabled(j,s.edaBusy)):''}
    ${btn('pwr-params','线束参数','gear','',enabled(j,r?.state==='blocked'))}
    ${btn('pwr-export','导出','down','primary',enabled(j,!r))}</div></div>
    <div class="pwr-context"><span>${icon('chip',15)} ${E(j.system.title)}　·　${j.system.boards.length} 板</span>
    <span>${E(j.profile?.title??'未导入线束参数')}${demo?'　·　不改变整机检查页装配':''}</span>
    <div class="row tight">${j.mode==='station'?btn('goto:rs485','回到总线','back','sm ghost'):''}${j.mode==='keys'?btn('goto:keying','回到端子防呆','back','sm ghost'):''}${r?.state==='evaluated'?btn('pwr-rate',r.contactScope?'触点选型':'启用触点核对','shield','sm soft',enabled(j)):''}${btn('pwr-json:profile','供电配置','file','sm ghost',enabled(j,r?.state==='blocked'))}
    ${btn('pwr-json:stock','备料清单','edit','sm ghost',enabled(j,!r||r.state==='blocked'))}</div></div>`;
}
function summary(r){
  const cases=targetCases(r),passed=cases.filter(casePassed),continuous=cases.filter(c=>c.state==='solved');
  const min=continuous.length===cases.length?Math.min(...cases.map(t=>t.marginMv)):null;
  const l=lowest(r.nominal),loss=r.nominal.lossMw;
  const points=cases.map(t=>t.contactReview?.weakest).filter(Boolean);
  const worst=points.length===cases.length?points.reduce((a,b)=>a.marginMa<=b.marginMa?a:b):null;
  const review=cases.some(t=>t.contactReview?.parallel.some(g=>g.review));
  return `<div class="stats pwr-stats">
    ${stat('正常工况 · 最低裕量负载',l?mv(l.minV,4)+' V':'回路断开',l?l.id+'　下限 '+l.allowedV[0]+' V':'暂不复算',status(!!l&&l.lowMarginMv+1e-7>=(r.goal?.reserveMv??0)))}
    ${stat('目标中最小电压裕量',min===null?'有断路':mv(min)+' mV','储备要求 ≥ '+(r.goal?.reserveMv??0)+' mV',status(min!==null&&min+1e-7>=(r.goal?.reserveMv??0)))}
    ${stat('达标工况',passed.length+' / '+cases.length,'正常与指定故障分别检查',r.status)}
    ${r.contactScope?stat('目标中最小触点余量',worst?mv(worst.marginMa)+' mA':'有断路',
      !worst?'缺少完整分流结果':review?'并联总流须专项复核':worst.pin+' · '+worst.core,
      !worst?'pending':status(worst.marginMa>=-1e-7&&!review)):stat('正常工况 · 满载线损',loss==null?'—':mv(loss)+' mW',r.nominal.unrated?.length?r.nominal.unrated.length+' 条支路未设限流':'含端接与固定插合损耗')}</div>`;
}
function trialList(j){
  const r=j.report,all=powerCases(r),before=r.before?powerCases(r.before):null;
  function test(t,i){
    const label=t.open.length?trialName(t):'正常运行',pass=casePassed(t);
    const value=x=>x.state==='open'?'断路':r.contactScope?mv(x.contactReview?.weakest?.marginMa):mv(x.marginMv);
    return `<button type="button" data-act="pwr-test:${i}" class="pwr-trial ${j.focus===i?'active':''} ${pass?'success':'failure'}" aria-pressed="${j.focus===i}">
      <span>${icon(pass?'check':'warn',15)}<b>${E(label)}</b></span>
      ${before?'<span class="digits muted">'+value(before[i])+'</span>':''}<span class="digits ${pass?'good':'bad'}">${value(t)}</span>${icon('chev',15)}</button>`;
  }
  const list=all.map((t,i)=>({t,i})),targets=list.filter(x=>x.t.required!==false),more=list.filter(x=>x.t.required===false);
  const group=a=>a.map(({t,i})=>test(t,i)).join(''),unit=r.contactScope?'mA':'mV';
  return `<section class="panel pwr-tests ${before?'pwr-compare':''}">${section('断线试验','选择一行查看电压与分流',btn('pwr-params','设置目标','gear','sm'))}
    <div class="pwr-trial pwr-caption"><span>${r.contactScope?'触点余量':'验收工况'}</span>${before?'<span>改前 '+unit+'</span>':''}<span>${before?'改后':'裕量'} ${unit}</span><span></span></div>
    <div class="pwr-targets">${group(targets)}</div>
    ${more.length?`<details class="pwr-more" ${j.more||active(j).required===false?'open':''}><summary>额外排查 · ${more.length} 根，${more.filter(x=>!casePassed(x.t)).length} 项未通过</summary>
      <p class="footnote">每根单独断开，不计入目标。</p>${group(more)}</details>`:''}
    ${r.scan?'':'<p class="footnote mt8">可选线芯超过 128 根，仅计算指定断开目标。</p>'}
    <p class="footnote mt8">${r.contactScope?'数值为触点最小余量。红色图标表示任一检查未通过，电压裕量见负载图。':'数值为最低负载电压裕量。标红也可能是单芯电流或逻辑电平超限。'}</p></section>`;
}
function loadChart(j,t){
  const r=j.report,cap=trialRole(t)+' · '+trialName(t),tag=casePassed(t);
  const head=section(cap,'按每个负载允许的电压区间复核',badge(status(tag),t.state==='open'?'回路断开':tag?'达标':'未达标'));
  if(t.state==='open')return `<section class="panel pwr-loads">${head}<div class="pwr-open">
    ${icon('warn',35)}<h3>回路已断开，无法重新分流</h3>${t.issues.map(i=>'<p>'+E(i.id)+'　'+E(powerProblem[i.code])+'</p>').join('')}
    <p class="footnote">缺少正线或回地时，其他支路的状态也可能变化。停止本工况的整组电压计算。</p>
    ${btn('pwr-test:0','查看正常工况','back','soft')}</div></section>`;
  const why=tag?'本工况已声明的检查项达标。'+(t.unrated.length?t.unrated.length+' 条支路未设电流上限。':'')+
    (t.signals.length?'':'未指定信号阈值，未评估逻辑电平。'):caseLabel(t);
  const items=t.loads.map((d,i)=>{
    const allowed=(d.sourceV[0]-d.allowedV[0])*1000;
    const max=Math.max(1,Math.abs(d.positiveMv)+Math.abs(d.returnMv),allowed)*1.09;
    const width=n=>(100*Math.abs(n)/max).toFixed(5)+'%';
    const title=j.system.boards.find(b=>d.id.startsWith(b.id+'/'))?.name;
    const target=r.goal?.reserveMv??0,old=r.before?active(j,r.before).loads?.[i]:null;
    return `<article class="pwr-meter">
      <div class="pwr-meter-top"><div><button class="pwr-pin" type="button" data-act="pwr-pin:${i}">${E(d.id)} ${icon('link',13)}</button> <small>${E(title)} · ${d.ma} mA</small></div>
      <div><b>${mv(d.minV,4)} V</b> <span class="${tone(d.marginMv,target)}">${d.marginMv>0?'+':''}${mv(d.marginMv)} mV</span></div></div>
      <div class="pwr-meter-line" aria-label="满载正线 ${mv(d.positiveMv)} 毫伏，回地 ${mv(d.returnMv)} 毫伏，欠压预算 ${mv(allowed)} 毫伏">
      <i style="width:${width(d.positiveMv)}"></i><i style="width:${width(d.returnMv)}"></i><b style="left:${width(allowed)}"></b></div>
      <div class="pwr-meter-text"><span>正线 ${mv(d.positiveMv)}　回地 ${mv(d.returnMv)} mV</span>
      <span>${old?'改前 '+mv(old.minV,4)+' V　':''}限值 ${d.allowedV.join('–')} V</span></div></article>`;
  }).join('');
  return `<section class="panel pwr-loads">${head}
    <div class="pwr-legend"><span><i></i>满载正线</span><span><i></i>满载回地</span><span><i></i>欠压预算</span><span>条长按各自预算缩放</span></div>
    ${items}<div class="message ${status(tag)}">${icon(tag?'check':'warn',16)}${E(why)}</div>
    <p class="footnote mt8">显示最低输入电压和上下限中更小的裕量。图中条长取满载压降绝对值。点针脚可查看工程定位。</p></section>`;
}

function planCard(j){
  const r=j.report,p=r.plan;
  const call=(op,label)=>btn('pwr-'+op,label,op==='apply'?'check':op==='undo'?'back':'wiring','primary');
  if(!p){
    return `<section class="panel pwr-suggest"><div>${icon('wiring',24)}<div><h2>${j.stock?'在现有备料里找最少换芯方案':'根据可用线材求换芯方案'}</h2>
      <p>${j.stock?'核对两端压接件、绝缘外径、锁定线芯和储备目标，再逐一复算。':'导入备料清单，指定可更换的线芯、压接件和电压储备。'}</p></div></div>
      ${j.stock?call('plan','求最少换芯'):call('json:stock','导入备料')}</section>`;
  }
  const exact=p.exact&&p.feasible;
  const msg=p.witness?'断开 '+p.witness.open.join('、')+' 使 '+p.witness.affected.map(v=>v.id).join('、')+' 失去回路，加粗导体不能恢复连接。':
    !p.exact?'搜索预算用尽。当前结果未证明最优，不允许采用。':
    !p.feasible?'该备料范围内没有同时达到目标的配置。核对锁定芯、线材范围和插头。':
    !p.changes.length?'已满足所有要求，无需换芯。':
    '在核对的候选中至少更换 '+p.changes.length+' 根，额外标称铜体积 '+mv(p.addedMm3)+' mm³。';
  const rows=(p.changes??[]).map(c=>`<div class="pwr-change"><div class="row between"><b class="mono">${E(c.id)}</b>
    <span class="pwr-awg">AWG ${c.oldAwg} → ${c.awg}</span></div><p>${E(c.from)} → ${E(c.to)}</p>
    <small>${E(c.candidate)}　·　${c.lengthMm} mm　·　外径 ${c.odMm} mm</small></div>`).join('');
  const action=r.applied?call('undo','对照改线前'):exact&&p.changes.length?call('apply','采用并复算'):'';
  return `<section class="panel pwr-plan">${section(r.applied?'已采用 · 最少换芯方案':verdict[p.state],msg,
      '<div class="row tight">'+btn('pwr-json:stock','调整备料','edit','sm')+action+'</div>')}
    ${rows?'<div class="pwr-changes">'+rows+'</div>':''}
    <details><summary>核算 ${p.checked} 组 · 排除 ${p.rejected.length} 项备料组合 · 查看依据</summary>
      <p>${E(p.title)}　要求负载储备 ${p.goal.reserveMv} mV，逻辑电平储备 ${p.goal.logicReserveMv} mV。</p>
      ${p.layers.length?simple(['改动根数','已核算','可行','当前层已遍历'],p.layers.map(l=>`<tr><td>${l.changes}</td><td>${l.checked}</td><td>${l.feasible}</td><td>${l.complete?'是':'否'}</td></tr>`).join('')):''}
      ${p.rejected.map(x=>'<p class="footnote">'+E(x.id+' · '+x.candidate+'　'+x.reason)+'</p>').join('')}
    </details><p class="footnote mt8">${E(p.scope)}</p></section>`;
}

function terminalList(j,t){
  const r=j.report,a=t.contactReview;
  if(!a)return '';
  const old=new Map((r.before?active(j,r.before).contactReview?.contacts??[]:[]).map(x=>[x.pin,x]));
  const display=x=>'<td class="'+tone(x)+'"><b>'+mv(x)+'</b></td>';
  const rows=a.contacts.map(c=>`<tr><td><b>${E(c.pin)}</b></td><td>${E(c.core)}</td><td>${E(c.model)}</td>
      <td>${c.awg} / ${c.odMm}</td><td>${mv(c.peakMa)}</td><td>${c.ratedMa}</td><td>${c.usePct}%</td><td>${mv(c.limitMa)}</td>
      ${r.before?display(old.get(c.pin)?.marginMa):''}${display(c.marginMa)}</tr>`).join('');
  const sources=[...new Map(a.contacts.map(c=>[c.group,c.source]))].map(([g,u])=>
    '<a href="'+E(u)+'" target="_blank" rel="noopener noreferrer">JST '+E(g)+' 规格书 · 第 1 页</a>').join('　');
  const group=a.parallel.map(g=>`<p class="${g.review?'bad':'footnote'}">${E(g.cores.join(' + '))}　合计峰值 ${mv(g.peakMa)} mA，
    组内最低单触点表值 ${g.ratedMa} mA。${g.review?'须专项复核均流与裕量。':'未超过该表值。'}</p>`).join('');
  return `<section class="panel pwr-split pwr-contacts">${section('两端触点电流 · '+trialName(t),
    '峰值、表值、设计上限和余量均以 mA 计。使用比例由用户设定。',badge(status(!a.issues.length),a.issues.length?a.issues.length+' 项须处理':'触点核对通过'))}
    ${simple(['实际针脚','线芯','声明板座','AWG / 外径 mm','峰值','表值','使用比例','上限',...(r.before?['改前余量']:[]),'当前余量'],rows)}
    <div class="mt8">${group}</div><p class="footnote mt8">${E(r.contactScope)}　${sources}</p></section>`;
}

function conductorList(j,t){
  if(t.state!=='solved')return '';
  const n=j.report.nominal;
  const prior=new Map((n.branches??[]).map(w=>[w.id,w]));
  const rows=t.branches.map(w=>{
    const old=prior.get(w.id),diff=old?Math.abs(w.ma)-Math.abs(old.ma):null;
    const change=diff===null?'—':Math.abs(diff)<1e-6?'不变':(diff>0?'+':'')+mv(diff,1);
    return `<tr><td><b class="mono">${E(w.id)}</b></td><td>${w.kind==='mating'?'固定插合':w.net==='return'?'回流':'正线'}</td>
      <td>${E(w.a)} → ${E(w.b)}</td><td>${w.awg??'—'}</td><td>${mv(w.mohm)}</td>
      <td>${peak(w.ma)}</td><td class="${diff>1e-6?'warn-text':''}">${change}</td><td>${peak(w.peakMa)}</td>
      <td class="${tone(w.marginMa)}">${w.maxMa??'未设'}</td><td>${mv(w.lossMw)}</td></tr>`;
  }).join('');
  const signals=t.signals.map(p=>`<tr><td>${E(p.id)}</td><td>${p.connected?mv(p.offset.min)+' 至 '+mv(p.offset.max):'无共地参考'}</td>
    <td class="${tone(p.highMarginMv,j.report.goal?.logicReserveMv)}">${mv(p.highMarginMv)}</td><td class="${tone(p.lowMarginMv,j.report.goal?.logicReserveMv)}">${mv(p.lowMarginMv)}</td></tr>`).join('');
  return `<section class="panel pwr-split">${section('逐芯分流 · '+trialName(t),'满载电流正方向为 A 到 B，变化值比较断开前后的电流绝对值。峰值取所有负载组合的最大绝对值。')}
    ${simple(['支路','类型','A 端 → B 端','AWG','电阻 mΩ','满载 mA','变化 mA','峰值 mA','上限 mA','损耗 mW'],rows)}
    ${signals?'<h3 class="mt">信号地偏移与接收裕量</h3>'+simple(['收发针脚','发送地减接收地 mV','高电平 mV','低电平 mV'],signals):''}
    <p class="footnote mt8">${t.unrated.length?t.unrated.length+' 条支路未设限流。':''}${t.audit.nodes} 个电气节点，最大节点电流残差 ${t.audit.maxResidualMa.toExponential(2)} mA，功率残差 ${t.audit.maxImbalanceMw.toExponential(2)} mW。</p></section>`;
}
export function powerPage(s){
  const j=s.power;
  if(!j)return busy('准备供电网络…');
  const title=heading(s,j);
  if(j.busy)return title+'<div class="panel">'+busy('计算负载组合、回流分配与指定断线工况…')+'</div>';
  const r=j.report;
  if(r?.state==='blocked'){
    return title+`<section class="panel pwr-blocked">${icon('warn',28)}<h2>先排查原装配</h2>
      <p>${r.electrical.counts.conflict} 项冲突，${r.electrical.counts.pending} 项待确认。未计算压降。</p>
      <p class="mono">${E(r.electrical.codes.join(' · '))}</p><div class="row">${btn('goto:overview','查看整机问题','back')}
      ${btn('pwr-sample','查看九芯演示','play','primary')}</div></section>`;
  }
  if(!r)return title+`<section class="panel pwr-blocked">${icon('bolt',30)}<h2>请补全供电配置</h2>
    <p>${E(j.note??'请按实物填写每束导线长度、端接电阻及本板回流参考针。')}</p>
    <div class="row">${btn('pwr-json:profile','导入供电配置','up')}${btn('pwr-params','填写线束参数','gear','primary')}</div></section>`;
  return `<div class="pwr-page">${title}${summary(r)}
    <div class="pwr-grid">${loadChart(j,active(j))}${trialList(j)}</div>
    ${planCard(j)}${terminalList(j,active(j))}${conductorList(j,active(j))}
    <p class="footnote mt">${E(r.scope)}</p></div>`;
}

function exportsFor(j){
  const r=j.report;
  const output=[['power.html','可打印报告',()=>powerHTML(r)],['power.json','完整复算记录',()=>json(r)],
    ['system.json','装配快照',()=>json(j.system)],['loads.csv','各工况负载电压',()=>powerCSV(r)]];
  if(r.state==='evaluated'){
    output.push(['profile.json','当前供电配置',()=>json(r.profile)],['currents.csv','逐芯分流与损耗',()=>currentCSV(r)]);
    if(r.contactScope)output.push(['terminal-current.csv','两端触点电流',()=>contactCSV(r)]);
    if(j.stock)output.push(['stock.json','备料清单',()=>json(j.stock)]);
    if(r.plan?.exact&&r.plan?.feasible&&r.plan?.changes?.length)
      output.push(['wire-changes.csv','换线工单',()=>wirePlanCSV(r.plan)]);
    if(r.applied)output.push(['before-profile.json','改前配置',()=>json(r.before.profile)]);
    else if(r.plan?.exact&&r.plan?.feasible&&r.plan?.changes?.length)
      output.push(['proposed-profile.json','候选配置',()=>json(r.plan.profile)]);
  }
  return output.map(([id,label,text])=>({id,label,text}));
}
function initial(s,mode){
  if(mode==='pump'){
    const {system,power:profile,stock}=structuredClone(s.data.power.pump);
    return {mode,system,profile,stock,links:{},focus:0,more:false,open:[],report:null,
      planning:false,fix:false,busy:false,scan:true,ready:true};
  }
  const current=mode==='current',key=current?s.rigVariant:mode;
  const system=current?s.sys:assembleRig(s.data.rig,key);
  const links=current&&s.importRig?s.bindings??{}:boardIds(key);
  const sample=(!current||!s.importRig)&&['v1','redundant'].includes(key);
  const profile=sample?structuredClone(s.data.power.rover):powerTemplate(system);
  if(sample&&key==='redundant')profile.watch=['H1:2','H1:9','H2:2','H2:6'];
  const stock=sample&&key==='redundant'?structuredClone(s.data.power.stock):null;
  return {mode,held:current?s.sys:null,system,links,profile,stock,focus:0,more:false,open:[],report:null,
    proofs:current?s.liveRig:null,planning:false,fix:false,busy:false,scan:canScan(system),
    ready:sample||inspectSystem(system).status!=='pass'};
}

export function powerActions(ctx){
  const {s,dialog,task,modal,go,render,toast,close,edaAction,cliProgress,readNative,showFocus}=ctx;
  const pages=new Map();
  let startAt=null,epoch=0;
  function remember(j){s.power=j;pages.set(j.mode,j);}
  async function run(j,update={},inDialog=false){
    const request=++epoch,next={...j,...update},want=next.planning;
    j.busy=true;
    const button=modal.querySelector('.dialog-actions .btn.primary');
    if(inDialog&&button)button.disabled=true;
    if(!inDialog)render();
    try{
      if(next.boundModels)verifySeatModels(next.profile,next.boundModels,next.boundTerminals);
      const report=await task('power',{system:next.system,config:{profile:next.profile,options:{
        scan:next.scan??true,open:next.open,stock:want?next.stock:undefined,fix:!!next.fix}}});
      if(request!==epoch||j!==s.power)return;
      if(inDialog&&(!modal.open||!button?.isConnected)){j.busy=false;return;}
      if(next.proofs)report.nativeProofs=next.proofs;
      if(update.restoreTrial){
        const key=t=>JSON.stringify([t.required??null,t.open]);
        next.focus=Math.max(0,powerCases(report).findIndex(t=>key(t)===key(update.restoreTrial)));
        delete next.restoreTrial;
      }
      if(!powerCases(report)[next.focus])next.focus=0;
      Object.assign(next,{report,busy:false,ready:true,note:'',fix:!!report.applied});
      j.busy=false;remember(next);
      if(inDialog)close();
      if(s.page==='power')render();
    }catch(e){
      if(request!==epoch||j!==s.power)return;
      j.busy=false;
      if(inDialog){if(button?.isConnected)button.disabled=false;throw e;}
      j.note=e.message;
      if(s.page==='power'){render();if(j.report)toast(e.message,true);}
    }
  }
  async function select(mode){
    if(!Object.hasOwn(viewNames,mode))throw Error('未知供电装配');
    if(s.power)s.power.busy=false;
    epoch++;
    let j=pages.get(mode);
    if(!j||mode==='current'&&j.held!==s.sys)j=initial(s,mode);
    remember(j);
    if(j.ready&&!j.report)await run(j);else render();
  }
  async function enter(){
    const mode=startAt??s.power?.mode??'redundant';
    startAt=null;return select(mode);
  }
  async function native(j){
    const links=usable(j),updates=Object.create(null),proofs=Object.create(null);
    if(!links.length)throw Error('装配尚未绑定专业版工程');
    const token=++epoch;
    await edaAction('从专业版重读供电装配',async()=>{
      for(const [i,[unit,id]] of links.entries()){
        cliProgress((i+1)+' / '+links.length+'　'+unit,'独立副本读取网表，逐个核对针号和网络，然后再计算线束压降。');
        const r=await readNative(id,j.boundModels?{station:true}:{});
        if(j.boundModels){
          if(j.expectedSources&&r.source.projectSha256!==j.expectedSources[unit])throw Error(unit+' 工程与已回读的改版摘要不一致');
          for(const [port,model] of Object.entries(j.boundModels))if(port.startsWith(unit+'/')){
            const part=r.station?.netlist.components.find(c=>c.designator===port.split('/')[1]);
            if(part?.name!==model)throw Error(port+' 实读板座与选型不符，未接收本次结果');
          }
        }
        if(s.power!==j||token!==epoch)throw Error('装配已切换，本次结果未采用');
        updates[unit]={netlist:r.netlist,sha256:r.source.sha256};
        proofs[unit]={...r.proof,...r.source,...(r.station?.proof??{})};
      }
      const {project}=patchAssembly(j.system,updates);
      if(j.mode==='current'&&s.sys!==j.held)throw Error('原装配已改变，请回到整机检查重新选择');
      close();
      if(j.ready)await run(j,{system:project,proofs});
      else{Object.assign(j,{system:project,proofs});render();}
      if(s.power?.proofs===proofs)toast('已复核 '+links.length+' 份专业版工程，保留当前供电参数。');
    });
  }
  async function act(op,v){
    if(op==='pwr-current'){startAt='current';return go('power');}
    const j=s.power;
    if(!j||s.page!=='power')throw Error('请重新打开供电复核');
    if(j.busy||s.edaBusy)throw Error('当前正在计算或读取，请稍候');
    const r=j.report;
    if(op==='pwr-sample')return select('redundant');
    if(op==='pwr-native')return native(j);
    if(op==='pwr-params')return dialog('供电复核 · 线束参数与断线目标',parameterView(effective(j)),true);
    if(op==='pwr-save'){
      const values=readParameterView(effective(j),modal);
      return run(j,{...values,focus:0,planning:false,fix:false,...(r?{restoreTrial:active(j)}:{})},true);
    }
    if(op==='pwr-rate'){
      if(r?.state!=='evaluated'||!r.nominal.branches)throw Error('需要已计算的正常供电回路');
      return dialog('两端触点 · 板座选型与电流上限',terminalView(effective(j)),true);
    }
    if(op==='pwr-rate-save'||op==='pwr-unrate'){
      if(op==='pwr-unrate'&&j.boundModels)throw Error('当前选型已绑定，请回到端子防呆调整');
      const profile=op==='pwr-unrate'?structuredClone(effective(j).profile):readTerminalView(effective(j),modal);
      if(op==='pwr-unrate')delete profile.terminals;
      return run(j,{profile,planning:false,fix:false},true);
    }
    if(op==='pwr-json'){
      dialog(v==='stock'?'候选线材和两端压接件':'供电配置与信号阈值',fileView(effective(j),v),true);
      listenUpload(modal);return;
    }
    if(op==='pwr-file-out')return saveFile({id:v+'.json',text:()=>json(effective(j)[v])});
    if(op==='pwr-use'){
      const data=readPowerFile(modal);
      if(v==='profile')return run(j,{profile:data,open:[],focus:0,planning:false,fix:false},true);
      return run(j,{profile:effective(j).profile,stock:data,planning:true,fix:false},true);
    }
    if(!r)throw Error('请先完成供电参数复核');
    if(op==='pwr-test'){
      const n=Number(v);if(!powerCases(r)[n])throw Error('该工况不存在');
      j.more=!!document.querySelector('.pwr-more')?.open;j.focus=n;render();
      const chart=document.querySelector('.pwr-loads');
      if(chart&&innerWidth<960)chart.scrollIntoView({block:'start'});
      return;
    }
    if(op==='pwr-pin'){
      const pin=active(j).loads?.[Number(v)]?.id,p=inspectSystem(j.system).pins[pin];
      const id=p&&Object.hasOwn(j.links,p.unit)?j.links[p.unit]:null;
      if(!id||id.startsWith('upload-'))return dialog('负载针脚',`<p>${E(pin)} · ${E(p?.net)}。尚未关联原生工程。</p>`);
      return showFocus(id,p.ref,p.number,p.net);
    }
    if(op==='pwr-plan'||op==='pwr-apply'||op==='pwr-undo'){
      if(op==='pwr-apply'&&(!r.plan?.exact||!r.plan.feasible||r.applied))throw Error('没有可采用的完整方案');
      await run(j,{planning:true,fix:op==='pwr-apply'});
      if(op==='pwr-plan')document.querySelector('.pwr-plan')?.scrollIntoView({block:'nearest'});
      else document.querySelector('.pwr-stats')?.scrollIntoView({block:'start'});
      return;
    }
    if(op==='pwr-export'){
      const list=exportsFor(j);
      return dialog('供电复核 · 导出到本机',`<p class="footnote">${r.applied?'当前配置已包含换线结果，另保留改前配置。':'当前配置没有应用候选改动。'}导出文件只在本机生成。</p>
        <div class="pwr-download">${list.map((file,i)=>btn('pwr-download:'+i,file.label+' · '+file.id,'down')).join('')}</div>`);
    }
    if(op==='pwr-download')return saveFile(exportsFor(j)[Number(v)]);
    throw Error('未知供电操作');
  }
  function fromBus({system,profile,links,proofs}){
    viewNames.station='RS-485 · 当前总线副本';
    pages.set('station',{mode:'station',held:null,system:structuredClone(system),links:{...links},
      profile:structuredClone(profile),stock:null,focus:0,more:false,open:[],report:null,
      proofs,planning:false,fix:false,busy:false,scan:canScan(system),ready:true});
    startAt='station';return go('power');
  }
  function fromKeys({system,profile,links,origin,boundModels,expectedSources}){
    viewNames.keys='端子防呆 · 三站选型';
    pages.set('keys',{mode:'keys',held:null,system:structuredClone(system),links:{...links},
      profile,stock:null,focus:0,more:false,open:[],report:null,origin,boundModels,expectedSources,
      boundTerminals:structuredClone(profile.terminals),proofs:null,planning:false,fix:false,busy:false,
      scan:canScan(system),ready:true});
    startAt='keys';return go('power');
  }
  return {enter,select,act,fromBus,fromKeys};
}
