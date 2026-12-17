import {E,btn,icon,busy,badge,pick,stat} from './ui.mjs';
import {inspectSystem} from '/src/system.mjs';
import {cutCount,resilienceHTML,resilienceCSV} from '/src/resilience-report.mjs';
import {saveFile} from './dialogs.mjs';

const join=ids=>E(ids.join('、')||'无');
const count=n=>n===null?'—':String(n);
function initial(c){
  // Prefer a declared source-ground to a load-ground. A custom assembly with
  // no role declarations starts at the two pins of an existing physical core.
  const pins=Object.values(c.pins),ground=pins.filter(p=>p.role==='gnd');
  const source=ground.find(g=>pins.some(p=>p.unit===g.unit&&p.role==='supply'))??ground[0];
  const loads=pins.filter(p=>p.role==='load').sort((a,b)=>(b.drawMa??0)-(a.drawMa??0));
  const end=loads.map(p=>ground.find(g=>g.unit===p.unit&&g.unit!==source?.unit)).find(Boolean)??
    ground.find(g=>g.unit!==source?.unit);
  const wire=c.wires.find(w=>w.b!==null);
  const [from,to]=source&&end?[source.id,end.id]:wire?[wire.a,wire.b]:pins.slice(0,2).map(p=>p.id);
  return {from,to,cores:1,bundles:0};
}
function controls(j){
  const {criteria:g,electrical}=j;
  const pins=Object.fromEntries(Object.values(electrical.pins).map(p=>[p.id,p.id+' · '+(p.net||'未命名')]));
  const terminal=(k,t)=>`<label class="field">${t}${pick('res-'+k,pins,g[k],t)}</label>`;
  const number=(k,t,max)=>`<label class="field">${t}<input aria-label="${t}" type="number" min="0" max="${max}" step="1" required value="${g[k]}" data-control="res-${k}"></label>`;
  return `<div class="res-inputs">${terminal('from','起点针脚')}${terminal('to','终点针脚')}
    ${number('cores','容许断芯数',2048)}${number('bundles','容许拔束数',128)}
    ${btn('res-run','重新检查','refresh','soft')}</div>
    <p class="footnote mt8" id="res-note" aria-live="polite">各自模拟最坏情况，0 表示不要求该类容错。只检查选定两点，原始装配保持不变。</p>`;
}
function pathRow(path,i,index){
  return `<div class="res-lane"><span>${i}</span><div class="res-cores">${path.map(w=>`<button type="button" data-act="res-cores:${index.get(w.id)}" aria-label="模拟断开 ${E(w.id)}"><b>${E(w.id)}</b>
    <small>${E(w.from)} → ${E(w.to)}</small></button>`).join('')}</div></div>`;
}
function outcome(report){
  const {analysis:r,goal:g,electrical:c}=report;
  const overall=`<div class="row between mt"><div class="row tight">${badge(c.status,'整机电气 · '+({pass:'通过',conflict:'冲突',pending:'待确认'}[c.status]))}
    ${badge(g.targetStatus,'选定两点 · '+({pass:'达到目标',conflict:'未达目标',pending:'待确认'}[g.targetStatus]))}</div>
    <span class="footnote">${r.totalCores} 芯 · ${r.totalCables} 束${r.missing.length?' · 原装缺芯 '+join(r.missing):''}</span></div>
    ${c.status==='pass'?'':'<div class="message pending mt8">整机存在 '+c.counts.conflict+' 项冲突、'+c.counts.pending+' 项待确认。异常短接可能形成旁路，请先核对原装。</div>'}`;
  if(r.state!=='routed')return overall+`<div class="message mt">${r.state==='open'?'原装两点已不通。请核对针号、网络和现有断点。':'两端已通过板内同网或固定插合直接连通，断开线芯无法验证这段连接。'}</div>`;
  const one=r.criticalCores.length,whole=r.criticalCables.length;
  const index=new Map(r.replay.cores.map((x,i)=>[x.id,i]));
  const critical=(items,k)=>items.map(item=>{
    const i=r.replay[k].findIndex(t=>t.id===item);
    return btn('res-'+k+':'+i,item,'','sm');
  }).join('');
  const list=(k,caption)=>`<div><h3>${caption} · ${r.replay[k].length}</h3><div class="res-choice">${r.replay[k].map((t,i)=>
    btn('res-'+k+':'+i,t.id,t.connected?'check':'warn','sm '+(t.connected?'intact':'broken'),'aria-label="'+E('断开 '+t.id+' · '+(t.connected?'仍连通':'失联'))+'"')).join('')}</div></div>`;
  return overall+`<div class="stats res-stats">
    ${stat('最少断芯数',count(r.minimumCores),one?'存在单芯失联点':'可承受任意 '+(r.minimumCores-1)+' 芯断开',g.coreStatus)}
    ${stat('最少拔束数',cutCount(r.bundles),r.bundles.exact?'按同束全部线芯同时断开':'搜索未穷尽，显示上下界',g.bundleStatus)}
    ${stat('断一芯即失联',one,one?'查看下方故障对象':'无单芯失联点',one?'conflict':'pass')}
    ${stat('拔一束即失联',whole,whole?'仍共用整束路径':'可承受任意拔一束',whole?'pending':'pass')}</div>
    <div class="res-layout"><section class="res-box"><h3>${r.paths.length} 条不共用线芯的路径</h3>
    <p class="footnote mt8">${E(r.from)} → ${E(r.to)}　·　点击路径中的线芯可模拟断开</p>
    <div class="res-lanes">${r.paths.map((p,i)=>pathRow(p,i+1,index)).join('')}</div>
    <div class="res-target">${icon('probe',16)} <span>断开 <b>${join(r.cut)}</b> 就会失联</span>${btn('res-cut','重放','play','sm ghost')}</div>
    <div class="res-target">${icon('wiring',16)} <span>拔掉 <b>${join(r.bundles.cut)}</b> 就会失联${r.bundles.exact?'':'，未证明最少'}</span>${btn('res-unplug','重放','play','sm ghost')}</div>
    </section><section class="res-box"><h3>点选对象模拟断开</h3>
    <div class="res-singles"><span>关键线芯</span>${critical(r.criticalCores,'cores')||'<b class="good">无</b>'}</div>
    <div class="res-singles"><span>关键线束</span>${critical(r.criticalCables,'cables')||'<b class="good">无</b>'}</div>
    ${!one&&whole?'<div class="message pending mt8">单芯断开仍通，但多条路径共用线束。若需防整束脱落，请分开连接器和线束路径。</div>':''}
    <div id="res-replay" aria-live="polite"></div></section></div>
    <details class="res-all"><summary>逐项重放 · ${r.replay.cores.length} 根已接线芯，${r.replay.cables.length} 束线缆</summary>
    ${list('cores','断开一根线芯')}${list('cables','拔掉整束线缆')}</details>`;
}
function replayView(r){
  const head=`<div class="row between"><b>${r.kind==='cores'?'断开':'拔掉'} ${join(r.objects)}</b>${badge(r.connected?'pass':'conflict',r.connected?'仍连通':'已失联')}</div>`;
  const side=(k,pins)=>`<p><b>${k} · ${pins.length}</b>　${join(pins.slice(0,12))}${pins.length>12?' …':''}</p>`;
  return `<div class="res-replay">${head}${r.connected?'<p>剩余路径　'+E(r.route.map(w=>w.id).join(' → ')||'固定连通')+'</p>':
    side('起点侧',r.fromSide)+side('终点侧',r.toSide)}</div>`;
}
const equal=(a,b)=>['from','to','cores','bundles'].every(k=>a[k]===b[k]);
export function resilienceActions({s,task,dialog,modal}){
  let job,seq=0;
  const read=()=>{
    const fields=Object.fromEntries(Array.from(modal.querySelectorAll('.res-inputs [data-control]'),el=>[
      el.dataset.control.slice(4),el.type==='number'?el.valueAsNumber:el.value]));
    if(!fields.from||!fields.to||fields.from===fields.to)throw Error('请选两个不同的实际针脚');
    if(![fields.cores,fields.bundles].every(Number.isSafeInteger)||fields.cores<0||fields.cores>2048||fields.bundles<0||fields.bundles>128)
      throw Error('容许断芯数为 0–2048 的整数，拔束数为 0–128 的整数');
    return fields;
  };
  function show(j){
    const r=j.report;
    dialog('断线容错 · 线芯与整束',controls(j)+'<div id="res-output">'+outcome(r)+
      '<p class="footnote mt">'+E(r.analysis.scope)+'</p><div class="dialog-actions">'+
      btn('pwr-current','复核整机压降','bolt','soft')+btn('res-export:json','分析记录','file')+
      btn('res-export:csv','逐项记录','down')+btn('res-export:html','可打印报告','down','primary')+'</div></div>',true);
    const input=modal.querySelector('.res-inputs');
    const invalidate=()=>{
      modal.querySelector('#res-output').hidden=true;
      modal.querySelector('#res-note').textContent='端点或目标已变化，请重新检查。';
    };
    input.addEventListener('input',invalidate);input.addEventListener('change',invalidate);
  }
  async function run(j,criteria){
    const id=++seq;
    dialog('断线容错',`<div data-res-task="${id}">${busy('逐根断芯、逐束拔除，核对最少断开组合和实际两端连通…')}</div>`);
    const current=()=>id===seq&&j.source===s.sys&&modal.open&&modal.querySelector('[data-res-task="'+id+'"]');
    try{
      const report=await task('resilience',{system:j.source,config:criteria});
      if(!current())return;
      if(s.liveRig)report.nativeProofs=s.liveRig;
      Object.assign(j,{report,criteria});show(j);
    }catch(e){
      if(!current())return;
      if(j.report)show(j);else dialog('断线容错','<div class="message conflict">'+E(e.message)+'</div>');
      throw e;
    }
  }
  return async(op,v)=>{
    if(op==='res-open'){
      const electrical=inspectSystem(s.sys);
      job={source:s.sys,electrical};return run(job,initial(electrical));
    }
    if(!job||job.source!==s.sys)throw Error('装配已变化，请重新打开断线检查');
    const criteria=read();
    if(op==='res-run')return run(job,criteria);
    if(!equal(job.criteria,criteria))throw Error('请先重新检查');
    const r=job.report,a=r.analysis;
    if(op==='res-export'){
      const text={csv:()=>resilienceCSV(r),html:()=>resilienceHTML(r),json:()=>JSON.stringify(r,null,2)+'\n'}[v];
      return saveFile({id:'resilience.'+v,text});
    }
    const kind=op==='res-cores'||op==='res-cut'?'cores':'cables';
    const objects=op==='res-cut'?a.cut:op==='res-unplug'?a.bundles.cut:[a.replay[kind][Number(v)].id];
    const id=++seq,node=modal.querySelector('#res-replay');
    const x=await task('outage',{system:job.source,config:{from:r.from,to:r.to,kind,objects}});
    if(id!==seq||!node.isConnected)return;
    node.innerHTML=replayView(x);
    node.scrollIntoView({block:'nearest',behavior:'instant'});
  };
}
