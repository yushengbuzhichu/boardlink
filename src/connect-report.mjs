import {escapeHTML as E} from './report.mjs';
import {STATUS,ROLES} from './engine.mjs';
import {connectScope} from './connect.mjs';

export const connectionNames={straight:'同号直连',cross:'换序连接',selective:'选针连接'};
export const stateNames={ready:'有可复核的接法',blocked:'当前条件下无法连接',incomplete:'请补充声明',ambiguous:'请指定功能通道',choose:'请选择一对接口'};
const ports=['left','right'];
const pad=(side,ref,pin)=>side+' / '+ref+'.'+pin;
const name=(r,k)=>r[k]?.name??r.original[k].name;
const pair=r=>r.pair??r;
const brief=p=>p.eligible?'功能齐全':p.note??(p.missing===1?needText(p):'缺 '+p.missing+' 个触点');
const needText=p=>p.note||p.need.filter(n=>n.short).map(n=>n.net+' 缺 '+n.short+' 个触点').join('，')||'功能齐全';
const title=r=>r.title??r.original.title;
export function connectionSummary(r){
  const q=pair(r),lines=[title(r)+'　·　'+stateNames[r.state]];
  if(r.candidates){
    lines.push('对照 '+r.left.components+' + '+r.right.components+' 个器件，'+r.combinations+' 对候选接口，符合要求 '+r.matched+' 对');
    ports.forEach((k,i)=>lines.push((i?'B':'A')+'　'+name(r,k)+'　'+r[k].ports.map(p=>p.ref+' '+brief(p)).join('　/　')));
    for(const c of r.candidates)lines.push(c.from+' → '+c.to+'　'+stateNames[c.state]);
  }
  if(q.links){
    lines.push(connectionNames[q.mode]+'　'+q.minimumCores+' 芯　'+q.project.left.ref+' → '+q.project.right.ref);
    for(const w of q.links)lines.push('A.'+w.a+' '+w.netA+' ↔ B.'+w.b+' '+w.netB+(w.service?'　'+w.service:''));
    for(const k of ['a','b'])if(q.spare[k].length)lines.push(k.toUpperCase()+' 端本次留空　'+q.spare[k].map(p=>p.pin+' '+p.net).join('、'));
    if(q.equivalentGroups)lines.push(q.equivalentGroups+' 组同网触点有等效排列，表中给出一种明确孔位');
  }
  for(const p of r.problems)lines.push(p.message);
  for(const item of q.details??[])lines.push(item.side+'.'+item.pin+' '+item.net+'　'+item.candidates.map(x=>x.pin+' '+x.net+' '+(x.why[0]?.message??'单针相容')).join(' / '));
  for(const item of q.alternatives??[])lines.push(item.side+' '+item.net+' 可接 '+item.options.map(x=>x?.net??'留空').join(' 或 '));
  if(r.nativeProofs)lines.push('专业版实读 '+Object.keys(r.nativeProofs).length+' 份工程，已核对原始文件摘要');
  lines.push(connectScope);return lines.join('\n');
}
export function connectionHTML(r){
  const q=pair(r);
  const table=(keys,rows)=>'<table><thead><tr>'+keys.map(k=>'<th>'+E(k)+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(row=>'<tr>'+row.map(v=>'<td>'+E(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  const linkTable=q.links?table(['芯号','A 端孔位','A 网络 / 功能','B 端孔位','B 网络 / 功能','通道','依据'],
    q.links.map(v=>[v.core,pad('A',q.project.left.ref,v.a),v.netA+' / '+ROLES[v.roleA],pad('B',q.project.right.ref,v.b),
      v.netB+' / '+ROLES[v.roleB],v.service||'—',v.reasons.join('，')])):'';
  const coverage=r.candidates?ports.map((k,i)=>{
    const s=r[k];
    return '<h2>'+(i?'B':'A')+'　'+E(s.name)+'　·　'+s.components+' 个器件</h2>'+
      table(['参考位号和针号','网络','功能','所需触点',...s.ports.map(p=>p.ref)],s.anchors.map((a,j)=>
        [a.ref+'.'+a.number,a.net,ROLES[a.pin.role],a.contacts,...s.ports.map(p=>p.need[j].available.join('、')||'—')]))+
        '<p>'+s.ports.map(p=>E(p.ref+' '+needText(p))).join('　·　')+'</p>';
  }).join(''):'';
  const proof=Object.entries(r.nativeProofs??{}).map(([k,p])=>'<p>'+E(k)+' · 专业版 '+E(p.editor)+'<br>原工程读取前　<code>'+
    E(p.before)+'</code><br>原工程读取后　<code>'+E(p.after)+'</code></p>').join('');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>双板互联 · ${E(title(r))}</title><style>body{font:14px/1.65 "Microsoft YaHei",sans-serif;margin:auto;max-width:1080px;padding:28px;color:#153846}header{border-top:6px solid #14796e;color:#126f65;padding:14px 0;letter-spacing:.1em}h1{font-size:26px;margin:0}h2{font-size:17px;margin:23px 0 7px}section{border-left:3px solid #14796e;padding:10px 18px;background:#eff8f6;margin:20px 0;white-space:pre-wrap}.pending{background:#fff7e5;border-color:#a86a18}.conflict{background:#fff2ec;border-color:#ae482b}table{border-collapse:collapse;width:100%}th{background:#eaf1f2;text-align:left}td,th{padding:7px 9px;border-bottom:1px solid #d4e2e4}p,code,td,section,h1{overflow-wrap:anywhere}tr{break-inside:avoid}h2{break-after:avoid}@page{size:A4 landscape;margin:12mm}@media print{body{padding:0;font-size:11px}td,th{padding:5px}}</style>
<header>BOARDLINK　/　双板互联　·　${E(STATUS[r.status])}</header><h1>${E(name(r,'left'))}　↔　${E(name(r,'right'))}</h1>
<section class="${E(r.status)}">${E(connectionSummary(r))}</section>${linkTable}${coverage}${proof?'<h2>原生输入复核</h2>'+proof:''}</html>`;
}
