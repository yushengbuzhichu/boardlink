import {escapeHTML as E} from './report.mjs';
import {busText,issuesOf,ohmText,placeText,intervalText,beforeView} from './rs485-review.mjs';
import {legLabels} from './rs485-source.mjs';

const cells=list=>'<tr>'+list.map(s=>'<td>'+E(s)+'</td>').join('')+'</tr>';
export const busTable=(heads,lines)=>'<div class="bl-scroll"><table><thead><tr>'+heads.map(h=>'<th>'+E(h)+'</th>').join('')+
  '</tr></thead><tbody>'+lines.map(cells).join('')+'</tbody></table></div>';
const tag=(status,text)=>'<strong class="bl-'+status+'">'+E(text)+'</strong>';
const issueText=(i)=>i.map(t=>[t.at,t.code,busText[t.level],t.detail]);
const termsOn=row=>[...row.known.map(t=>t.ref+' · '+ohmText(t.ohm,1)),...row.unknown.map(t=>t.ref+' · 待核对')].join('，')||'未装';
const routeText=(b,id)=>b.reach.find(r=>r.id===id);
const qty=(num,suffix)=>num===null?'未确定':num+suffix;
const blocks=q=>q.blocks.map(x=>'<p class="bl-conflict">'+E(x.at+' · '+x.detail)+'</p>').join('');
const state=(m,q)=>m.state==='blocked'?'pending':q;
export function busStrip(b){
  const hop=b.topology;
  if(!hop.linear)return '<p class="bl-conflict">无法按线形排列。请核对下方的分支、孤立站或环路。</p>';
  return '<div class="bl-strip">'+hop.path.map((id,i)=>{
    const node=b.stations.find(s=>s.id===id),row=b.terms.rows.find(t=>t.id===id);
    const a=routeText(b,id),link=i?b.segments.find(s=>s.id===hop.links[i-1]):null;
    const bad=row.known.length!==Number(row.required)||row.unknown.length||b.issues.some(t=>t.at.startsWith(id+'/')&&t.code.startsWith('TERM_'));
    const line=link?'<div class="bl-wire '+(link.polarity!=='straight'||link.pairState!=='paired'||b.issues.some(x=>x.at===link.id||x.at.startsWith(link.id+':'))?'bl-fault':'')+'"><span>'+
      E(link.id+' · '+link.lengthM+' m')+'</span><i></i><small>'+E(link.polarity==='reversed'?'正负交叉':link.pairState!=='paired'?busText[link.pairState]:'线对 '+link.pair)+'</small></div>':'';
    return line+'<article class="bl-node '+(a.polarity==='reversed'||bad?'bl-fault':'')+'"><small>'+E(id+'　'+a.metres+' m')+
      '</small><b>'+E(node.name)+'</b><div>'+tag(a.polarity==='straight'?'pass':a.polarity==='reversed'?'conflict':'pending','相对首站 · '+busText[a.polarity])+
      '</div><span>'+E(termsOn(row))+'</span></article>';
  }).join('')+'</div>';
}

export function busStations(b){
  const rows=b.stations.flatMap(s=>s.ports.map(p=>[p.port,p.model,s.chip.ref+' · '+s.chip.model,
    s.chip.terminal.p+' → '+p.positive,s.chip.terminal.n+' → '+p.negative,
    s.chip.terminal.g+' → '+p.common.join(' / '),p.feed.join(' / ')||'—']));
  const trace=b.reach.map(p=>[p.id,p.metres+' m',busText[p.polarity],p.trace.map(e=>e.pin).join(' → ')||'无法追踪']);
  return busTable(['接口','板座型号','收发器','正端 → 针','负端 → 针','公共端 → 针','供电针'],rows)+
    (trace.length?busTable(['站点','累计长度','相对极性','首站正端实际路径'],trace):'')+
    busTable(['站点','装配目标','已装跨线器件','预留或不装'],b.terms.rows.map(t=>[t.id,
      t.required===null?'待核对':t.required?'端点 · 一只':'中间 · 无',termsOn(t),t.omitted.map(x=>x.ref).join('、')||'—']));
}

export function busFindings(b){
  const findings=issuesOf(b);
  return findings.length?busTable(['位置','规则','结论','复核依据'],issueText(findings)):'<p class="bl-pass">当前线序、电气和终端声明均通过。</p>';
}
export function busWires(b){
  return busTable(['线芯','物理对','A 端针','A 端功能','B 端针','B 端功能','锁定端','逐芯判断'],b.segments.flatMap(s=>s.rows.map(w=>[
    s.id+':'+w.id,w.pair??'未填',s.from+'.'+w.a,legLabels[w.source],w.b===null?'未接':s.to+'.'+w.b,legLabels[w.destination]??'—',
    [w.lockA?'A':'',w.lockB?'B':''].join('')||'—',w.compatible?'同功能':'核对线序'
  ])));
}
export function busPlan(r){
  const p=r.plan;
  if(!p.ready)return blocks(p)+(p.state==='unchanged'?'<p>没有可通过换针或终端装配解决的新增问题。供电与读数结论单独列出。</p>':'<p>未签发工单。请先核实上述限制。</p>');
  const lines=[...p.groups.flatMap((g,i)=>g.map(w=>[i+1,w.port,w.cable+':'+w.core,'针 '+w.from+' → '+w.to,w.label,w.pair??'—'])),
    ...p.actions.map((a,i)=>[p.groups.length+i+1,a.station,a.ref,busText[a.action],ohmText(a.ohm,1),'—'])];
  const note=r.applied?r.status==='pass'?'已生成复核通过的副本':'副本复测未通过，暂停签发工单。以下保留原方案供追溯。':'建议配置已试算，尚未采用';
  return '<p><b>'+E(note)+'</b>　移动 '+p.moves+' 个触点，其中 A 端 '+p.movesA+
    ' 个。调整 '+p.actions.length+' 处终端。</p>'+(p.moves?'<p>隔离电源并确认已放电。同一组触点先全部退出，按芯号和目标针位复位，再检查锁止与通断。</p>':'')+
    busTable(['组号','站点或接口','线芯或位号','返工内容','功能或阻值','绞对'],lines)+'<p class="bl-note">'+E(p.scope)+'</p>';
}
export function busPower(p){
  if(!p)return '<p>未提交供电工况，不评价远端电压。</p>';
  if(p.state==='blocked')return '<p>请先复核电气问题，当前没有可用的供电计算结果。</p>';
  return '<p>'+E(p.profile.title)+'　'+tag(p.status,busText[p.status])+'</p>'+
    busTable(['远端负载','最大需求','要求下限','最低电压','最小裕量'],p.nominal.loads.map(d=>[d.id,d.ma+' mA',d.allowedV[0]+' V',d.minV.toFixed(4)+' V',d.marginMv.toFixed(2)+' mV']))+
    (p.trials.length?'<p>指定逐芯断开 '+p.trials.length+' 项，未通过 '+p.failed.length+' 项。</p>'+
      busTable(['断开线芯','结论','最弱负载','剩余裕量'],p.trials.map(t=>[t.id,busText[t.status],t.weakest??'断路',t.state==='open'?'开路':t.marginMv.toFixed(2)+' mV'])):'')+
    '<p class="bl-note">'+E(p.scope)+'</p>';
}
export function busMeter(view,obs){
  const m=view.survey;
  if(!m)return '<p>未指定电阻模型。</p>';
  const warning='<aside>'+E(m.scope)+'</aside>';
  if(m.state==='blocked')return warning+'<p>'+E(m.reason)+'</p>';
  const ref=m.patterns.find(p=>p.key===m.target),design=m.patterns.find(p=>p.key===m.design);
  const rows=m.path.map((id,i)=>{
    const port=view.bus.stations.find(t=>t.id===id).ports[0];
    return [id,port.port+'.'+port.positive+' ↔ '+port.port+'.'+port.negative,
      m.verifyEnds.stations.includes(id)?'建议':m.settings.access.includes(id)?'备用':'不可达',
      intervalText(ref.ranges[i]),ohmText(design.ranges[i].nominal),m.observed[id]??'未录入'];
  });
  const cfg=m.settings;
  let html=warning+'<p>终端 '+cfg.ohm+' Ω ±'+cfg.resistorPct+'%，各段往返线阻 '+E(m.loop.join(' / '))+' Ω ±'+cfg.loopPct+
    '%。读数误差按 ±('+cfg.meterPct+'% + '+cfg.absoluteOhm+' Ω) 建模。表格显示值已舍入，判断使用未舍入值。</p>'+
    '<p>确认首末装配　'+tag(m.verifyEnds.guaranteed?'pass':'pending',m.verifyEnds.stations.join(' + ')||'无可分辨测点')+
    '　覆盖 '+m.verifyEnds.distinguishable+' / '+m.verifyEnds.pairs+' 对。全体 '+m.patterns.length+' 种装法中，'+m.fixed.ambiguous+
    ' 对不能靠独立区间保证分开。</p>'+
    busTable(['站点','测针','首末判别','标准容许范围','声明标称值','录入 Ω'],rows);
  if(obs){
    html+='<p>'+E(busText[obs.source])+'　'+tag(state(m,view.readingStatus),busText[m.state])+'　独立区间保留 '+m.joint.marginalCount+
      ' 种，联合排除 '+m.joint.excluded.length+' 种，剩余 '+m.candidates.length+' 种。</p>';
    if(m.remaining)html+='<p><b>建议下一站 '+E(m.remaining.id)+'</b>，按区间最坏剩余 '+m.remaining.worstRemaining+' 种。</p>';
    if(!m.candidates.length)html+='<p class="bl-conflict">本模型无法同时解释读数，请复测，并核对线缆、偏置和额外并联路径。</p>';
    if(m.candidates.length&&!m.candidates.includes(m.design))html+='<p class="bl-conflict">读数与声明装配不符，请核对实物，不自动改写装配清单。</p>';
    if(m.joint.unresolved.length)html+='<p>部分联合求解尚未确定，已保留这些候选。</p>';
    if(m.joint.tests.length)html+=busTable(['装配候选','联合复核','一组可行的各站理想读数'],m.joint.tests.slice(0,20).map(t=>[
      placeText(m,t.key),busText[t.status],t.predicted?.map((v,i)=>m.path[i]+' '+ohmText(v,3)).join(' / ')||'—']));
    if(m.joint.tests.length>20)html+='<p>仅展示前 20 项，全部结果见 JSON 报告。</p>';
  }
  return html;
}

export const busSkin=`.bl-paper{font:15px/1.65 "Microsoft YaHei",sans-serif;color:#17394b;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.bl-paper p{margin:9px 0}.bl-paper aside{padding:10px 14px;background:#fff6de;border-left:3px solid #bd8810;margin:12px 0;color:#6d5118}
.bl-paper .bl-pass{color:#006953}.bl-paper .bl-conflict{color:#ad371e}.bl-paper .bl-pending{color:#87590b}
.bl-paper .bl-note,.bl-paper small{font-size:13px;color:#4f6876}.bl-scroll{overflow:auto;margin:10px 0}
.bl-paper table{width:100%;border-collapse:collapse;text-align:left;font-size:14px;font-variant-numeric:tabular-nums}
.bl-paper td,.bl-paper th{padding:8px 10px;border-bottom:1px solid #d9e4e7;vertical-align:top;text-align:left;min-width:65px}
.bl-paper th{background:#ecf4f5;white-space:nowrap}.bl-paper td:first-child{min-width:86px}
.bl-strip{display:flex;align-items:center;margin:16px 0 18px;overflow-x:auto;padding:2px 0 8px}
.bl-node{flex:1;min-width:158px;border:1px solid #b7d6d2;background:#f1faf7;border-radius:9px;padding:12px 14px}
.bl-node b{display:block;font-size:17px}.bl-node span,.bl-node strong{font-size:13px}.bl-node.bl-fault{background:#fff3ee;border-color:#edbdad}
.bl-wire{flex:.75;text-align:center;min-width:114px;font-size:13px}.bl-wire i{display:block;height:7px;border-block:2px solid #349686;margin:6px 0}
.bl-wire.bl-fault,.bl-wire.bl-fault small{color:#ad371e}.bl-wire.bl-fault i{border-color:#d55b37}
@media(max-width:680px){.bl-strip{flex-direction:column}.bl-node{width:100%}.bl-wire{padding:7px 0}.bl-wire i{height:0;border-bottom:0}.bl-paper table{font-size:13px}.bl-paper td{min-width:92px}}`;
export function busHTML(r){
  const view=r.current,b=view.bus,ori=beforeView(r),t=b.terms;
  const title=E(r.title),native=r.nativeProofs;
  const source=native?'本次从专业版实读 '+Object.keys(native).length+' 份原理图网表':'离线网表与装配声明';
  const evidence=native?'<h2>专业版实读记录</h2>'+busTable(['站点','编辑器','原件哈希一致','会话关闭','离线匹配','原工程 SHA-256'],Object.entries(native).map(([id,p])=>[
    id,p.editor,p.sourceUnchanged?'是':'否',p.sessionClosed?'是':'否',p.offlineMatch?'是':'未绑定',p.projectSha256])):'';
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · 板间通</title><style>*{box-sizing:border-box}body{margin:26px auto;max-width:1140px;padding:0 22px}${busSkin}
header{display:flex;gap:18px;justify-content:space-between;color:#006953;border-top:5px solid;padding-top:10px;font-weight:bold}
h1{font-size:25px;margin:12px 0 6px}h2{font-size:18px;border-bottom:1px solid #d4e1e5;padding-bottom:6px;margin:24px 0 9px}
@media screen and (max-width:680px){body{padding:0 14px}h1{font-size:21px}}@page{size:A4 landscape;margin:12mm}@media print{body{margin:0;padding:0}.bl-paper{font-size:10pt}.bl-paper table{font-size:9pt}.bl-paper td,.bl-paper th{padding:4px}
.bl-scroll{overflow:visible;break-inside:avoid}.bl-strip{overflow:visible;flex-wrap:wrap}h1,h2{break-after:avoid}tr,.bl-node,.bl-strip,aside{break-inside:avoid}thead{display:table-header-group}}</style>
<body class="bl-paper"><header><span>板间通　/　RS-485 干线复核</span><span>${tag(r.status,busText[r.status])}</span></header>
<h1>${title}</h1><p>${E(source)}　·　${b.stations.length} 站，${b.topology.lengthM} m　·　忽略线阻并联值 ${E(qty(t.equivalentOhm===null?null:t.equivalentOhm.toFixed(2),' Ω'))}</p>
${r.applied?'<h2>原装诊断</h2>'+busStrip(ori.bus)+busFindings(ori.bus)+(r.originalObservations?'<h2>原装读数</h2>'+busMeter(ori,r.originalObservations):'')+'<h2>返工副本</h2>':''}
${busStrip(b)}${busFindings(b)}
<h2>返工与复核</h2>${busPlan(r)}
<h2>断电测阻与终端位置</h2>${busMeter(view,r.observations)}
<h2>供电与断芯</h2>${busPower(view.power)}
<h2>收发器、针脚与装配</h2>${busStations(b)}
<h2>${r.applied?'副本':'原装'}逐芯记录</h2>${busWires(b)}${evidence}<aside>${E(b.scope)}</aside></body></html>`;
}
