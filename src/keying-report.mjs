import {keyingInput,checkSeat} from './keying-sites.mjs';
import {replayPlug} from './keying-replay.mjs';
import {escapeHTML as E} from './report.mjs';

export const keyText=Object.freeze({pass:'声明范围通过',conflict:'存在冲突',pending:'待确认',
  fits:'可以误插',blocked:'异键阻挡',unknown:'缺少互斥证据',single:'单只误插',swap:'两只互换',
  solved:'已求出最少改动',separation:'仍需隔离',infeasible:'锁定与选型矛盾',limited:'计算未完成'});
export const priorSeats=r=>r.before??r.current;
const yes=x=>x?'是':'否';
const portPair=e=>e.from+(e.kind==='swap'?' ↔ ':' → ')+e.to;
const keyResult=q=>q.minimumPairs===undefined?keyText[q.state]:
  (q.minimumPairs?'至少仍有 '+q.minimumPairs+' 对可以误插':'已知误插对可降至 0')+'，换件成本 '+q.cost+'，更换 '+q.parts+' 件，最优方案 '+q.count+' 种';
const titleOf=r=>r.built?'专业版换型复查':r.applied?'目标选型复查':'原装检查';
export const eventLabel=e=>e.lead?.title??'未触发已声明的电气规则';
export const detailOf=e=>[e.lead?.detail,e.lead?.path.join(' → '),e.lead?.wires.join(' / ')].filter(Boolean).join('　');
export function keySummary(r){
  const c=r.current.counts,q=r.search,v=priorSeats(r),picks=r.selected?q.choices.filter(t=>t.id===r.selected):q.choices;
  const lines=[r.title+'　·　'+titleOf(r)+'　'+keyText[r.status],
    '范围　'+c.seats+' 座，未纳入 '+c.excluded+' 端。可达错误方向 '+c.reachable+'，异键阻挡 '+c.blocked+'，可误插 '+c.risks+'，未证实 '+c.unknown,
    '原装　预期接线 '+keyText[v.electrical.status]+'，可误插 '+v.counts.riskPairs+' 对，电气重放 '+v.counts.replayed+' / '+v.counts.events+' 项'];
  if(r.identification)lines.push('依据　'+r.identification);
  if(r.nativeProofs)lines.push('来源　本次专业版实读 '+Object.keys(r.nativeProofs).length+' 份输入，板座识别以核实范围为准');
  for(const k of v.mismatched)lines.push('线壳不配套　'+k);
  for(const k of v.restricted)lines.push('不在允许型号内　'+k);
  for(const e of v.events.slice(0,12))lines.push('  '+portPair(e)+'　'+eventLabel(e)+'　'+detailOf(e));
  if(v.events.length>12)lines.push('  其余重放详见导出报告');
  lines.push('求解　'+keyResult(q));
  if(!r.applied)for(const t of q.blocks)lines.push('  '+t);
  for(const plan of picks)if(plan.changes.length||plan.isolate.length){
    lines.push('方案 '+plan.id);
    for(const x of plan.changes)lines.push('  '+x.port+'　'+x.oldModel+' → '+x.newModel+'　'+x.plug+'　'+x.oldHousing+' → '+x.newHousing);
    for(const x of plan.isolate)lines.push('  仍需阻止 '+x.a+(x.ab&&x.ba?' ↔ ':x.ab?' → ':' ← ')+x.b);
  }
  if(r.built)for(const x of r.built.boards)lines.push('新工程　'+x.entry+'　'+x.proof.pads+' 焊盘、'+x.proof.segments+' 段铜线、'+x.proof.vias+' 过孔，双 DRC 均为 0');
  if(r.applied&&!r.built)lines.push('仅变更选型清单，尚未更新工程与现场线壳。');
  return [...lines,keyScopeMessage(r),r.scope].join('\n');
}
export function keyScopeMessage(r){
  const v=priorSeats(r);
  const note=v.mismatched.length?'预定插合本身不成立，暂不重放错插后的电气后果。':
    v.counts.events>v.counts.replayed?'仅显示已重放部分，未计算事件不能视为通过。':'按预定接线检查电气。单只误插时被挤出的插头悬空，互换要求两个方向都能插合。';
  return note+'不评价中途接触、强行插入、偏插或多只同时错位。';
}

export function replayKeyEvent(r,index){
  const prior=priorSeats(r),item=prior.events[index];
  checkSeat(Number.isInteger(index)&&item,'请选择已测算的误插事件');
  const ctx=keyingInput(r.project,r.originalProfile??r.profile);
  return replayPlug(ctx,item.from,item.to,item.kind==='swap');
}

const quote=v=>{
  const s=String(v??'');
  return '"'+(typeof v==='string'&&/^\s*[=+@\-＝＋＠－]/u.test(s)?"'":'')+s.replaceAll('"','""')+'"';
};
const csv=rows=>'\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n';
const json=x=>JSON.stringify(x,null,2)+'\n';
export function matrixCsv(v){
  return csv([['线端','预期板座','其他可达板座','机械判断','重放序号'],...v.matrix.map(x=>[x.plug,x.from,x.to,keyText[x.relation],x.event===null?'':x.event+1])]);
}
export function eventsCsv(v){
  return csv([['序号','模拟方式','线端','预期板座','误插板座','悬空线端','状态','冲突数','待确认数','规则','首项说明','针脚路径','涉及线芯'],
    ...v.events.map((e,i)=>[i+1,keyText[e.kind],e.plug,e.from,e.to,e.disconnected,keyText[e.status],e.conflicts,e.pending,
      e.codes.join(' / '),e.lead?.detail,e.lead?.path.join(' → '),e.lead?.wires.join(' / ')])]);
}
function selectionCsv(v,profile){
  return csv([['板座','对应线端','板端型号','预期配套线壳','声明线壳','配套','针1朝向','压接件','AWG','外径_mm','板端锁定','线端锁定','物理孔位顺序','厂商资料'],
    ...v.seats.map((s,i)=>{
      const p=profile.seats[i];return [s.port,s.plug,s.board.model,s.board.mate,s.housing,yes(s.fits),s.board.pin1,p.contact,p.awg,p.od,
        yes(p.lockBoard),yes(p.lockPlug),p.cavities.join(' / '),s.board.source];
    })]);
}

export function keyingFiles(r){
  const old=priorSeats(r),files={'system.json':json(r.project),'keying.json':json(r.profile),'report.json':json(r),
    'index.html':keyHTML(r),'matrix.csv':matrixCsv(r.current),'events.csv':eventsCsv(old),'seats.csv':selectionCsv(r.current,r.profile)};
  if(r.applied){
    const plan=r.search.choices.find(x=>x.id===r.selected);
    files['original-keying.json']=json(r.originalProfile);
    files['original-matrix.csv']=matrixCsv(old);
    files['changes.csv']=csv([['板座','线端','原板座','目标板座','原线壳','目标线壳','换板座','换线壳','成本','工程状态','实物料号核对','试插复核'],
      ...plan.changes.map(x=>[x.port,x.plug,x.oldModel,x.newModel,x.oldHousing,x.newHousing,yes(x.boardChange),yes(x.plugChange),x.cost,
        r.built?'已生成改版并实读':'仅清单，未改工程','',''])]);
  }
  return files;
}

export const keyTable=(heads,rows)=>'<div class="key-scroll"><table'+(rows.length<=8?' class="km-short"':'')+'><thead><tr>'+heads.map(h=>'<th>'+E(h)+'</th>').join('')+
  '</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+E(x??'—')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
export function matrixHTML(view){
  const xs=view.seats;
  if(xs.length>10)return keyTable(['线端','预期板座','可达错座','机械判断'],view.matrix.map(t=>[t.plug,t.from,t.to,keyText[t.relation]]));
  const lookup=new Map(view.matrix.map(t=>[t.from+'|'+t.to,t.relation]));
  return '<div class="key-scroll"><table class="key-grid"><thead><tr><th>线端 ↓　板座 →</th>'+xs.map(s=>'<th>'+E(s.port)+'<small>'+E(s.board.key??s.board.family)+'</small></th>').join('')+
    '</tr></thead><tbody>'+xs.map(s=>'<tr><th>'+E(s.plug)+'<small>'+E(s.housing)+'</small></th>'+
    xs.map(t=>{
      const v=lookup.get(s.port+'|'+t.port);
      const [cls,txt]=s===t?s.fits?['correct','配套']:['fits','不配套']:v?[v,keyText[v]]:['far','不可达'];
      return '<td class="km-'+cls+'">'+E(txt)+'</td>';
    }).join('')+'</tr>').join('')+'</tbody></table></div>';
}
export function changeHTML(plan){
  return (plan.changes.length?keyTable(['位置','原板座 → 目标板座','原线壳 → 目标线壳','件数','成本'],
    plan.changes.map(x=>[x.port+' · '+x.plug,x.boardChange?x.oldModel+' → '+x.newModel:'保留 '+x.oldModel,
      x.plugChange?x.oldHousing+' → '+x.newHousing:'保留 '+x.oldHousing,x.parts,x.cost])):'<p>保留现有板座和线壳。</p>')+
    (plan.isolate.length?'<p class="km-stop">仍需采取物理隔离措施并复查可达范围　'+plan.isolate.map(x=>E(x.a+(x.ab&&x.ba?' ↔ ':x.ab?' → ':' ← ')+x.b)).join('、')+'</p>':'');
}
export const keySkin=`.key-scroll{overflow:auto}.key-page{color:#17384a;font:14px/1.65 "Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
.key-page table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;margin:8px 0;font-size:14px}
.key-page th,.key-page td{vertical-align:top;text-align:left;border-bottom:1px solid #dbe5e9;padding:9px;min-width:55px}
.key-page th{background:#edf4f5}.key-page th small{display:block;font-weight:400;color:#486579;font-size:12px}
.key-page .key-grid th,.key-page .key-grid td{border:2px solid white;text-align:center;vertical-align:middle;white-space:nowrap;padding:10px}
.key-page .key-grid tr>:first-child{text-align:left}.key-page .km-blocked{background:#e2f6f0;color:#006552}
.key-page .km-fits{background:#ffede8;color:#9e3219;font-weight:700}.key-page .km-unknown{background:#fff2d5;color:#815405}
.key-page .km-far{color:#627581;background:#f4f7f9}.key-page .km-correct{background:#22455c;color:white}.key-page .km-stop{color:#a3361e}`;
export function keyHTML(r){
  const old=priorSeats(r),q=r.search,c=r.current.counts,choices=r.selected?q.choices.filter(x=>x.id===r.selected):q.choices;
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:">
<title>板间通 · ${E(r.title)}</title><style>${keySkin}*{box-sizing:border-box}body{margin:26px auto;max-width:1160px;padding:0 22px}header{color:#007260;border-top:5px solid;padding-top:12px;font-weight:700}h1{font-size:26px;margin:8px 0}h2{font-size:19px;margin:18px 0 4px}p{margin:7px 0}h3{font-size:15px}aside{background:#fff6df;padding:9px 13px;border-left:3px solid #c68e12}a{color:#007260}img{max-width:48%}
@page{size:A4 landscape;margin:11mm}@media print{body{margin:0;padding:0}.key-page,.key-page table,.key-page th small{font-size:9pt;line-height:1.3}.key-page th,.key-page td,.key-page .key-grid td,.key-page .key-grid th{padding:4px;white-space:normal;min-width:0}.key-page .key-grid,.key-page .km-short{break-inside:avoid}.key-scroll{overflow:visible}h1{font-size:17pt}h2{font-size:13pt;margin:9px 0 3px}h3{margin:6px 0}h2,h3{break-after:avoid}tr,img,.plate{break-inside:avoid}.key-page tr>:first-child{min-width:38px}p{margin:5px 0}}</style>
<body class="key-page"><header>板间通　/　多座防呆　·　${titleOf(r)}　·　${keyText[r.status]}</header><h1>${E(r.title)}</h1>
<p>检查 ${c.seats} 座，范围外 ${c.excluded} 端。${c.reachable} 个可达错误方向中，${c.blocked} 个异键阻挡，${c.risks} 个可误插，${c.unknown} 个缺少证据。</p>
<aside>${r.identification?E(r.identification)+'。':''}${E(r.scope)}${r.applied&&!r.built?' 目标选型仅更新清单，未变更设计文件。':''}</aside>
${r.applied?'<h2>原装</h2>'+matrixHTML(old):''}
<h2>${r.applied?'目标配套':'插头与插座'}</h2>${matrixHTML(r.current)}
${keyTable(['板座','线端','板端型号','声明线壳','压接件','AWG / 外径 mm','允许范围'],r.current.seats.map((s,i)=>{const p=r.profile.seats[i];
return [s.port,s.plug,s.board.model,s.housing,p.contact,(p.awg??'—')+' / '+(p.od??'—'),s.permitted?'允许':'不在允许范围'];}))}
<h2>键位方案</h2><p>${E(keyResult(q))}。仅计算有机械配对依据的板座对。先减少剩余可误插对，再最小化成本和换件数。</p>
${!r.applied?q.blocks.map(t=>'<p class="km-stop">'+E(t)+'</p>').join(''):''}
${choices.map(p=>'<h3>方案 '+p.id+'</h3>'+changeHTML(p)).join('')}
<h2>原装的误插重放</h2><p>预期接线　${keyText[old.electrical.status]}。已重放 ${old.counts.replayed} / ${old.counts.events} 项。${E(keyScopeMessage(r))}</p>
${old.events.length?keyTable(['序号','方式','位置','悬空线端','首项判断','针脚路径 / 线芯'],old.events.map((v,i)=>[i+1,keyText[v.kind],portPair(v),v.disconnected,eventLabel(v),detailOf(v)])):''}
${r.built?r.built.boards.map(t=>'<div class="plate"><h2>专业版已复核　'+E(t.station)+'</h2><p>原理图和 PCB 两侧 DRC 均为 0。对比原版，保留 '+t.proof.pads+' 个电气焊盘、'+t.proof.segments+' 段线、'+t.proof.vias+' 个过孔。工程索引　'+E(t.entry)+'</p><img src="'+E(t.schematic)+'" alt="原理图"> <img src="'+E(t.pcb)+'" alt="PCB"></div>').join(''):''}
<p>实际线壳须配套更换，完成压接、锁止、机械隔离和断电复查后再按设备规范验收。</p></body></html>`;
}
