import {btn,E,badge,icon,section,stat} from './ui.mjs';
import {instruction,printOrder,repinCSV,testCSV} from '/src/repair.mjs';

export function orderFile(o,key,returnData){
  const asJSON=data=>JSON.stringify(data,null,2)+'\n';
  const list={
    html:['work-order.html',()=>printOrder(o)],
    json:['work-order.json',()=>asJSON(o)],
    before:['original.json',()=>asJSON(o.original)],
    after:['repaired.json',()=>asJSON(o.project)],
    moves:['repin.csv',()=>repinCSV(o)],
    tests:['retest.csv',()=>testCSV(o)],
    result:['return.json',()=>asJSON(returnData)]
  };
  if(!Object.hasOwn(list,key)||key==='result'&&!returnData)throw Error('没有可导出的文件');
  const [id,text]=list[key];return {id,text};
}
export function orderView(o,{result,canApply=false,imported=false,fromInspection=false}={}){
  const chips=(items)=>items.map(([key,name])=>btn('work-file:'+key,name,'down','sm')).join('');
  const table=`<div class="table-wrap"><table><thead><tr><th>线芯</th><th>A 端不动</th><th>B 原孔 / 网络</th><th>B 目标孔 / 网络</th><th>操作</th></tr></thead>
  <tbody>${o.rows.map(w=>`<tr><td><b>${E(w.core)}</b></td><td>${E(w.a+' / '+w.netA)}</td><td>${E(w.before+' / '+w.netBefore)}</td><td class="${w.changed?'good':''}"><b>${E(w.target)}</b> / ${E(w.netTarget)}</td><td>${w.locked?icon('lock',14)+' 锁定保留':w.changed?'<span class="tag pass">移动</span>':'保留'}</td></tr>`).join('')}</tbody></table></div>`;
  const ret=result?`<div class="message ${result.status}">${badge(result.status)}　回填 ${result.total-result.missing.length} / ${result.total}　·　不符 ${result.wrong.length}　·　未测 ${result.missing.length}<p class="footnote mt8">${E(result.scope)}</p>
    ${result.wrong.slice(0,12).map(t=>'<p>第 '+t.seq+' 行　'+E(t.p+' ↔ '+t.q)+'　'+E(t.issue)+'</p>').join('')}
    ${result.wrong.length>12?'<p>完整不符行见复测结果文件。</p>':''}</div>`:
    `<p class="footnote">先下载空表，只填写末列。1 表示导通，0 表示不通，留空或 ? 表示未测。表中含 A–A、B–B 和所有 A–B 测点对。</p>`;
  return `<div class="row between"><div><span class="eyebrow">${E(o.reference)}　/　${E(o.harness)}</span><h3>${E(o.from)} → ${E(o.to)}</h3></div>
    <div class="row">${badge('pass','修正设计通过')}${badge(result?.status??'pending',result?result.status==='pass'?'回填一致':result.status==='pending'?'尚未测完':'回填不符':'实物待测')}</div></div>
    <div class="message pending mt">${E(o.notice)}</div>
    <div class="stats mt">${stat('线芯数量',o.rows.length,'A 端保持不变')+stat('移动端子',o.moved,o.cycles.length+' 组循环')+stat('操作顺序',o.steps.length,'步 · 一次暂存一芯')+stat('复测点对',o.tests.length,o.rows.length+' 应通 · '+(o.tests.length-o.rows.length)+' 应断')}</div>
    <div class="layout two"><section class="flat-panel inset">${section('逐芯改线','只调整 B 端，孔号以模壳标记为准。')}${table}</section>
    <section class="flat-panel inset">${section('按空位依次操作','每组最后复核锁止，再开始下一组。')}
      <ol class="work-steps">${o.steps.map(st=>`<li><span>${st.number}</span><div><small>第 ${st.cycle} 组</small>${E(instruction(st))}</div></li>`).join('')}</ol></section></div>
    <div class="row mt">${btn('work-file:html','可打印工单','down','sm soft')+chips([['moves','逐芯改线 CSV'],['json','存档工单 JSON'],['before','原装配置'],['after','修正配置']])}</div>
    <hr class="line"><div class="row between mb"><h3>断电复测</h3><div class="row">${btn('work-file:tests','空白复测表','down','sm')+btn('work-return','核对已填 CSV','up','sm soft')+(result?btn('work-file:result','复测结果','down','sm'):'')}</div></div>${ret}
    <div class="row mt">${btn('iq-start:order',result?'从本轮读数定位异常':'按目标接法录入通断','probe','soft')}${fromInspection?btn('iq-last','返回验收记录','back','sm'):''}</div>
    <div class="dialog-actions">${imported?'<span class="footnote">正在查看独立工单，未修改当前装配。</span>':''}${btn('close','关闭','back')}${canApply?btn('work-apply','应用到本地配置并复查','check','primary'):''}</div>`;
}
