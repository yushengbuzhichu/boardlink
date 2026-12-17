import {auditResilience} from './resilience.mjs';
import {inspectSystem,normalizeSystem} from './system.mjs';
import {escapeHTML as E} from './report.mjs';
import {STATUS} from './engine.mjs';

export function resilienceReport(data,{from,to,cores=1,bundles=0,budget}={}){
  if(![cores,bundles].every(Number.isSafeInteger)||cores<0||cores>2048||bundles<0||bundles>128)
    throw Error('容错目标须为非负整数，断芯至多 2048，整束至多 128');
  const project=normalizeSystem(data);
  const r=auditResilience(project,from,to,{budget});
  const c=inspectSystem(project);
  const coreStatus=r.state==='fixed'?'pending':r.minimumCores>cores?'pass':'conflict';
  const bundleStatus=r.state==='fixed'?'pending':r.state==='open'||r.bundles.upper<=bundles?'conflict':
    r.bundles.lower>bundles?'pass':'pending';
  const combine=(...states)=>states.includes('conflict')?'conflict':states.includes('pending')?'pending':'pass';
  const targetStatus=combine(coreStatus,bundleStatus);
  const status=combine(c.status,targetStatus);
  return {format:'boardlink-resilience-report/1',title:project.title,status,from,to,
    goal:{cores,bundles,coreStatus,bundleStatus,targetStatus},
    electrical:{status:c.status,counts:c.counts,codes:c.findings.map(f=>f.code)},
    sources:project.boards.map(({id,source})=>({id,sha256:source??null})),analysis:r};
}
const names=items=>items.length?items.join('、'):'无';
export const cutCount=b=>!b?'—':b.exact?String(b.upper):b.lower+'–'+b.upper;
export function resilienceSummary(report){
  const {analysis:r,goal:g,electrical:c}=report;
  const lines=[report.title+'　'+r.from+' → '+r.to,
    '整机电气检查 '+STATUS[c.status]+'　指定两点容错 '+STATUS[g.targetStatus]+'　综合 '+STATUS[report.status],
    '验收目标　'+([g.cores?'任断 '+g.cores+' 芯':'',g.bundles?'任拔 '+g.bundles+' 束':''].filter(Boolean).join('、')||'原装')+
      '仍连通。'+(g.cores&&g.bundles?'两项独立验证。':'')];
  if(r.state==='open')lines.push('原装已不连通，先排查初始断路，不计算备用路径。');
  if(r.state==='fixed')lines.push('两端仅靠板内同网或固定插合即可连通，不适用线束冗余评估。');
  if(r.state==='routed'){
    lines.push('最少断 '+r.minimumCores+' 芯可失联，示例 '+names(r.cut)+'。不共用线芯的路径 '+r.paths.length+' 条。');
    for(const [i,p] of r.paths.entries())lines.push('路径 '+(i+1)+'　'+p.map(w=>w.id).join(' → '));
    lines.push('单芯断开即失联　'+names(r.criticalCores),'单束拔除即失联　'+names(r.criticalCables),
      (r.bundles.exact?'最少拔除 '+r.bundles.upper+' 束可失联':'整束搜索未穷尽，最少拔除数在 '+cutCount(r.bundles)+' 束之间')+
      '，已复算的断开组合 '+names(r.bundles.cut)+'。');
  }
  if(r.missing.length)lines.push('原装已缺芯　'+names(r.missing));
  return [...lines,r.scope].join('\n');
}
const field=v=>'"'+String(v).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"';
export function resilienceCSV(report){
  const r=report.analysis;
  const rows=[['起点','终点','模拟故障','断开对象','剩余连通']];
  for(const id of r.missing)rows.push([r.from,r.to,'原装已缺芯',id,'未重复注入']);
  for(const [k,title] of [['cores','断一芯'],['cables','拔一束']])
    for(const v of r.replay[k])rows.push([r.from,r.to,title,v.id,v.connected?'仍连通':'失联']);
  if(r.state==='routed'){
    rows.push([r.from,r.to,'最少断芯组合',r.cut.join(' + '),'失联']);
    rows.push([r.from,r.to,r.bundles.exact?'最少拔束组合':'已核实拔束组合，未证明最少',r.bundles.cut.join(' + '),'失联']);
  }else rows.push([r.from,r.to,'未模拟','',r.state==='fixed'?'固定连通':'原装已断路']);
  return '\uFEFF'+rows.map(row=>row.map(field).join(',')).join('\r\n')+'\r\n';
}
export function resilienceHTML(report){
  const {analysis:r,electrical:c,goal:g}=report;
  const panel=(label,v,note)=>`<div><small>${E(label)}</small><b>${E(v)}</b><span>${E(note)}</span></div>`;
  const rows=(k,t)=>r.replay[k].map(v=>`<tr><td>${t}</td><td>${E(v.id)}</td><td class="${v.connected?'pass':'conflict'}">${v.connected?'仍连通':'失联'}</td></tr>`).join('');
  const proof=r.paths.map((p,i)=>`<section><h3>路径 ${i+1}</h3><div class="path">${p.map(e=>`<div><b>${E(e.id)}</b><br>${E(e.from)} → ${E(e.to)}</div>`).join('')}</div></section>`).join('');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>断线与整束失效复核 · ${E(report.title)}</title><style>
  body{font:15px/1.65 "Microsoft YaHei",sans-serif;color:#163549;max-width:1020px;margin:28px auto;padding:0 18px;overflow-wrap:anywhere}
  h1{font-size:24px}h2{font-size:19px;border-bottom:1px solid #cfdfe4;margin:25px 0 12px}h3{font-size:15px;margin-bottom:6px}
  small,.note{color:#52687a}header{font-weight:700;color:#027769}header span{float:right}
  .summary,.path{display:flex;flex-wrap:wrap;gap:10px}.summary>div,.path>div{border:1px solid #cfdfe4;border-radius:7px;padding:12px 15px;flex:1;min-width:155px}
  .summary b{display:block;font-size:23px}.path b,.pass{color:#076e60}.conflict{color:#ad342b}.pending{color:#8b5b10}
  p{margin:10px 0}table{width:100%;border-collapse:collapse;text-align:left}th,td{border-bottom:1px solid #d5e1e6;padding:6px 10px}
  th{background:#ecf5f4}section,tr{break-inside:avoid}pre{white-space:pre-wrap;font:inherit;overflow-wrap:anywhere}
  @media print{body{font-size:10pt;margin:0}h2,h3{break-after:avoid}thead{display:table-header-group}}
  </style><body><header>BOARDLINK　/　断线与整束失效复核<span class="${report.status}">综合${STATUS[report.status]}</span></header>
  <h1>${E(report.title)}</h1><p>${E(r.from)}　→　${E(r.to)}</p>
  <div class="summary">${panel('整机电气检查',STATUS[c.status],c.counts.conflict+' 项冲突，'+c.counts.pending+' 项待确认')}
  ${panel('最少断芯数',r.minimumCores??'—','断 '+g.cores+' 芯目标 · '+STATUS[g.coreStatus])}
  ${panel('最少拔束数',cutCount(r.bundles),'拔 '+g.bundles+' 束目标 · '+STATUS[g.bundleStatus])}</div>
  <p class="note">两项容错目标分别判断，数值 0 表示只要求原装连通。${E(r.scope)}</p>
  ${c.codes.length?'<p>整机发现 '+E(names(c.codes))+'。请先排查原始故障，异常短接也可能形成旁路。</p>':''}
  ${r.state==='routed'?`<h2>断开哪些对象会失联</h2>
  <p>单芯断开即失联　<b>${E(names(r.criticalCores))}</b><br>单束拔除即失联　<b>${E(names(r.criticalCables))}</b></p>
  <p>一组最少断芯组合　${E(names(r.cut))}<br>${r.bundles.exact?'一组最少拔束组合':'仅为已核实的拔束组合，未证明最少'}　${E(names(r.bundles.cut))}</p>
  <h2>${r.paths.length} 条不共用线芯的路径</h2><p class="note">路径间仍可能共用插座和线束。相邻线芯间通过板内同网或固定插合连接。</p>${proof}
  <h2>逐项重放</h2><table><thead><tr><th>模拟故障</th><th>断开对象</th><th>两点关系</th></tr></thead><tbody>${rows('cores','断一芯')}${rows('cables','拔一束')}</tbody></table>`:
  '<p>'+E(r.state==='fixed'?'板内同网或固定插合直接连通，无法用断芯数评价。':'原装两点已不通。请先核查网络声明和实际接线。')+'</p>'}
  ${r.missing.length?'<p>原装缺芯，未重复注入　'+E(names(r.missing))+'</p>':''}
  <h2>输入记录</h2><p>${report.nativeProofs?'经专业版 CLI 实读的工程网表':'采用输入配置或离线网表'}。以下为板卡来源摘要。</p>
  ${report.sources.map(x=>'<p>'+E(x.id)+'　<code>'+E(x.sha256??'未附摘要')+'</code></p>').join('')}
  <p class="note">本页为软件故障仿真，未进行带电断开或实物可靠性试验。</p></body></html>`;
}
