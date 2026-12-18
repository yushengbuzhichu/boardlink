import {E,icon,btn,badge,pick,section,stat,opts,sourceLabel} from './ui.mjs';
import {ROLES,STATUS,volts,suggest} from '/src/engine.mjs';
import {buildReport,verdict} from '/src/report.mjs';
import {pairDiagram} from './diagrams.mjs';

export function pairView(s){
  const {pair:p,pairBefore:prior,pairId:id}=s;
  const r=buildReport(p,prior),c=r.current,t=c.totals,fix=r.suggestion;
  const locked=p.wires.some(w=>w.locked);
  const behindLock=locked&&!fix&&c.status!=='pass'&&suggest({...p,wires:p.wires.map(w=>({...w,locked:false}))});
  const cases=Object.fromEntries(Object.entries(s.data.lib.cases).map(([k,x])=>[k,k+' · '+x.title]));
  cases.R01='R01 · 树莓派与 SPS30';
  const options=Object.hasOwn(cases,id)?cases:{custom:'自定义接线',...cases};
  const select=pick('pair-sample',options,id,'选择双板场景');
  const heading=`<div class="heading"><div><span class="eyebrow">双板接线　/　${s.pairLive?'专业版实时网表':id==='R01'?'器件手册案例':'接口核对'}</span><div class="row"><h1>${E(p.title)}</h1>${badge(c.status)}</div></div>
    <div class="row">${select}${btn('link-start:current','自动配线','wiring','soft')}${btn('import','导入配置','up')}${btn('exports','导出','down','primary')}</div></div>`;
  const stats=`<div class="stats">${stat('已接通',t.connected,'芯 · 共 '+p.wires.length+' 条记录')}${stat('通过',t.pass,'项','pass')}${stat('冲突',t.conflict,'项',t.conflict?'conflict':'neutral')}${stat('待确认',t.pending,'项',t.pending?'pending':'neutral')}</div>`;
  const picture=`<section class="panel">${section('逐芯接线图','按连接器针号核对，不代替插头正反面确认。','<div class="row tight">'+btn('straight','直通','arrow','sm')+btn('reverse','反序','wiring','sm')+btn('empty','全悬空','','sm')+'</div>')}
    <div class="plot">${pairDiagram(p,c)}</div>
    <div class="legend"><span><i class="safe"></i>通过</span><span><i class="hot"></i>冲突</span><span><i style="background:#bc770c"></i>待确认</span><span class="note">点针脚可编辑声明</span></div></section>`;
  const side=(b,k)=>`<div class="row between"><div class="grow"><b>${k==='a'?'A':'B'}　${E(b.name)} / ${E(b.ref)}</b><p class="footnote">${sourceLabel(b)}　·　${b.pins.length} 针</p></div><div class="row tight">${btn('net-'+k,'网表','up','sm')+btn('edit-'+k,'声明','edit','sm')}</div></div>`;
  const info=`<section class="panel">${section('连接器与约束','',btn('goto:eda','从 EDA 读取','chip','sm soft'))}
    ${side(p.left,'a')}<hr class="line">${side(p.right,'b')}<hr class="line">
    ${fix?`<div class="message pass"><b>唯一可行线序</b><p class="mono mt8">B　${E(fix.wires.map(w=>w.b).join(' · '))}</p><p class="footnote">将调整第 ${E(fix.changed.join('、'))} 芯，应用后重新判定。</p></div><div class="mt8">${btn('pair-fix','采用建议并复查','check','primary full')}${p.wires.every(w=>w.a!==null&&w.b!==null)?btn('work-order:plan','生成改线工单','file','soft full mt8')+btn('design-start:pair','保留线束 · 自动生成转接板','layers','full mt8',s.edaBusy?'disabled':''):''}</div>`:
      `<div class="message ${c.status==='pass'?'pass':'pending'}">${c.status==='pass'?'当前线序通过已声明规则。':'未找到唯一且全部通过的线序。请核对下方具体依据，补充缺项或手动调整。'}</div>`}
    ${c.status==='pass'&&t.connected?btn('design-start:direct','按当前接法生成转接板','layers','full mt8',s.edaBusy?'disabled':''):''}
    ${behindLock?'<div class="message pending mt8">目标孔位被锁定。可在旧插头之后增加无源换序板，保留原线束。</div>'+btn('design-start:pair','保留锁定线束 · 生成转接板','layers','full mt8',s.edaBusy?'disabled':''):''}
    ${prior&&c.status==='pass'&&JSON.stringify(prior.wires)!==JSON.stringify(p.wires)&&prior.wires.length===p.wires.length&&prior.wires.every((w,i)=>w.a!==null&&w.b!==null&&p.wires[i].id===w.id&&p.wires[i].a===w.a)&&p.wires.every(w=>w.a!==null&&w.b!==null)?btn('work-order:after','生成改线工单','file','soft full mt8'):''}
    ${id==='C05'||id==='B01'?'<div class="mt8">'+btn('sensor-range','填写传感器额定范围','edit','full')+'</div>':''}
    ${id==='R01'?'<div class="message mt">SPS30 采用 UART 时，SEL 应悬空。电平裕量与输入耐压分开检查。</div><div class="mt8">'+btn('sel-open','设置 SEL 悬空并复查','wiring','full')+'</div>':''}
    <div class="row tight mt">${p.wires.some(w=>w.a&&w.b)?btn('iq-start:pair','按此接法验收成品线','probe','soft grow'):''}${s.inspection?btn('iq-last','上次验收','clock','sm'):btn('iq-open','打开验收档案','up','sm')}</div>
    <div class="row between mt">${btn('pair-base','保存当前板卡为基准','clock','sm')+ (s.pairLive||s.pairSources.left&&s.pairSources.right||Object.hasOwn(s.data.lib.cases,id)?btn('refresh-pair','专业版重读','refresh','sm',s.edaBusy?'disabled':''):'')}</div>
    ${p.baseline?`<div class="message mt">固定当前线束　·　基准 ${STATUS[r.baseline.status]} → 当前 ${STATUS[c.status]}<br>新增冲突 ${r.diff.newConflicts.length} 项　${r.diff.newConflicts.length?'涉及芯 '+E(r.diff.newConflicts.map(v=>v.id??v.key).join('、')):''}</div>`:''}
    ${s.pairUndo&&!prior?btn('undo-pair','撤回载入的接线','back','sm mt8'):''}
    ${prior?`<div class="row between mt"><small>本次解除 ${r.review.changes.resolved.length} 项，新增 ${r.review.changes.newConflicts.length} 项冲突</small>${btn('undo-pair','撤回','back','sm ghost')}</div>`:''}
  </section>`;
  const targets={'':'未接',...Object.fromEntries(p.right.pins.map(v=>[v.number,v.number+' · '+(v.net||'未标注')]))};
  const table=`<section class="panel">${section('逐芯判定','修改 B 端针号会与占用该针的线芯交换。未接针脚也会单独检查。',btn('all-pins','检查声明','book','sm'))}
    <div class="table-wrap"><table><thead><tr><th>线芯</th><th>A 端网络</th><th>B 端针号与网络</th><th>结果</th><th>判定依据</th></tr></thead>
    <tbody>${c.rows.map((v,i)=>`<tr data-row="${E(v.key)}" class="${v.key===s.row?'highlight':''}"><td>${E(v.id??'—')}</td>
      <td>${v.a?'<b>'+E(v.a.ref+'.'+v.a.number)+'</b><small>'+E(v.a.net)+'</small>':'未接'}</td>
      <td>${v.wire?.locked?icon('lock',15)+' '+E(v.wire.b??'未接')+' · 锁定':v.wire?.a!=null?pick('wire:'+i,targets,v.wire.b??'','第 '+v.id+' 芯 B 端'):v.b?E(v.b.ref+'.'+v.b.number+' · '+v.b.net):'未接'}</td>
      <td>${badge(v.status)}</td><td>${v.items.map(item=>`<div class="${item.level==='conflict'?'bad':item.level==='pending'?'warn-text':''}">${E(item.message)}</div>`).join('')}<small class="mono">${E(v.items.map(q=>q.code).join(' / '))}</small></td></tr>`).join('')}</tbody></table></div></section>`;
  return heading+`<div class="link-rail mb"><div><b>拿到两块板，还不知道接哪个插座？</b><p>选工程或网表，指定要用的功能，沿网表找可用插座。</p></div>${btn('link-start:scan','从两块板找接口','arrow','soft')}</div>`+stats+'<div class="layout">'+picture+info+'</div>'+table;
}

export function boardEditor(board,side){
  const num=(field,value,i,label)=>`<input data-field="${field}" type="number" step="any" aria-label="${E(board.ref+'.'+i+' '+label)}" value="${E(value??'')}">`;
  return `<p class="mb">空白保持未知。电源填写工作范围，信号填写输出高电平范围或允许输入范围。逻辑阈值可选，输出填 VOL / VOH，输入填 VIL / VIH。多路同类信号请在两端填写相同的功能标识。电流按整条电源轨填写，输出填可供上限，输入填峰值需求。</p>
    <div class="form-grid mb"><label class="field">板名<input id="boardName" value="${E(board.name)}"></label><label class="field">位号<input id="boardRef" value="${E(board.ref)}" readonly></label></div>
    <div class="table-wrap stack-table"><table><thead><tr><th>针号</th><th>网表网络</th><th>电气角色</th><th>必接性</th><th>下限 / V</th><th>上限 / V</th><th>低最大 / V</th><th>高最小 / V</th><th>功能标识</th><th>电流 / mA</th></tr></thead><tbody>
    ${board.pins.map((p,i)=>`<tr data-decl="${i}"><td><b>${E(p.number)}</b></td><td><code>${E(p.net||'未标注')}</code></td>
      <td>${pick('role:'+i,ROLES,p.role,p.number+' 电气角色')}</td><td>${pick('required:'+i,{yes:'必接',no:'选接',unknown:'未声明'},p.required===true?'yes':p.required===false?'no':'unknown',p.number+' 必接性')}</td>
      <td>${num('low',p.voltage?.[0],p.number,'下限')}</td><td>${num('high',p.voltage?.[1],p.number,'上限')}</td><td>${num('loMax',p.logic?.lowMax,p.number,'低最大')}</td><td>${num('hiMin',p.logic?.highMin,p.number,'高最小')}</td>
      <td><input data-field="service" type="text" maxlength="80" aria-label="${E(board.ref+'.'+p.number+' 功能标识')}" value="${E(p.service??'')}"></td>
      <td>${num('current',p.maxMa??p.drawMa,p.number,'电流 mA')}</td></tr>`).join('')}</tbody></table></div>
    <div class="dialog-actions">${btn('close','取消')}${btn('save-board:'+side,'保存并复查','check','primary')}</div>`;
}
export function readBoard(modal,board){
  const b=structuredClone(board);
  b.name=modal.querySelector('#boardName').value;
  for(const tr of modal.querySelectorAll('[data-decl]')){
    const i=Number(tr.dataset.decl),p=b.pins[i],select=tr.querySelectorAll('select');
    p.role=select[0].value;
    p.required={yes:true,no:false,unknown:null}[select[1].value];
    const [a,c,d,e,current]=Array.from(tr.querySelectorAll('input[type="number"]'),n=>{
      if(!n.validity.valid)throw Error('有无效的数值输入');
      return n.value===''?null:n.valueAsNumber;
    });
    if((a===null)!==(c===null)||(d===null)!==(e===null))throw Error(p.number+' 号针请完整填写一对数值，或将这对数值同时留空');
    p.voltage=a===null?null:[a,c];
    p.logic=d===null?undefined:{lowMax:d,highMin:e};
    p.service=tr.querySelector('[data-field="service"]').value.trim();
    delete p.maxMa;delete p.drawMa;
    if(current!=null){
      if(!['supply','load'].includes(p.role))throw Error(p.number+' 号针只有电源输入或输出可填写电流');
      p[p.role==='supply'?'maxMa':'drawMa']=current;
    }
  }
  return b;
}
export function importBoardView(info,side){
  return `<p class="mb">仅取选中的连接器。针号和网名来自实际输入，电气方向、电压和必接性需另行确认。更换 A 端时将按针号重建线序。</p>
    <div class="form-grid"><label class="field">装到哪端${pick('import-side',{a:'A 端',b:'B 端'},side,'选择导入端')}</label>
    <label class="field">板名<input id="importName" value="${E(info.name)}"></label></div>
    <label class="field mt">选择位号${pick('import-ref',Object.fromEntries(info.parsed.components.map(c=>[c.ref,c.ref+'　·　'+c.pins.length+' 针　'+c.pins.slice(0,4).map(p=>p.net||'未标注').join(' / ')])),info.parsed.components[0].ref,'选择连接器')}</label>
    ${info.parsed.warnings.length?'<p class="message pending mt">'+E(info.parsed.warnings.slice(0,6).join('。'))+'</p>':''}
    <div class="dialog-actions">${btn('choose-connector','载入并编辑声明','arrow','primary')}</div>`;
}
export function boardInfo(s){
  return ['left','right'].map(key=>{
    const b=s.pair[key];return `<h3 class="mt">${E(b.name)} / ${E(b.ref)}</h3><p class="footnote">${sourceLabel(b)}　<code>${E(b.source?.sha256??'')}</code></p>
      <div class="table-wrap"><table><thead><tr><th>针号</th><th>网络</th><th>功能</th><th>电压</th><th>功能标识</th><th>电流 / mA</th><th>必接</th><th>定位</th></tr></thead><tbody>${b.pins.map((p,i)=>`<tr><td>${E(p.number)}</td><td>${E(p.net)}</td><td>${E(ROLES[p.role])}</td><td>${E(volts(p.voltage))}</td><td>${E(p.service??'—')}</td><td>${E(p.maxMa??p.drawMa??'—')}</td><td>${p.required===true?'是':p.required===false?'否':'未知'}</td><td>${s.pairSources[key]?btn('pair-pin:'+key+':'+i,'原图','probe','sm'):'—'}</td></tr>`).join('')}</tbody></table></div>`;
  }).join('');
}
export function swapTarget(wires,index,number){
  const rows=structuredClone(wires),w=rows[index];
  if(!w||w.locked)throw Error('该线芯不可修改');
  const newB=number||null;
  const other=rows.find(x=>x!==w&&newB!==null&&x.b===newB);
  if(other?.locked)throw Error('目标针被锁定');
  if(other)other.b=w.b;
  w.b=newB;
  return rows;
}
