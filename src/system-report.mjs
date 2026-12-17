import {inspectSystem,normalizeSystem,solveHarness,applyPlan,compareSystem} from './system.mjs';
import {planIsolation,diagnosticSession} from './diagnosis.mjs';
import {campaign} from './campaign.mjs';
import {escapeHTML as E,RELEASE,scopeNote} from './report.mjs';
import {STATUS} from './engine.mjs';

export function auditSystem(data,{baseline,harness,apply=false,batch=false,diagnostics=false,hidden=[],forbidden=[]}={}){
  const original=normalizeSystem(data);
  const diff=baseline?compareSystem(baseline,original):undefined;
  const repair=harness?solveHarness(original,harness):undefined;
  const project=apply?applyPlan(original,repair):original;
  const current=inspectSystem(project);
  const result={format:'boardlink-system-report/1',version:RELEASE,createdAt:new Date().toISOString(),
    project,current,diff,repair,before:apply?inspectSystem(original):undefined,
    prior:apply?original:undefined,scope:scopeNote};
  if(batch)result.campaign=campaign(project);
  if(diagnostics){
    result.isolation=planIsolation(project,{hidden,forbidden});
    result.replay=diagnosticSession(project,{hidden,release:result.isolation.best.release}).verify();
  }
  return result;
}

export function systemSummary(r){
  const {project,current:c,repair}=r;
  const k=c.counts;
  const lines=[project.title+'　'+STATUS[c.status],k.boards+' 块板　'+k.cables+' 束　'+k.connected+'/'+k.wires+' 芯接通　'+
    (k.contacts?k.contacts+' 对固定插合　':'')+
    k.nets+' 个网络　'+k.conflict+' 项冲突　'+k.pending+' 项待确认'];
  for(const f of c.findings) {
    lines.push('['+f.code+'] '+f.detail);
    lines.push('  '+f.path.map(p=>p.pin).join(' → '));
  }
  for(const b of c.budgets)lines.push(b.net+'　需求 '+(b.drawMa??'?')+' / 上限 '+(b.maxMa??'?')+' mA');
  if(repair)lines.push(repair.harness+' 已验证 '+repair.checked+' 种排列，可行 '+repair.feasible+' 种。'+
    (repair.plan?'最少移动 '+repair.minMoves+' 个端子，最优解 '+repair.bestCount+' 组，候选 '+repair.plan.map(w=>w.b).join(','):'当前限制下无完整通过的方案'));
  if(r.campaign)lines.push('故障注入 '+r.campaign.total+' 组，冲突 '+r.campaign.conflicts+'，等效 '+r.campaign.equivalent+'，需复核 '+r.campaign.review);
  if(r.adapter)lines.push('转接板 '+r.adapter.applied.adapter+'　原装 '+r.adapter.base.counts.conflict+' 项冲突　复查 '+k.conflict+' 项冲突');
  if(r.isolation)lines.push('可区分 '+r.isolation.intact.classes+' → '+r.isolation.isolated.classes+' 类，'+
    '推荐断开 '+(r.isolation.best.release.join('、')||'无')+'，重放定位 '+r.replay.correct+'/'+r.replay.runs+' 组。');
  return lines.join('\n');
}

const csvCell=x=>{
  let s=String(x??'');
  if(/^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(s)||/^0\d+$/.test(s))s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
};
function tableCSV(rows){return '\uFEFF'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n';}
export function systemCSV(r){
  const c=r.current;
  return tableCSV([['线束','线芯','起点','起点网络','终点','终点网络','锁定','关联发现'],
    ...c.wires.map(w=>[w.cable,w.core,w.a,c.pins[w.a].net,w.b??'未接',c.pins[w.b]?.net,w.locked?'是':'否',
      c.findings.filter(f=>f.wires.includes(w.id)||f.affected.includes(w.a)||f.affected.includes(w.b)).map(f=>f.code).join(' / ')])]);
}
export function batchCSV(b){
  return tableCSV([['编号','线束','变体','芯号','结论','拓扑不变','满足等效条件','规则','待复核'],
    ...b.cases.map(c=>[c.id,c.harness,c.mode,c.cores.join(' / '),STATUS[c.status],c.topologySame,c.equivalent,c.codes.join(' / '),c.review])]);
}
function detail(c){
  return c.findings.map(f=>'<article><b>'+E(f.code)+' · '+E(f.title)+'</b><br>'+E(f.detail)+
    '<p>'+f.path.map(p=>E(p.pin)).join(' → ')+'</p><small>涉及 '+E(f.boards.join(' / '))+'，影响 '+f.affected.length+' 个端点</small></article>').join('');
}
function adapterDetail(r){
  const a=r.adapter,c=r.current;
  const contactTable=c.contacts?.length?'<h2>固定插合 · 不计入线芯数</h2><p>按装配定义的同号触点计算导通。未注入触点开路或接触电阻异常。</p><pre>'+
    E(c.contacts.map(w=>w.id+'　'+w.a+' ↔ '+w.b).join('\n'))+'</pre>':'';
  if(!a)return contactTable;
  const route=a.applied.paths?'<h2>从原线芯到目标针脚</h2><pre>'+
    E(a.applied.paths.map(w=>a.harness+':'+w.core+(w.locked?' 固定':'')+'　'+w.pins.map(p=>p.pin+' ('+p.net+')').join(' → ')).join('\n'))+'</pre>':'';
  return '<h2>保留旧线束 · '+E(a.harness)+'</h2><p>'+E(a.from)+' → '+E(a.to)+'　采用 '+E(a.applied.adapter)+
    '。旧线芯、针序和锁定条件均已逐项比对。</p>'+
    a.candidates.map(x=>'<article><b>'+E(x.name)+'　'+E(x.reason?'排除':STATUS[x.status])+'</b>　'+(x.live?'专业版重读':'存档网表')+
      '<p>'+E(x.reason??x.order.map(p=>p.from+'→'+p.to+' '+p.net).join('　'))+'</p>'+
      (x.findings?.length?detail(x):'')+'<small>工程 SHA-256　'+E(x.projectSha256??'未提供')+'</small></article>').join('')+
    '<p>'+E(a.scope)+'</p>'+route+contactTable;
}
export function systemHTML(r){
  const c=r.current;
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">'+
    '<title>板间通 · 整机报告</title><style>body{font:15px/1.75 "Microsoft YaHei",sans-serif;max-width:1060px;margin:36px auto;color:#173947;padding:0 24px}h1{border-top:6px solid #08796c;padding-top:16px}h2{font-size:19px}pre,article{background:#eff6f6;padding:14px;white-space:pre-wrap;overflow-wrap:anywhere;margin:10px 0}table{width:100%;border-collapse:collapse}td,th{padding:7px;border-bottom:1px solid #c7d7d9;text-align:left;overflow-wrap:anywhere}small{color:#526773}article,tr{break-inside:avoid}@media print{body{font-size:11px;margin:0}h2{break-after:avoid}}</style>'+
    '<h1>板间通　/　整机互联检查</h1><small>v'+RELEASE+'　'+E(r.createdAt)+'</small><pre>'+E(systemSummary(r))+'</pre>'+detail(c)+
    (r.before?'<h2>'+(r.adapter?'转接前的故障路径':'改线前的故障路径')+'</h2>'+detail(r.before):'')+adapterDetail(r)+
    '<h2>逐芯核对</h2><table><thead><tr><th>线芯</th><th>起点</th><th>起点网络</th><th>终点</th><th>终点网络</th><th>锁定</th></tr></thead><tbody>'+
    c.wires.map(w=>'<tr>'+[w.id,w.a,c.pins[w.a].net,w.b??'未接',c.pins[w.b]?.net,w.locked?'是':'否'].map(v=>'<td>'+E(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+
    (r.isolation?'<h2>可诊断性 · 单故障模型</h2><p>首轮保留原装读数，第二轮允许一次拆接配置。最少拆接数只适用于此模型。</p><pre>'+
      E(r.isolation.levels.map(l=>l.cost+' 端 · '+l.checked+' 种配置 · 最少剩 '+l.minimumPairs+' 对歧义').join('\n'))+'</pre>':'')+
    '<h2>源网表 SHA-256</h2>'+r.project.boards.map(b=>'<p>'+E(b.name)+'　<code>'+E(b.source??'手工配置')+'</code></p>').join('')+
    '<p>'+E(scopeNote)+'</p></html>';
}
