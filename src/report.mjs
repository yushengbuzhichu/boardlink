import { STATUS, ROLES, volts, inspect, suggest, compare } from './engine.mjs';

export const RELEASE = '1.0.0';
export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const E=escapeHTML;
export const endpoint = p => p ? p.board+' · '+p.ref+'.'+p.number+' / '+(p.net||'网络未标注') : '未接';
export const verdict = r => r.items.map(item=>item.message).join('；');
export const codeList = r => r.items.map(item=>item.code).join(' / ');
export const wireId = r => r.id===null ? '未分配' : r.id;
export const scopeNote = '通过仅表示已声明的逐芯规则相容。请另行核对实物针序、连接器视角、负载能力、逻辑阈值、共地与隔离要求。';

export function buildReport(project,previous=null) {
  const result = inspect(project);
  const before = previous ? inspect(previous) : null;
  return {format:'boardlink-report/1',version:RELEASE,createdAt:new Date().toISOString(),
    ...result, suggestion:suggest(result.project),
    review:before?{before:before.project,previous:before.current,changes:compare(before.current,result.current)}:null,
    scope:scopeNote};
}

export function summary(result) {
  const {current,project,diff}=result;
  const t=current.totals;
  const lines=['板间通 '+RELEASE+'  |  '+project.title+'  |  '+STATUS[current.status],
    '已连 '+t.connected+'   通过 '+t.pass+'   冲突 '+t.conflict+'   待确认 '+t.pending];
  for (const r of current.rows) lines.push('['+STATUS[r.status]+'] '+wireId(r)+'  '+endpoint(r.a)+' → '+endpoint(r.b)+'  '+verdict(r));
  if (diff) lines.push('相同线束下的新增冲突 '+(diff.newConflicts.map(c=>c.id??c.key).join('、')||'无'));
  if (result.suggestion) lines.push('候选 B 端线序 '+result.suggestion.wires.map(w=>w.b).join(',')+'，采用前请核实物理针号');
  return lines.join('\n');
}

function cell(v) {
  let s=String(v??'');
  // Quote every column, double embedded quotes and neutralize spreadsheet formula prefixes.
  if (/^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(s) || /[\t\r\n]/.test(s) || /^0\d+$/.test(s)) s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
}

export function toCSV(result) {
  const columns=['线芯','A 板名','A 位号','A 针号','A 网络','A 功能','A 电压','B 板名','B 位号','B 针号','B 网络','B 功能','B 电压','结论','规则编号','依据'];
  const side=(p,n)=>p?[p.board,p.ref,p.number,p.net,ROLES[p.role],p.role==='gnd'?'':volts(p.voltage)]:['','',n??'','','',''];
  const rows=result.current.rows.map(r=>[wireId(r),...side(r.a,r.wire?.a),...side(r.b,r.wire?.b),
    STATUS[r.status],codeList(r),verdict(r)]);
  return '\uFEFF'+[columns,...rows].map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n';
}

function printRows(result) {
  const pin=p=>p?'<b>'+E(p.board)+' · '+E(p.ref)+'.'+E(p.number)+'</b><br>'+E(p.net||'网络未标注')+
    ' · '+E(ROLES[p.role])+(p.role==='gnd'?'':' · '+E(volts(p.voltage)))+'<br><small>'+
    (p.required===true?'必接':p.required===false?'选接':'必接性未声明')+'</small>':'未接';
  return '<table><thead><tr><th>线芯</th><th>A 端</th><th>B 端</th><th>结论</th><th>核对依据</th></tr></thead><tbody>'+
    result.rows.map(r=>'<tr><td>'+E(wireId(r))+'</td><td>'+pin(r.a)+'</td><td>'+pin(r.b)+'</td><td class="'+
    r.status+'">'+STATUS[r.status]+'</td><td>'+E(verdict(r))+'<br><small>'+E(codeList(r))+'</small></td></tr>').join('')+'</tbody></table>';
}
export function toHTML(r) {
  const t=r.current.totals;
  const sources=[r.project.left,r.project.right,...(r.project.baseline?[r.project.baseline.left,r.project.baseline.right]:[])];
  const trace=sources.map(b=>'<li>'+E(b.name)+' / '+E(b.ref)+' · '+E(b.source?.type??'本地配置')+
    (b.source?.sha256?'<br>网表 SHA-256 · <code>'+E(b.source.sha256)+'</code>':'')+
    (b.source?.projectSha256?'<br>工程 SHA-256 · <code>'+E(b.source.projectSha256)+'</code>':'')+'</li>').join('');
  const delta=r.diff?'<h2>版本对照 · 同一线束</h2><p>新增冲突 '+r.diff.newConflicts.length+' 项，涉及 '+
    E(r.diff.newConflicts.map(c=>c.id?'第 '+c.id+' 芯':c.key).join('、')||'无')+'。下表为旧版结果。</p>'+printRows(r.baseline):'';
  const history=r.review?'<h2>调整前 · 复查记录</h2><p>本次解除 '+r.review.changes.resolved.length+
    ' 项冲突，新增 '+r.review.changes.newConflicts.length+' 项冲突。</p>'+printRows(r.review.previous):'';
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>板间通 · '+E(r.project.title)+'</title>'+
    '<style>body{font:15px/1.6 "Microsoft YaHei",sans-serif;color:#173947;margin:4% auto;max-width:1100px;padding:0 24px}header{color:#146862;border-top:5px solid;padding-top:12px;font-weight:700}h1{font-size:30px}h2{margin-top:32px;font-size:19px}p,li{margin:10px 0}table{border-collapse:collapse;width:100%;font-size:14px}td,th{padding:11px 10px;border-bottom:1px solid #c8d7da;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#edf5f4}td:first-child{width:7%}td:nth-child(2),td:nth-child(3){width:22%}td:nth-child(4){width:10%;font-weight:700}small,footer{color:#506c78}code{overflow-wrap:anywhere}.conflict{color:#b33e24}.pending{color:#935700}.pass{color:#046d56}footer{border-top:1px solid #bad1d2;padding-top:14px;margin-top:28px}@page{size:A4 landscape;margin:13mm}@media print{body{font-size:11px;margin:0;padding:0}table{font-size:11px}tr{break-inside:avoid}h2{break-after:avoid}}</style>'+
    '<header>BOARDLINK　/　板间通　　线束核对报告</header><h1>'+E(r.project.title)+'　<span class="'+r.current.status+'">'+STATUS[r.current.status]+'</span></h1>'+
    '<p>已连 '+t.connected+' 芯　　通过 '+t.pass+' 项　　冲突 '+t.conflict+' 项　　待确认 '+t.pending+' 项</p>'+
    printRows(r.current)+delta+history+'<h2>输入来源</h2><ul>'+trace+'</ul><footer>板间通 '+RELEASE+'　·　'+E(r.createdAt)+'<br>'+E(scopeNote)+'</footer></html>';
}
