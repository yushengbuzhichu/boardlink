import {escapeHTML as E} from './report.mjs';
import {STATUS} from './engine.mjs';
import {groupNames} from './continuity.mjs';
import {sourceText,states,observationNote} from './inspection.mjs';

const resultTitle=r=>r.status==='pass'?'记录一致':r.status==='conflict'?'有冲突':'待复核';
const statusText=r=>r.origin==='demo'?'模拟演示 · '+resultTitle(r):resultTitle(r);
const rowText=(plan,k)=>{
  const t=plan.tests[k-1];return '#'+k+' '+t.p+' ↔ '+t.q;
};
const show=(plan,ids)=>ids.map(i=>rowText(plan,i)).join('，');
export function incomingSummary(plan,r){
  const x=r.result;
  const lines=[plan.reference+'　'+plan.harness+'　'+plan.from+' → '+plan.to,
    sourceText[r.origin]+'　'+(r.unit?'样件 '+r.unit+'　':'')+'图纸 '+STATUS[plan.design]+'　'+statusText(r),
    states[x.state]+'　已测 '+x.measured+'/'+x.total+'　不符 '+x.wrong.length+'　未测 '+x.missing.length,
    '快筛表 '+plan.screen.length+' 对，严格核对 '+plan.tests.length+' 对'];
  if(plan.excluded.length)lines.push('未纳入的预留孔 '+plan.excluded.join('、')+'，不作全孔结论');
  if(x.next)lines.push((x.consistent?'下一对 ':'建议复测 ')+rowText(plan,x.next));
  if(x.state==='screened')lines.push('稳定通断模型已覆盖，仍有 '+x.missing.length+' 对没有直接测量。');
  for(const w of x.cycles.slice(0,4))lines.push('矛盾　'+show(plan,w.chain)+' 导通，但 '+rowText(plan,w.open)+' 记为不通');
  if(x.openPairs.length)lines.push('成对孤立　'+show(plan,x.openPairs));
  for(const g of x.groups.filter(g=>!['ok','spare'].includes(g.kind)))lines.push(groupNames[g.kind]+'　'+g.points.join(' ↔ '));
  if(x.installed){
    lines.push('把记录代入装配　'+STATUS[x.installed.status]+'　'+x.installed.findings.length+' 条提示');
    for(const f of x.installed.findings.slice(0,6))lines.push(f.code+'　'+f.detail+'　'+f.path.join(' → '));
  }
  if(x.canRepin)lines.push('可核对 A 端芯号及 B 端退针条件，拟移动 '+x.changes.length+' 个端子。');
  else lines.push(x.barrier);
  if(r.trend.changed.length)lines.push('跨轮发生变化 '+r.trend.changed.length+' 对　反复变化 '+r.trend.flaps.length+' 对');
  if(r.trend.repeat)lines.push('上轮仍有异常。请检查夹具和触点，保留记录并独立复测一次。');
  if(plan.design!=='pass')lines.push('目标设计未通过，线束与图纸相符也不代表可以装机。');
  lines.push(plan.notice,observationNote);
  return lines.join('\n');
}
export function incomingHTML(plan,r){
  const x=r.result;
  const table=(head,rows)=>'<table><thead><tr>'+head.map(v=>'<th>'+E(v)+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(row=>'<tr>'+row.map(v=>'<td>'+E(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  const history=r.trend.rounds.map((item,i)=>[i+1,states[item.state],item.measured+'/'+x.total,item.wrong,item.changes.length,r.rounds[i].sha256.slice(0,16)]);
  const details=x.wrong.map(i=>{
    const t=plan.tests[i-1];
    return [i,t.p,plan.points[t.i].net,t.q,plan.points[t.j].net,t.connected?'通':'断',t.connected?'断':'通'];
  });
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${E(plan.reference)} · ${E(statusText(r))}</title><style>
body{margin:auto;max-width:1040px;color:#163747;font:14px/1.6 "Microsoft YaHei",sans-serif;padding:28px}
header{border-top:6px solid #0d796b;color:#086459;letter-spacing:.08em;padding-top:12px}
h1{font-size:24px;margin:9px 0}h2{font-size:17px;margin:19px 0 9px}section{white-space:pre-wrap;overflow-wrap:anywhere;background:#eff8f5;padding:14px 19px;border-left:4px solid #168d79}
section.conflict{background:#fff0eb;border-color:#ba5035}section.pending{background:#fff7e2;border-color:#a87222}mark{background:#ffdbaa;padding:4px}
table{border-collapse:collapse;width:100%}th,td{padding:7px;border-bottom:1px solid #cfdee0;overflow-wrap:anywhere;text-align:left}th{background:#eaf3f2}
p,code,h1{overflow-wrap:anywhere}code{font-size:12px}h2{break-after:avoid}tr{break-inside:avoid}
@page{size:A4;margin:13mm}@media print{body{font-size:11px;padding:0}th,td{padding:4px}}</style>
<header>BOARDLINK　/　独立线束验收　·　${E(statusText(r))}</header>
<h1>${E(plan.title)}</h1>${r.origin==='demo'?'<p><mark>本页为模拟演示，不是实物检测凭证。</mark></p>':''}
<section class="${E(r.status)}">${E(incomingSummary(plan,r))}</section>
${x.changes.length?'<h2>以 A 端为基准的孔位差异</h2>'+table(['线芯','固定参考孔','记录所连 B 孔','图纸 B 孔','锁定'],x.changes.map(c=>[c.core,c.a,c.actual,c.expected,c.locked?'是':'否'])):''}
${details.length?'<h2>与图纸不符的直接读数</h2>'+table(['序号','测点一','网络','测点二','网络','应为','录入'],details):''}
${x.cycles.length?'<h2>优先复核的矛盾链</h2>'+table(['记录为断','构成通路的行号'],x.cycles.slice(0,60).map(c=>['#'+c.open,c.chain.join(' → ')]))+'<p>最多列出 60 条，详见 JSON。</p>':''}
<h2>每轮记录</h2>${table(['轮次','结果','直接测量','不符','较上轮变化','摘要前 16 位'],history)}
${r.trend.changed.length?'<p>有变化的测点　'+E(show(plan,r.trend.changed))+'</p>':''}
${r.trend.flaps.length?'<p>反复变化的测点　'+E(show(plan,r.trend.flaps))+'</p>':''}
<p>图纸 SHA-256　<code>${E(plan.sha256)}</code><br>本轮 SHA-256　<code>${E(r.rounds.at(-1).sha256)}</code></p></html>`;
}
