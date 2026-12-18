import {E,icon,btn,badge,pick,section,stat,compact,variants} from './ui.mjs';
import {rigDiagram,compactRig} from './diagrams.mjs';
import {STATUS,ROLES} from '/src/engine.mjs';
import {inspectSystem,compareSystem,cablesOf} from '/src/system.mjs';

export function overview(s){
  const {sys,variant,focus,cable,prior,plan}=s;
  const c=inspectSystem(sys),f=c.findings[focus],k=c.counts;
  const touched=new Set(c.findings.flatMap(x=>x.affected)),h=sys.harnesses.find(x=>x.id===cable);
  const custom=!Object.hasOwn(variants,variant);
  let diff;
  if(s.baseline)try{diff=compareSystem(s.baseline,sys);}catch{/* Wiring changed; show the actual history. */}
  const scene=custom?{custom:s.scene,...variants}:variants;
  const selector=pick('scene',scene,custom?'custom':variant,'装配工况');
  const title=`<div class="heading"><div><span class="eyebrow">整机检查　/　${s.liveRig?'专业版实时网表':s.importRig?'本地系统配置':'工程网表回放'}</span>
    <div class="row"><h1>${E(sys.title)}</h1>${badge(c.status)}</div></div>
    <div class="row end">${selector}${btn('link-start:scan','两板互联','wiring','soft')}${btn('builder','组建整机','plus')}${btn('edit-rig','装配参数','gear')}${btn('exports','导出','down','primary')}</div></div>`;
  const stats=`<div class="stats">${stat('板卡 / 线束',k.boards+' / '+k.cables,k.wires+' 芯 · '+(k.contacts?k.contacts+' 对固定插合':Object.keys(c.pins).length+' 个端点'))}
    ${stat('已连接线芯',k.connected+' / '+k.wires,k.nets+' 个导通网络')}
    ${stat('检查冲突',compact(k.conflict),k.pending+' 项待确认',k.conflict?'conflict':k.pending?'pending':'pass')}
    ${stat('受影响端点',compact(touched.size),diff?'较基准新增 '+diff.added.length+' 项':prior?'调整前 '+inspectSystem(prior).counts.conflict+' 项冲突':'按网络去重',touched.size?'pending':'pass')}</div>`;
  const message=f?`<div class="legend"><span><i class="hot"></i>证据路径</span><span><i class="reach"></i>同网受影响</span><span><i></i>其他线芯</span><span class="note">点击板卡看原图，点击线束调线序</span></div>`:
    '<div class="legend"><span><i class="safe"></i>已声明的连接均通过</span>'+(k.contacts?'<span><i style="background:#7562ae"></i>固定插合</span>':'')+'<span class="note">点击板卡看原图，点击线束调线序</span></div>';
  const bound=Object.values(s.bindings??{}).some(k=>k&&!k.startsWith('upload-'));
  const graph=`<section class="panel">${section('跨板连接图','',s.importRig&&!bound?btn('import','导入配置','up','sm'):btn('refresh-rig',s.importRig?'重读已绑定工程':'从专业版重读','refresh','sm soft',s.edaBusy?'disabled':''))}
    <div class="plot rig-plot">${rigDiagram(sys,c,f)}${compactRig(sys,c,f)}</div>${message}</section>`;
  const issues=c.findings.map((x,i)=>`<button data-act="issue:${i}" class="issue ${x.level} ${i===focus?'selected':''}" aria-pressed="${i===focus}">
    <span class="num">${compact(i+1)}</span><span class="grow"><b>${E(x.title)}</b><small>${E(x.code)}　·　${x.affected.length} 个端点</small></span>${icon('chev')}</button>`).join('');
  const adapted=s.adapterReview?.applied?.paths;
  const success=`<div class="ok-panel">${icon('shield',39)}<b>当前装配通过</b>
    ${adapted?`<p>原线束 ${adapted.length} 芯保持不变，冲突 ${s.adapterReview.base.counts.conflict} → 0</p>
    ${btn('adapter-details','查看转接前后针脚','wiring','sm')}`:'<p>按已声明的线序、电气范围和通道检查，未发现冲突或缺项。</p>'}</div>`;
  const list=`<section class="panel issue-panel">${section('检查结果','',btn('findings','全部 '+c.findings.length+' 项','layers','sm ghost'))}
    ${issues?'<div class="issue-list">'+issues+'</div>':success}
    <div class="bottom"><div class="row nowrap">${pick('cable',Object.fromEntries(cablesOf(sys).map(x=>[x.id,x.id+' · '+x.wires.length+' 芯'])),cable,'选择求解线束')}
    ${btn('solve','求最少改线','wiring','primary grow',s.solving?'disabled':'')}</div><p class="footnote mt8">${E(h.from)} → ${E(h.to)}　·　${h.wires.filter(w=>w.locked).length} 个端子锁定</p>
    <div class="mt8 pwr-shortcuts">${btn('res-open','断线容错','probe','soft full-width')}${btn('pwr-current','压降与换芯','bolt','soft full-width')}</div>
    <div class="mt8">${btn('adapters','保留线束 · 选转接板','chip','soft full-width',s.edaBusy?'disabled':'')}</div>
    ${k.conflict?'<div class="mt8">'+btn('design-start:system','自动生成转接板与布线','layers','full-width',s.edaBusy?'disabled':'')+'</div>':''}</div></section>`;
  const trace=f?pathPanel(s,c,f):'';
  const comparison=prior?`<section class="panel" id="recheck">${section('本次复查','变更保留在本地配置中，源工程未写回。','<div class="row">'+(s.plan?.minMoves&&c.status==='pass'&&!s.adapterReview?btn('work-order:after','生成改线工单','file','sm soft'):'')+btn('undo-rig','回到调整前','back','sm')+'</div>')}
    <div class="message ${c.status}">${E(s.changeNote||'线束配置已调整')}　·　冲突 ${inspectSystem(prior).counts.conflict} → ${k.conflict}　·　待确认 ${inspectSystem(prior).counts.pending} → ${k.pending}</div></section>`:'';
  const curr=`<section class="panel">${section('共享供电预算','按功能声明汇总，不含瞬态和线损。',btn('budget','修改负载','edit','sm'))}
    ${c.budgets.map(b=>`<div class="budget"><div class="row between"><b class="mono">${E(b.net)}</b><span class="${b.marginMa===null?'warn-text':b.marginMa<0?'bad':'good'}">${b.drawMa??'待确认'} / ${b.maxMa??'?'} mA</span></div>
      <div class="bar"><i class="${b.marginMa<0?'hot':''}" style="width:${b.drawMa===null?0:Math.min(100,b.drawMa/(b.maxMa||1)*100)}%"></i></div>
      <small>${b.loads.map(l=>E(l.pin)+' · '+(l.drawMa??'?')+' mA').join('　+　')}${b.marginMa!==null?'　余量 '+b.marginMa+' mA':''}</small></div>`).join('')||'<div class="message pending">当前网络无法形成有效供电预算。</div>'}
      ${c.findings.some(x=>x.code==='POWER_SHORT')?'<div class="message pending mt">电源与地已导通，该网络暂停预算计算，先排查接线。</div>':''}</section>`;
  const rev=`<section class="panel">${section('改版对照','同一根线束下比较针脚定义。',btn('save-rig-base','设为比较基准','clock','sm'))}
    ${diff?`<div class="row">${badge(diff.previous.status,'基准 · '+STATUS[diff.previous.status])}${icon('arrow')}${badge(c.status,'当前 · '+STATUS[c.status])}<span class="tag">新增 ${diff.added.length} 项</span></div>
      <div class="table-wrap mt8"><table><thead><tr><th>变更针脚</th><th>基准网络</th><th>当前网络</th></tr></thead><tbody>${[...diff.changedPins,...diff.removedPins].slice(0,50).map(id=>`<tr><td><code>${E(id)}</code></td><td>${E(pinText(diff.previous.pins[id]))}</td><td>${E(pinText(c.pins[id]))}</td></tr>`).join('')||'<tr><td colspan="3" class="muted">未发现针脚声明变化</td></tr>'}</tbody></table></div>`:'<div class="message">请先设定比较基准。改动线序后可通过复查记录比较调整前后。</div>'}</section>`;
  const table=`<section class="panel">${section('线束与端子','选择一束，设置 B 端针序或锁定不可移动的端子。',btn('import','导入配置','up','sm'))}
    <div class="table-wrap"><table><thead><tr><th>线束</th><th>A 端</th><th>B 端</th><th>B 端针序</th><th>锁定</th><th>操作</th></tr></thead><tbody>${sys.harnesses.map(x=>`<tr><td><b>${E(x.id)}</b></td><td>${E(x.from)}</td><td>${E(x.to)}</td><td><code>${E(x.wires.map(w=>w.b??'−').join(' · '))}</code></td><td>${x.wires.filter(w=>w.locked).length}</td><td><div class="row tight">${btn('cable:'+x.id,x.kind==='mating'?'固定插合':'编辑线序',x.kind==='mating'?'link':'wiring','sm')}${x.kind==='mating'?'':btn('iq-start:system:'+x.id,'验收','probe','sm soft')}</div></td></tr>`).join('')}</tbody></table></div></section>`;
  return title+stats+'<div class="layout">'+graph+list+'</div>'+trace+comparison+'<div class="layout two">'+curr+rev+'</div>'+table;
}
const pinText=p=>p?p.net+' · '+(p.drawMa!=null?p.drawMa+' mA':p.maxMa!=null?p.maxMa+' mA':p.role==='passive'?'转接':ROLES[p.role]):'—';
function pathPanel(s,c,f){
  return `<section class="panel">${section('故障路径',f.detail,'<div class="row tight"><span class="tag">'+f.path.length+' 个针脚</span>'+btn('affected','影响范围 · '+f.affected.length,'layers','sm')+'</div>')}
    <div class="path">${f.path.map((v,i)=>{
      const p=c.pins[v.pin],last=i===f.path.length-1;
      const via=i?`<div class="via ${v.via.type}"><span>${E(v.via.tag)}</span>${icon('arrow',19)}<span>${v.via.type==='wire'?'线芯':v.via.type==='mating'?'插合':'板内'}</span></div>`:'';
      return via+`<button class="path-node ${i===0||last?'key':''}" data-act="pin:${E(v.pin)}" title="查看 ${E(v.pin)} 的专业版定位"><small>${E(p.unit)}</small><b>${E(p.ref+'.'+p.number)}</b><code>${E(p.net||'未标注')}</code></button>`;
    }).join('')}</div>
    <div class="path-footer"><p class="footnote">${E(f.boards.join('　/　'))}　·　${f.pathWires.length} 段线芯，板内依网表同网连接</p>
    ${s.importRig&&!s.bindings?.[target(f).split('/')[0]]?'<small>配置导入模式，原生定位需绑定工程</small>':btn('pin:'+target(f),'定位到原理图与 PCB','probe','sm soft')}</div></section>`;
}
function target(f){return f.path.find(x=>x.pin.startsWith('DRV/'))?.pin??f.path[0].pin;}
export function listIssues(s){
  const c=inspectSystem(s.sys);
  return '<div class="issue-list">'+(c.findings.map((f,i)=>`<button class="issue ${f.level}" data-act="issue:${i}"><span class="num">${compact(i+1)}</span><span class="grow"><b>${E(f.title)} · ${E(f.code)}</b><small>${E(f.detail)}</small><small>${E(f.path.map(p=>p.pin).join(' → '))}</small></span>${icon('chev')}</button>`).join('')||'<div class="message pass">没有冲突或待确认项。</div>')+'</div>';
}
export function impact(s){
  const c=inspectSystem(s.sys),f=c.findings[s.focus];
  return `<p class="mb">${E(f.detail)}。沿当前连通网络，共涉及 ${f.boards.length} 块板。</p><div class="table-wrap"><table><thead><tr><th>端点</th><th>网络</th><th>角色</th><th>位置</th></tr></thead><tbody>${f.affected.map(id=>{
    const p=c.pins[id];return `<tr><td>${btn('pin:'+id,id,'probe','ghost sm')}</td><td>${E(p.net)}</td><td>${E(p.role==='passive'?'无源转接':ROLES[p.role])}</td><td>${f.path.some(x=>x.pin===id)?'证据路径':'共享网络'}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}
export function cableEditor(s){
  const h=s.sys.harnesses.find(x=>x.id===s.cable),pins=inspectSystem(s.sys).pins;
  const targets=Object.values(pins).filter(p=>p.unit+'/'+p.ref===h.to);
  const items={'':'未接',...Object.fromEntries(targets.map(p=>[p.number,p.number+' · '+(p.net||'无网名')]))};
  return `<div class="message mb">${E(h.from)} → ${E(h.to)}　|　选择已占用的 B 端针号时交换两个端子。锁定后，人工交换与求解均保留该芯的位置。</div>
    <div class="table-wrap"><table><thead><tr><th>芯号</th><th>A 端针号</th><th>A 端网络</th><th>B 端目标</th><th>锁定</th></tr></thead>
    <tbody>${h.wires.map((w,i)=>`<tr><td>${E(w.id)}</td><td>${E(w.a)}</td><td><code>${E(pins[h.from+'.'+w.a].net)}</code></td><td>${pick('hwire:'+i,items,w.b??'','线芯 '+w.id+' 的 B 端针号').replace('<select ','<select data-last="'+E(w.b??'')+'" '+(w.locked?'disabled ':' '))}</td>
      <td><label class="checkline"><input type="checkbox" data-control="lock:${i}" ${w.locked?'checked':''}>固定</label></td></tr>`).join('')}</tbody></table></div>
    <div class="dialog-actions">${btn('save-cable','保存并复查','check')}${btn('save-solve','保存并求解','wiring','primary')}</div>`;
}
export function loadEditor(s){
  const c=inspectSystem(s.sys);
  return `<p class="mb">仅修改本地声明，空白表示未知。单位为 mA，同一负载请只计一次。</p><div class="table-wrap"><table><thead><tr><th>端点</th><th>网络</th><th>功能</th><th>电流 / mA</th></tr></thead><tbody>
    ${Object.values(c.pins).filter(p=>['supply','load'].includes(p.role)).map(p=>`<tr><td>${E(p.id)}</td><td>${E(p.net)}</td><td>${p.role==='supply'?'可用上限':'最大需求'}</td><td><input type="number" step="any" min="0" data-current="${E(p.id)}" aria-label="${E(p.id)} 电流" value="${p.role==='supply'?p.maxMa??'':p.drawMa??''}"></td></tr>`).join('')}</tbody></table></div>
    <div class="dialog-actions">${btn('save-budget','更新声明并复查','check','primary')}</div>`;
}
export function repairView(plan){
  const p=plan,ok=p.plan&&p.bestCount===1,ready=ok&&p.minMoves>0;
  return `<div class="stats">${stat('完整枚举',p.checked,'种线序')}${stat('整机可行',p.feasible,'种',p.feasible?'pass':'conflict')}${stat('最少移动',p.minMoves??'—','个端子')}${stat('并列最优',p.bestCount,'组')}</div>
    <p>固定其余线束与 A 端，仅排列 ${E(p.harness)} 未锁定的 B 端。每一种排列均按整机规则复核，待确认也不计为可行。</p>
    ${p.locked.length?'<div class="message mt">锁定线芯　'+E(p.locked.join('、'))+'</div>':''}
    ${p.plan?`<div class="flows mt">${p.plan.map(w=>{const m=p.moves.find(x=>x.core===w.id);return `<div class="flow ${m?'changed':''}"><small>${E(p.harness)} · 芯 ${E(w.id)}</small><b>${m?E(m.from+' → '+m.to):E(w.b)}</b><small>${m?'移动':w.locked?'已锁定':'保留'}</small></div>`;}).join('')}</div>`:''}
    <div class="message mt ${ok?'pass':p.plan?'pending':'conflict'}">${!p.plan?'当前约束下无完整通过的方案。核对锁定位置、供电预算、接口声明或其他线束。':!ok?'存在多个同成本候选。上方只展示其中一个，需人工选择。':!ready?'当前线序已满足所有声明，无需改线。':'唯一最少移动方案　'+E(p.plan.map(w=>w.b).join(', '))+'。仅更新本地线束配置，不改动 EDA 工程。'}</div>
    <div class="dialog-actions">${btn('cable:'+p.harness,'编辑锁定条件','lock')}${!ready?btn('adapters','保留线束 · 选转接板','chip','soft'):''}${ready?btn('work-order:plan','生成改线工单','file','soft'):''}${ready?btn('apply-repair','采用方案并复查','check','primary'):btn('close','返回检查','back','primary')}</div>`;
}
