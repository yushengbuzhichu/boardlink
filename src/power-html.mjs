import {escapeHTML as E} from './report.mjs';
import {powerVerdict as verdict,powerCases,casePassed,caseLabel,trialName,trialRole,mv} from './power-review.mjs';

const quantity=(v,unit)=>v==null?'—':mv(v)+' '+unit;
const cell=(text,c='')=>'<td class="'+c+'">'+E(text)+'</td>';
const cells=items=>'<tr>'+items.map(s=>cell(s)).join('')+'</tr>';
const fmt=(num,d=2)=>num==null?'—':mv(num,d);
const table=(heads,body)=>'<div class="scroll"><table><thead><tr>'+heads.map(h=>'<th>'+E(h)+'</th>').join('')+
  '</tr></thead><tbody>'+body+'</tbody></table></div>';
const tone=(v,threshold=0)=>v==null?'':v+1e-7<threshold?'conflict':'pass';
const qty=(title,val,tip,c='')=>`<div><small>${E(title)}</small><b class="${c}">${E(val)}</b><span>${E(tip)}</span></div>`;
const skin=`*{box-sizing:border-box}body{font:15px/1.65 "Microsoft YaHei",sans-serif;max-width:1140px;margin:30px auto;padding:0 22px;color:#17394b;background:white;overflow-wrap:anywhere}
header{border-top:6px solid #007769;color:#007769;padding-top:12px;font-weight:bold;display:flex;justify-content:space-between;gap:16px}
h1{font-size:25px;margin:12px 0 6px}h2{font-size:19px;margin:25px 0 8px;border-bottom:1px solid #d4e1e5;padding-bottom:5px}
h3{font-size:16px;margin:16px 0 6px}a{color:#006f64}p{margin:9px 0}summary{cursor:pointer}details{margin:15px 0}
code{font-size:.92em}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-size:14px;font-variant-numeric:tabular-nums;text-align:left}
th,td{border-bottom:1px solid #d8e4ea;padding:7px;vertical-align:top}th{background:#edf5f6;white-space:nowrap}td{min-width:58px}
td:first-child{min-width:85px}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:12px;margin:15px 0}
.cards div{border:1px solid #cddfe4;padding:13px;border-radius:8px}.cards b{display:block;font-size:22px;line-height:1.55}
.cards span,small,.note{font-size:13px;color:#4e6676}.pass{color:#006b59}.conflict{color:#af321f}.pending{color:#895909}
aside{padding:10px 15px;background:#fff5dc;border-left:3px solid #c79016;margin:16px 0}
.bar{display:flex;height:12px;border-radius:4px;overflow:hidden;background:#e1ecee}.bar i{background:#147b76}.bar i+i{background:#4876b2}
.plot{display:grid;grid-template-columns:minmax(85px,150px) 1fr minmax(145px,240px);gap:12px;align-items:center;margin:8px 0}
@media screen and (max-width:660px){body{padding:0 14px;margin-top:14px}.plot{grid-template-columns:1fr}.cards{gap:7px}.cards div{padding:10px}h1{font-size:21px}td{min-width:96px}h2{font-size:17px}}
@page{size:A4 landscape;margin:12mm}@media print{body{font-size:9.5pt;padding:0;margin:0}.scroll{overflow:visible}table{font-size:9pt}th,td{padding:4px}h2,h3{break-after:avoid}thead{display:table-header-group}tr,.plot,.cards,.scroll{break-inside:avoid}a{color:inherit}details{display:none}.cards b{font-size:15pt}}`;
function trialTable(r){
  const old=r.before?powerCases(r.before):[];
  const key=t=>trialRole(t)+'|'+trialName(t),oldById=new Map(old.map(t=>[key(t),t]));
  const rows=powerCases(r).map(t=>{
    const before=oldById.get(key(t));
    return '<tr>'+cell(trialRole(t))+cell(t.open.length?trialName(t):'无')+cell(t.weakest??'—')+
      (r.before?cell(fmt(before?.marginMv),tone(before?.marginMv,r.goal?.reserveMv)):'')+
      cell(fmt(t.marginMv),tone(t.marginMv,r.goal?.reserveMv))+cell(t.signals?.length&&t.signals.every(s=>s.connected)?
        fmt(Math.min(...t.signals.map(s=>s.marginMv))):'—')+cell(caseLabel(t),casePassed(t)?'pass':'conflict')+'</tr>';
  }).join('');
  return table(['用途','断开线芯','最低裕量负载',...(r.before?['改前 mV']:[]),r.before?'改后 mV':'电压裕量 mV','逻辑裕量 mV','本项结果'],rows);
}
function scenario(r,x,label){
  if(x.state==='open')return '<h2>'+E(label)+'</h2><aside>'+E(caseLabel(x))+'。共用回流可能重新分配，停止整组电压计算。</aside>';
  const max=Math.max(.001,...x.loads.map(l=>Math.abs(l.positiveMv)+Math.abs(l.returnMv)));
  const chart=x.loads.map(l=>`<div class="plot"><b>${E(l.id)}</b><div class="bar"><i style="width:${100*Math.abs(l.positiveMv)/max}%"></i><i style="width:${100*Math.abs(l.returnMv)/max}%"></i></div>
    <span>正线 ${fmt(l.positiveMv)}　回地 ${fmt(l.returnMv)} mV</span></div>`).join('');
  const rows=x.loads.map(l=>'<tr>'+cell(l.id)+cell(l.sourcePin)+cell(l.loadReturn)+cell(l.ma)+cell(l.allowedV.join('–'))+
    cell(fmt(l.minV,5)+'–'+fmt(l.maxV,5))+cell(fmt(l.marginMv),tone(l.marginMv,r.goal?.reserveMv))+cell(l.corner.join('、')||'全空载')+'</tr>').join('');
  const wires=x.branches.map(e=>'<tr>'+cell(e.id)+cell(e.kind==='mating'?'固定插合':e.net==='feed'?'供电':'回流')+
    cell(e.awg??'—')+cell(e.lengthMm??'—')+cell(fmt(e.mohm,3))+cell(fmt(e.ma))+cell(fmt(e.peakMa))+cell(e.maxMa??'未设')+
    cell(fmt(e.marginMa),tone(e.marginMa))+cell(fmt(e.lossMw,3))+'</tr>').join('');
  const signals=x.signals.map(s=>s.connected?'<tr>'+cell(s.id)+cell(fmt(s.offset.min)+' 至 '+fmt(s.offset.max))+
    cell(fmt(s.highMarginMv),tone(s.highMarginMv,r.goal?.logicReserveMv))+cell(fmt(s.lowMarginMv),tone(s.lowMarginMv,r.goal?.logicReserveMv))+'</tr>':
    cells([s.id,'无共地参考','—','—'])).join('');
  return `<h2>${E(label)}</h2><p>${E(caseLabel(x))}。下图按满载正线和回地压降绝对值对比，数值保留方向。</p>${chart}
  ${table(['负载','源端','本地地针','需求 mA','允许 V','计算范围 V','裕量 mV','最不利时满载支路'],rows)}
  <p class="note">最不利时满载支路以外的负载取 0 mA。电压区间同时考虑源端允许范围。满载组合不一定对应最差电压。</p>
  ${signals?'<h3>信号地参考</h3>'+table(['收发针脚','发送地减接收地 mV','高电平裕量 mV','低电平裕量 mV'],signals):''}
  <h3>支路分流与损耗</h3>${table(['支路','类别','AWG','单程 mm','支路 mΩ','满载 mA','峰值 mA','上限 mA','余量 mA','损耗 mW'],wires)}
  <p class="note">正电流方向按线束 A 端到 B 端。满载总损耗 ${fmt(x.lossMw,3)} mW，最大节点电流残差 ${x.audit.maxResidualMa.toExponential(2)} mA，最大功率残差 ${x.audit.maxImbalanceMw.toExponential(2)} mW。</p>`;
}
function planSection(r){
  const p=r.plan;
  if(!p)return '';
  const count=p.changes?.length;
  const tr=(p.changes??[]).map(c=>cells([c.id,c.from+' → '+c.to,c.candidate,'AWG '+c.oldAwg+' → '+c.awg,
    c.odMm,c.lengthMm,c.ends.map(e=>e.contact).join(' / ')])).join('');
  const trials=p.layers.map(t=>cells([t.changes,t.checked,t.feasible,t.complete?'是':'否'])).join('');
  return `<h2>${E(verdict[p.state])}　·　${r.applied?'已在独立配置复算':'未采用改动'}</h2><p>${E(p.title)}。已核算 ${p.checked} 组候选。${count?'建议更换 '+count+' 根，额外标称铜体积 '+fmt(p.addedMm3)+' mm³。':''}</p>
    ${p.witness?'<aside>断开 '+E(p.witness.open.join('、'))+' 时，'+E(p.witness.affected.map(v=>v.id).join('、'))+' 失去供电回路。加粗仍然断路。</aside>':''}
    ${tr?table(['线芯','针脚','备料','改线','外径 mm','长度 mm','两端拟选压接件'],tr):''}
    ${trials?table(['更换根数','核算组合','满足目标','该层已遍历'],trials):''}
    ${p.rejected.length?'<details><summary>排除 '+p.rejected.length+' 项备料组合</summary>'+table(['线芯','备料','原因'],p.rejected.map(t=>cells([t.id,t.candidate,t.reason])).join(''))+'</details>':''}
    <p class="note">${E(p.scope)}</p>`;
}
function terminalReport(r){
  if(!r.contactScope)return '';
  const rows=powerCases(r).map((t,i)=>{
    const a=t.contactReview,c=a?.weakest;
    const old=r.before?powerCases(r.before)[i].contactReview?.weakest:null;
    return '<tr>'+cell(trialName(t))+cell(c?.pin??'回路断开')+cell(c?.model??'—')+cell(c?.awg??'—')+
      cell(fmt(c?.peakMa))+cell(c?.ratedMa??'—')+cell(c?c.usePct+'%':'—')+cell(fmt(c?.limitMa))+
      (r.before?cell(fmt(old?.marginMa),tone(old?.marginMa)):'')+cell(fmt(c?.marginMa),tone(c?.marginMa))+
      cell(a?.parallel.some(g=>g.review)?'须专项复核':a?.parallel.length?'未超表值':'—')+'</tr>';
  }).join('');
  const sources=[...new Map((r.nominal.contactReview?.contacts??[]).map(t=>[t.source,t.group])).entries()]
    .map(([url,g])=>'<a href="'+E(url)+'">JST '+E(g)+' 规格表第 1 页</a>').join('　');
  return '<h2>各工况裕量最小的触点</h2><p>'+E(r.contactScope)+'</p>'+
    table(['断开线芯','针脚','板座','AWG','峰值 mA','表值 mA','使用比例','上限 mA',...(r.before?['改前 mA']:[]),'余量 mA','并联合计'],rows)+
    '<p class="note">'+sources+'。使用比例由用户指定。负数表示超过设计上限，实际温升、压接质量及瞬态另验。</p>';
}
export function powerHTML(r){
  const caption=r.state==='blocked'?'已拦截':r.applied?'改线后复算':'当前装配';
  let main='';
  if(r.state==='blocked')main='<aside>假设不成立，未计算压降。请先处理整机电气检查中的 '+E(r.electrical.codes.join('、'))+'。</aside>';
  else{
    const monitored=powerCases(r).filter(t=>t.required!==false),passed=monitored.filter(casePassed).length;
    const n=r.nominal,w=n.loads?.find(l=>l.id===n.weakest),worst=monitored.every(t=>t.state==='solved')?Math.min(...monitored.map(t=>t.marginMv)):null;
    main=`<p>${E(r.profile.title)}</p><div class="cards">
    ${qty('正常工况 · 最低裕量负载',w?fmt(w.minV,5)+' V':'回路断开',w?w.id+' · 限值 '+w.allowedV.join('–')+' V':'请先修复断路',tone(w?.lowMarginMv,r.goal?.reserveMv))}
    ${qty('指定工况最小电压裕量',worst===null?'有断路':quantity(worst,'mV'),'要求至少 '+(r.goal?.reserveMv??0)+' mV',worst===null?'conflict':tone(worst,r.goal?.reserveMv))}
    ${qty('达标工况',passed+' / '+monitored.length,'正常与指定断开分别检查',r.status)}
    ${qty('正常工况 · 满载线损',quantity(n.lossMw,'mW'),n.unrated?.length?n.unrated.length+' 条支路未设上限':'包含端接损耗')}</div>
    <p>${r.goal?'逻辑电平储备要求 '+r.goal.logicReserveMv+' mV。':''}${r.scan?'“额外排查”仅用于发现风险，不计入目标。':''}表中单芯目标各自独立断开，“指定断开”按列出的组合同时断开。</p>
    ${trialTable(r)}${terminalReport(r)}${planSection(r)}${scenario(r,n,'正常工况 · 未断芯')}
    ${r.selected?scenario(r,r.selected,'指定断开 · '+trialName(r.selected)):''}
    <h2>温度与电阻依据</h2>${table(['支路','A 端 → B 端','线阻依据','20 °C mΩ/m','导体 °C','A 端 mΩ','B 端 mΩ'],(n.branches??[]).map(e=>cells([e.id,e.a+' → '+e.b,e.kind==='mating'?'固定插合':e.specified?'用户指定':'标准退火铜',e.dcr20??'—',e.temperatureC??'—',e.endsMohm?.[0]??'—',e.endsMohm?.[1]??'—'])).join(''))}
    <p class="note">标准退火铜基准来自 <a href="https://nvlpubs.nist.gov/nistpubs/Legacy/hb/nbshandbook100.pdf#page=29">NBS Handbook 100 表 10</a>，温度系数 0.00393 / °C。仅修正铜导体，端接电阻取所填值。实物请优先使用线厂数据或实测值。</p>`;
  }
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <title>线束供电复核 · ${E(r.title)}</title><style>${skin}</style><body><header><span>BOARDLINK　/　线束供电复核</span>
    <span class="${r.status}">${caption} · ${verdict[r.status]}</span></header><h1>${E(r.title)}</h1>
    <p>${r.nativeProofs?'本次通过专业版 CLI 实读 '+Object.keys(r.nativeProofs).length+' 份工程':'装配清单或离线网表'}　·　整机电气检查 ${verdict[r.electrical.status]}</p>
    ${main}<aside>${E(r.scope)}</aside><h2>板卡网表 SHA-256</h2>
    ${r.sources.map(s=>'<p>'+E(s.id)+'　<code>'+E(s.sha256??'无来源摘要')+'</code></p>').join('')}</body></html>`;
}
