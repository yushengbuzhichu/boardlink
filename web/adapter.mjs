import {E,btn,icon,pick,badge,section} from './ui.mjs';
import {offline} from './native.mjs';
import {inspectAdapter} from '/src/adapter.mjs';
import {readNetlist} from '/src/netlist.mjs';

export function pool(s){
  const builtIn=s.data.adapters.map(r=>s.adapterSources?.[r.id]??r);
  return [...builtIn,...Object.values(s.adapterSources??{}).filter(a=>a.id.startsWith('local-'))];
}
export function adapterView(s,review,records){
  const t=review.target,n=review.oldWires.filter(w=>w.locked).length;
  const target=t?.pairs?`<div class="flows mt8">${t.pairs.map(p=>`<div class="flow ${p.from===p.to?'':'changed'}"><b>${E(p.from)} → ${E(p.to)}</b></div>`).join('')}</div>`:'';
  const source=Object.fromEntries(s.data.local.map(o=>[o.id,o.label]));
  const msg=t?.pairs?'合并重复的连通状态，覆盖 '+t.checked+' 种映射，'+t.feasible+' 种可行。最少改变 '+t.minChanges+' 对，最优 '+t.bestCount+' 组。'+
    (t.equivalent?'可行方案电气连通等效。':'不同方案连接了不同的信号或供电网络，需先核对线芯 '+t.uncertain.join(' / ')+'。'):
    review.designNote??'未找到能消除全部冲突与待确认的换序。请同时核对负载、其他线束和接口定义。';
  const cards=review.candidates.map((c,i)=>{
    const a=records[i],record=s.adapterViews[c.id]??offline(c.id,s);
    const pass=c.status==='pass',rejected=c.status==='rejected',own=c.id.startsWith('local-');
    let mapped=null;
    try{mapped=inspectAdapter(a);}catch{/* The rejection is shown in full below. */}
    const caption=pass?'可用 · 整机通过':rejected?'已排除':c.status==='pending'?'待确认':'仍有冲突';
    const reason=c.reason??(pass?'全机复查通过，旧线束端子和锁定位置均未变化。':
      c.findings.map(f=>f.title+' · '+f.code).join('，'));
    return `<article class="adapter-card ${pass?'accepted':''}" data-adapter="${E(c.id)}">
      <div class="row between"><h3>${E(c.name)}</h3>${badge(pass?'pass':rejected||c.status==='pending'?'pending':'conflict',caption)}</div>
      <p class="footnote mt8">${a.live?'本次 CLI 实读':'存档网表'}　·　${mapped?E(mapped.input+' → '+mapped.output)+'　·　两项 DRC 通过':'未通过入选条件'}</p>
      ${record?.views?.pcb?`<button class="adapter-pcb" data-act="adapter-canvas:${i}" aria-label="查看${E(c.name)}原理图和 PCB"><img src="${E(record.views.pcb.image)}" alt="${E(c.name)} PCB 画布"></button>`:'<p class="message mt">未取得 PCB 画布</p>'}
      ${mapped?`<div class="adapter-order">${mapped.order.map(x=>`<span class="${x.from!==x.to?'cross':''}" title="${E(x.net)}">${E(x.from)}→${E(x.to)}</span>`).join('')}</div>`:''}
      <p class="message ${pass?'pass':rejected?'pending':c.status}">${E(reason)}</p>
      ${c.findings?.length?`<details class="mt8"><summary>查看故障路径</summary>${c.findings.map(f=>`<p class="footnote mt8">${E(f.detail)}<br>${E(f.path.map(p=>p.pin).join(' → '))}</p>`).join('')}</details>`:''}
      <div class="row tight adapter-actions">${btn('adapter-read:'+c.id,'专业版重读','refresh','sm',s.edaBusy?'disabled':'')}
        ${pass?btn('adapter-apply:'+i,'插入并复查','check','primary sm'):''}${own?btn('adapter-ports:'+c.id,'确认方向','wiring','sm'):''}</div>
    </article>`;
  }).join('');
  return `<div class="row between"><div><b>${E(review.harness)}　${E(review.from)} → ${E(review.to)}</b>
    <p class="footnote mt8">旧线束 ${review.oldWires.length} 芯，${n} 芯锁定。原装 ${review.base.counts.conflict} 项冲突，${review.base.counts.pending} 项待确认。</p></div>
    <div class="row">${btn('adapter-read:all','重读全部样板','refresh','sm soft',s.edaBusy?'disabled':'')+btn('adapter-export','选型记录','down','sm')}</div></div>
    <div class="adapter-target mt"><b>旧线束 B 端针号 → 目标板针号</b><p class="footnote mt8">${E(msg)}</p>${target}
    ${t?.pairs&&t.minChanges&&t.bestCount===1&&t.equivalent?'<div class="mt">'+btn('design-start:system','为本线束自动生成新板','layers','primary',s.edaBusy?'disabled':'')+'</div>':''}</div>
    <div class="adapter-cards mt">${cards}</div>
    <div class="message mt">${icon('chip')} ${E(review.scope)}</div>
    <div class="row between mt"><h3>用自己的两端口转接板</h3><div class="row">
    ${Object.keys(source).length?pick('adapter-source',source,s.localAdapter,'本地转接板')+btn('adapter-local','读取并核对端口','chip','soft',s.edaBusy?'disabled':''):''}
    ${s.data.canPick?btn('adapter-pick','选择 .eprj3','plus','',s.edaBusy?'disabled':''):btn('add-project','添加本地工程','plus')}</div></div>
    <p class="footnote mt8">旧线束针脚按同号插到输入端，输出端与目标板同号插合。请只用恰含两个连接器的无源一对一板，确认观察方向与针号标记。</p>`;
}
export function matingView(s,h){
  return `${section('板对板固定插合',h.from+' → '+h.to)}<div class="message">该接触对作为固定导通边参与整机检查。故障注入和诊断只改变实际线芯，未模拟固定接触点失效。</div>
    <div class="table-wrap mt"><table><thead><tr><th>触点</th><th>板端 A</th><th>板端 B</th></tr></thead><tbody>
    ${h.wires.map(w=>`<tr><td>${E(w.id)}</td><td>${btn('pin:'+h.from+'.'+w.a,h.from+'.'+w.a,'probe','sm ghost')}</td><td>${btn('pin:'+h.to+'.'+w.b,h.to+'.'+w.b,'probe','sm ghost')}</td></tr>`).join('')}</tbody></table></div>
    <div class="dialog-actions">${btn('close','返回','back','primary')}</div>`;
}
export function portConfirmation(item){
  const refs=readNetlist(item.schematic).components.map(c=>c.ref);
  if(refs.length!==2)throw Error('需要恰好两个连接器的转接板');
  const ports=Object.fromEntries(refs.map((ref,i)=>[ref,ref+' → '+refs[1-i]]));
  const m=inspectAdapter({...item,input:refs[0],output:refs[1]});
  return `<p class="mb">${E(item.name)}　·　专业版两份网表的 ${m.order.length*2} 个针脚一致，两项详细检查均为 0。</p>
    <label class="field">旧线束接入 → 目标板接出${pick('adapter-direction',ports,item.input??refs[0],'选择转接方向')}</label>
    <div class="message pending mt">仅凭位号和网名无法验证器件类型、插合方向和机械尺寸。请确认两端均为连接器，板内只有无源铜线，同号端子可对应。</div>
    <label class="checkline mt"><input type="checkbox" id="adapter-passive">我已核对无源直连、观察方向和针号</label>
    <div class="dialog-actions">${btn('adapters','返回选型','back')+btn('adapter-confirm:'+item.id,'加入本次比较','check','primary')}</div>`;
}
export function confirmPorts(item,root){
  if(!root.querySelector('#adapter-passive')?.checked)throw Error('请先核对转接方式');
  const input=root.querySelector('[data-control="adapter-direction"]').value;
  const output=readNetlist(item.schematic).components.map(c=>c.ref).find(ref=>ref!==input);
  const accepted={...item,input,output};
  inspectAdapter(accepted);return accepted;
}

export function adapterConnections(review){
  const result=review.applied;
  const entry=review.candidates.find(c=>c.id===result.adapter);
  const cell=({pin,net})=>`<td>${btn('pin:'+pin,pin,'probe','sm ghost')}<br><code>${E(net)}</code></td>`;
  return `<div class="row between"><div><h3>${E(review.harness+' · '+entry.name)}</h3>
    <p class="footnote mt8">${E(entry.input)} 接旧线束，${E(entry.output)} 与目标板固定插合。点击针号回查专业版画布。</p></div>
    ${badge('pass','保留 '+result.paths.length+' 芯，端子无变化')}</div>
    <div class="table-wrap mt"><table class="pin-chain"><thead><tr><th>原线芯</th><th>旧线束 A 端</th><th>转接板输入</th><th>转接板输出</th><th>目标板</th></tr></thead>
    <tbody>${result.paths.map(w=>`<tr><td><b>${E(review.harness+':'+w.core)}</b>${w.locked?' '+icon('lock',14):''}</td>${w.pins.map(cell).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="message mt">${E(review.scope)}</div>
    <div class="dialog-actions">${btn('view-board:'+result.board,'查看转接板','chip')+btn('close','返回检查','back','primary')}</div>`;
}
