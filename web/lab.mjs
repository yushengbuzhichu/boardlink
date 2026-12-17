import {E,icon,btn,badge,pick,section,stat,busy,compact} from './ui.mjs';
import {inspectSystem,cablesOf} from '/src/system.mjs';
import {STATUS} from '/src/engine.mjs';

export function labHeading(s,title,sub,kind){
  const valid=inspectSystem(s.sys).status==='pass'&&inspectSystem(s.sys).wires.every(w=>w.b!==null);
  return `<div class="heading"><div><span class="eyebrow">验证台　/　${kind==='probe'?'单故障隔离':'故障注入'}</span><h1>${E(title)}</h1><p>${E(sub)}</p></div>
    <div class="row">${pick('lab-source',{base:'巡检小车 · V1 基准',...(valid||s.labSource==='current'?{current:'使用当前整机装配'}:{})},s.labSource,'验证基准')}
    ${btn('exports','导出','down','primary',kind==='probe'?!s.diag?'disabled':'':!s.batch?'disabled':'')}</div></div>`;
}
const check=(key,value,label,yes)=>`<label class="checkline"><input type="checkbox" data-constraint="${key}" value="${E(value)}" ${yes?'checked':''}>${E(label)}</label>`;
const hypothesisNames=plan=>Object.fromEntries(plan.hypotheses.map(h=>[h.id,h.title]));
export function diagnosis(s){
  const d=s.diag,base=s.lab,config=s.config;
  const title=labHeading(s,'故障隔离与测点规划','在有限可见的测点上，找出哪些故障能区分，以及还需要拔开哪些插头。','probe');
  const setup=`<section class="panel">${section('可接触条件','',btn('constraints','修改条件','gear','sm'))}
    <div class="row"><span class="tag">${config.hidden.length?'遮挡 '+E(config.hidden.join(' / ')):'所有板端可测'}</span>
      <span class="tag">${config.forbidden.length?'不可拔 '+E(config.forbidden.join(' / ')):'所有线束插头可拔'}</span>
      <span class="tag">${config.intactOnly?'仅原装读数':'允许第二轮拆接'}</span><span class="tag">${config.kinds.map(k=>({open:'断芯',swap:'互换',short:'桥接'})[k]).join(' / ')}</span>
      <span class="grow"></span>${btn('reset-lab','恢复默认条件','refresh','sm ghost')}</div></section>`;
  const warning='<div class="message pending mt">'+icon('warn')+'无源、完全断电且隔离的测试夹具模型。每次至多一个故障，假定读数无噪声，拔下的线端触点可测。下列结果是计算与回放，不代表电路板实测。</div>';
  if(!d)return title+setup+'<div class="panel mt">'+(s.labError?'<div class="message conflict">'+E(s.labError)+'</div>':busy('正在枚举可拆配置并逐一回放故障…'))+'</div>'+warning;
  const {plan:p,step,release,verify:v}=d,solved=p.isolated.unresolvedPairs===0;
  const active=release.length?p.isolated:p.intact;
  const stats=`<div class="stats mt">${stat('正常与单故障',p.hypotheses.length,'种假设')}${stat('原装可区分',p.intact.classes,'类 · '+p.possiblePairs+' 对测点')}
    ${stat('当前可区分',active.classes,'类 · '+active.unresolvedPairs+' 对歧义',active.unresolvedPairs?'pending':'pass')}${stat('逐项回放定位',v.correct+' / '+v.runs,'中位 '+v.median+' 次 · 最多 '+v.worst+' 次',v.correct===v.runs?'pass':'pending')}</div>`;
  const max=Math.max(...p.levels.map(x=>x.minimumPairs),1);
  const proof=`<section class="panel">${section('拆接数量与剩余歧义','横轴为拔开的插头数，纵轴为该层最少歧义对数。',btn('enumeration','枚举明细','layers','sm'))}
    <div class="hist" style="grid-template-columns:repeat(${p.levels.length},minmax(0,1fr))">${p.levels.map(x=>`<div class="column ${x.cost===p.best.cost?'hot':''}"><b>${x.minimumPairs}</b><i style="height:${4+Math.round(x.minimumPairs/max*95)}px"></i><small>${x.cost} 端</small></div>`).join('')}</div><hr class="line">
    <p class="footnote">已穷举 ${p.enumerated} 种允许配置。目标先减少不可区分的假设对数，再减少第二轮拆接数。只允许一种第二轮配置。</p></section>`;
  const best=`<section class="panel">${section(solved?'最少拆接方案':'当前限制下的最佳方案','保留原装读数，第二轮同时拔开所列线端。',badge(solved?'pass':'pending',solved?'可完全区分':'仍有歧义'))}
    <div class="row">${p.best.release.map(id=>`<span class="tag pass">${icon('link',15)} ${E(id)} · ${E(p.ends.find(x=>x.id===id).port)}</span>`).join('')||'<span class="tag pass">无需拆接</span>'}</div>
    <p class="mt8">${p.alternatives.length} 组同成本方案。${p.best.cost?'拔开 '+p.best.cost+' 端后，':'原装状态下，'}可分成 ${p.isolated.classes} 类，剩余 ${p.isolated.unresolvedPairs} 对无法区分。</p>
    <div class="message mt ${config.intactOnly||!solved?'pending':'pass'}">${config.intactOnly?'当前仅用原装读数。即便所有可测点对都测完，也只保留能够证实的候选范围。':solved?'这组方案能在给定模型中区分全部假设。自适应选点按均分候选的启发式计算，未证明测量次数最少。':'增加可达测点，或放开部分不可拔限制后重算。遇到等价类时不会猜测唯一故障。'}</div>
    <div class="row mt">${btn('fixed','容错测点表','shield','sm primary')+btn('ambiguity','原装盲区 · '+p.intact.unresolvedPairs+' 对','eye','sm')+btn('replays','回放明细','play','sm')}</div></section>`;
  return title+setup+stats+'<div class="layout two">'+proof+best+'</div>'+measurement(s)+warning;
}
export function constraints(s){
  const c=s.config,sys=s.lab;
  return `<h3>板端不可接触</h3><div class="check-group">${sys.boards.map(b=>check('hidden',b.id,b.id+' · '+b.name,c.hidden.includes(b.id))).join('')}</div>
    <h3 class="mt">禁止拔开的线端</h3>${sys.harnesses.some(h=>h.kind==='mating')?'<p class="footnote">板对板固定插合保持导通，不作为可拔线端或断芯故障。</p>':''}<div class="check-group">${cablesOf(sys).flatMap(h=>['A','B'].map(end=>{
      const id=h.id+'-'+end;return check('forbidden',id,id+' · '+(end==='A'?h.from:h.to),c.forbidden.includes(id));
    })).join('')}</div><h3 class="mt">包含的单故障</h3><div class="check-group">${Object.entries({open:'断芯',swap:'互换',short:'桥接'}).map(([k,n])=>check('kinds',k,n,c.kinds.includes(k))).join('')}</div>
    <div class="mt">${check('intactOnly','yes','仅用原装读数，不执行第二轮',c.intactOnly)}</div>
    <p class="footnote mt8">改变可接触条件后，当前读数不再适用，将开启新一轮。可在返回后先导出当前记录。</p>
    <div class="dialog-actions">${btn('close','返回')}${btn('save-constraints','重算隔离方案','refresh','primary')}</div>`;
}
function measurement(s){
  const {step:r,plan,release}=s.diag,readings=s.readings,next=r.next;
  const names=hypothesisNames(plan);
  const controls=`<div class="row tight">${btn('undo-read','撤回','back','sm',readings.length?'':'disabled')+btn('restart-read','重新测量','refresh','sm')}</div>`;
  const choices=`<div class="probe"><div class="tip"><small>测点 A</small><b>${E(next?.a)}</b></div>${icon('link',23)}<div class="tip alt"><small>测点 B</small><b>${E(next?.b)}</b></div></div>`;
  const measure=next?`<p class="kicker">STEP ${compact(readings.length+1)}　/　${next.phase?'第二轮 · 拔开 '+E(release.join('、')):'第一轮 · 原装状态'}</p>
    ${choices}<div class="band"><span style="flex:${next.yes}">通 ${next.yes}</span><span style="flex:${next.no}">断 ${next.no}</span></div>
    <div class="row mt">${btn('reading:yes','记录导通','link','primary grow lg')+btn('reading:no','记录不通','minus','dark grow lg')}</div>`:
     r.status==='contradiction'?`<div class="message conflict"><b>读数与所有单故障假设矛盾</b><br>请复核测量条件或多故障可能。最接近的假设有 ${r.nearest.length} 种，以下仅列复测建议。</div>
       <div class="mt8">${r.nearest.slice(0,5).map(x=>'<p>'+E(x.hypothesis.title)+'　·　复测第 '+E(x.recheck.join('、'))+' 步</p>').join('')}</div>`:
      `<div class="ok-panel"><div>${icon(r.status==='identified'?'check':'eye',34)}</div><b>${r.status==='identified'?'唯一匹配 · '+E(r.remaining[0].title):'无法进一步区分 · '+r.remaining.length+' 种'}</b><p>${r.status==='identified'?'该结论限于当前读数与单故障模型。':'相同条件下所有候选的可用通断签名相同，请改变可接触条件。'}</p></div>`;
  const simulation=`<div class="row mt"><label class="grow field">模拟隐藏状态${pick('hypothesis',names,s.hypothesis,'模拟隐藏故障')}</label>
    <div class="row tight" style="align-self:end">${btn('simulate','模拟一步','play','sm',next?'':'disabled')+btn('replay','完整回放','refresh','sm soft')}</div></div>
    <p class="footnote mt8">“完整回放”从空读数开始，只把每次模拟的通断交给选点器。切换隐藏状态会清空当前读数。</p>`;
  const candidates=`<section class="panel">${section('候选与测量记录','', '<span class="tag">'+r.remaining.length+' / '+plan.hypotheses.length+' 种</span>')}
    <div class="pill-list">${r.remaining.slice(0,6).map(x=>'<span class="tag">'+E(x.title)+'</span>').join('')}${r.remaining.length>6?btn('candidates','另 '+(r.remaining.length-6)+' 种','chev','sm ghost'):''}</div>
    <div class="table-wrap stack-table mt"><table><thead><tr><th>步骤</th><th>测点对</th><th>通断</th><th>复核</th></tr></thead><tbody>
    ${readings.map((q,i)=>`<tr><td>${i+1} <small>第 ${q.phase+1} 轮</small></td><td><code>${E(q.a)}<br>${E(q.b)}</code></td><td>${q.connected?'导通':'不通'}<small>${q.simulated?'模拟':'手录'}</small></td>
      <td>${btn('flip:'+i,'更正','','sm')}</td></tr>`).reverse().join('')||'<tr><td colspan="4" class="muted">还没有读数，可以选择人工输入或模拟。</td></tr>'}</tbody></table></div></section>`;
  return `<div class="layout two" id="measure"><section class="panel">${section('下一对测点','剩余 '+r.remaining.length+' 个候选，已测 '+readings.length+' 次',controls)}${measure}${simulation}</section>${candidates}</div>`;
}
export function labDetail(s,type){
  const d=s.diag,p=d.plan,names=hypothesisNames(p);
  if(type==='candidates')return '<div class="pill-list">'+d.step.remaining.map(x=>'<span class="tag">'+E(x.title)+'</span>').join('')+'</div>';
  if(type==='ambiguity')return `<p class="mb">下列每组中，无论测哪一对外露板端，组内状态都给出相同读数。</p><div class="vertical">${p.intact.ambiguous.map((g,i)=>'<div class="message"><b>第 '+(i+1)+' 组　·　'+g.length+' 种</b><br>'+g.map(id=>E(names[id])).join('　/　')+'</div>').join('')||'原装状态已全部可分。'}</div>`;
  if(type==='replays')return `<p class="mb">定位 ${d.verify.correct} 组，仍有歧义 ${d.verify.ambiguous} 组，误排真值 ${d.verify.excluded} 组。使用当前探测方案。</p><div class="table-wrap stack-table"><table><thead><tr><th>隐藏状态</th><th>测量次数</th><th>剩余候选</th><th>复现</th></tr></thead><tbody>${d.verify.details.map((x,i)=>`<tr><td>${E(names[x.id])}</td><td>${x.steps}</td><td>${x.remaining.length}</td><td>${btn('replay-case:'+i,'回放','play','sm')}</td></tr>`).join('')}</tbody></table></div>`;
  return `<p class="mb">按剩余歧义对数、拆接数量排序。序号为六个插头（或当前自定义线端）的位掩码，每一位表示一个插头是否拔开。</p><div class="table-wrap stack-table"><table><thead><tr><th>序号</th><th>拔开线端</th><th>拆接数</th><th>可分类</th><th>歧义对</th><th>最大等价类</th></tr></thead><tbody>
    ${p.evidence.slice().sort((a,b)=>a.unresolvedPairs-b.unresolvedPairs||a.cost-b.cost).map(x=>`<tr><td>${x.mask}</td><td>${E(x.release.join(' / ')||'无')}</td><td>${x.cost}</td><td>${x.classes}</td><td>${x.unresolvedPairs}</td><td>${x.worst}</td></tr>`).join('')}</tbody></table></div>`;
}
export function batchView(s){
  const title=labHeading(s,'批量故障验证','从已通过的装配出发，逐根断开线芯，再枚举同束内所有两芯互换。','batch'),b=s.batch;
  if(!b)return title+'<section class="panel">'+(s.labError?'<div class="message conflict">'+E(s.labError)+'</div>':busy('逐项改变接线并重算整机…'))+'</section>';
  const stats=`<div class="stats">${stat('注入变体',b.total,b.opens+' 断芯 · '+b.swaps+' 互换')}${stat('发现冲突',b.conflicts,'项','conflict')}${stat('装配等效',b.equivalent,'项 · 拓扑相同 '+b.unchangedTopology+' 项','pass')}${stat('需人工复核',b.review,'项',b.review?'pending':'pass')}</div>`;
  const byHarness=cablesOf(s.lab).map(h=>{
    const sub=b.cases.filter(x=>x.harness===h.id),n=sub.filter(x=>x.status==='conflict').length;
    return `<div class="budget"><div class="row between"><b>${E(h.id)}　<small>${E(h.from+' → '+h.to)}</small></b><span>${n} / ${sub.length} 触发冲突</span></div>
    <div class="bar"><i style="width:${n/sub.length*100}%"></i></div></div>`;
  }).join('');
  const intro=`<div class="layout two"><section class="panel">${section('逐束覆盖','变体数量由线芯数实时生成。')}${byHarness}</section>
    <section class="panel">${section('哪些情况需要单独看','区分电气连通与装配要求。')}<div class="message">${b.unchangedTopology} 个变体保持端点连通分区。其中 ${b.cases.filter(x=>x.mandatoryOpen&&x.topologySame).length} 个断开了必接芯，仍然属于装配冲突。</div>
    <p class="footnote mt8">当拓扑不变且未违反必接条件时，按当前电气模型记为等效。拓扑发生变化但检查通过或待确认的变体会列入人工复核。此统计仅覆盖当前枚举的故障集。</p>
    <div class="mt8">${btn('show-topology','查看连通不变的变体','eye','sm soft')}</div></section></div>`;
  const filtered=b.cases.map((x,i)=>({...x,index:i})).filter(x=>s.batchFilter==='all'||s.batchFilter===x.mode||s.batchFilter==='same'&&x.topologySame||s.batchFilter==='review'&&x.review||s.batchFilter==='eq'&&x.equivalent);
  return title+stats+intro+`<section class="panel" id="mutations">${section('变体明细 · '+filtered.length+' 组','选择「重放」把该变体放入整机工作区。',pick('batch-filter',{all:'所有变体',open:'只看断芯',swap:'只看互换',same:'连通不变',eq:'装配等效',review:'需人工复核'},s.batchFilter,'筛选故障变体'))}
    <div class="table-wrap stack-table result-table"><table><thead><tr><th>线束 / 芯</th><th>类型</th><th>判定</th><th>连通分区</th><th>命中规则</th><th>操作</th></tr></thead>
    <tbody>${filtered.map(x=>`<tr><td><code>${E(x.harness+' · '+x.cores.join(' ↔ '))}</code></td><td>${x.mode==='open'?'断芯':'互换'}</td><td>${badge(x.status,x.equivalent?'等效':STATUS[x.status])}</td><td>${x.topologySame?'未变化':'已变化'}</td><td class="mono">${E(x.codes.join(' / ')||'—')}</td><td>${btn('mutation:'+x.index,'重放','play','sm')}</td></tr>`).join('')||'<tr><td colspan="6">没有符合筛选条件的变体。</td></tr>'}</tbody></table></div></section>`;
}
