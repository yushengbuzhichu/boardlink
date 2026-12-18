import {E,icon,btn,badge,pick,section,stat} from './ui.mjs';
import {readNetlist} from '/src/netlist.mjs';

export {boardIds} from '/src/rig.mjs';
export function sourceNames(data){
  return Object.fromEntries([...Object.entries(data.rig.spec.revision).map(([k,v])=>[k,v.name+' · '+Object.keys(v.ports).join('/')]),
    ...Object.entries(data.lib.boards).map(([k,v])=>[k,v.name+' · '+v.ref]),...data.adapters.map(x=>[x.id,x.name+' · J51/J52']),...data.bus.kit.config.stations.map(x=>[data.bus.stationIds[x.id],x.name+' · RS-485']),...data.local.map(x=>[x.id,x.label])]);
}
export function offline(id,s){
  const adapter=s.data.adapters.find(a=>a.id===id);
  const unit=Object.keys(s.data.bus.stationIds).find(k=>s.data.bus.stationIds[k]===id);
  const raw=s.data.rig.netlists[id]??s.data.lib.netlists[id]??adapter?.schematic??s.data.bus.kit.netlists[unit];
  if(!raw)return null;
  return {id,netlist:raw,...(adapter?{adapter,source:{type:'JLCEDA',sha256:adapter.sha256,projectSha256:adapter.projectSha256}}:{}),views:{schematic:{image:'/evidence/'+id+'/schematic.png'},pcb:{image:'/evidence/'+id+'/pcb.png'}}};
}
function viewFigure(view,kind){
  const point=view?.point,label=kind==='schematic'?'原理图':'PCB';
  if(!view)return '';
  const item=point?point.ref+'.'+point.number+' · '+(point.net||'未命名'):'';
  return `<figure class="fig"><button type="button" data-act="zoom:${kind}" aria-label="放大${label}"><img alt="嘉立创 EDA 专业版${label} ${E(item)}" src="${E(view.image)}"></button>
    <figcaption><b>${label}　${E(item)}</b>${view.check?badge(view.check.passed?'pass':'conflict','DRC '+view.check.count+' 项'):'<span>原生画布存档</span>'}</figcaption></figure>`;
}
export function nativeViews(record){
  if(!record?.views)return '<div class="message">尚未读取原生画布。点击「读取工程与画布」调用专业版。</div>';
  const v=record.views,p=record.proof;
  return `<div class="canvas-grid">${viewFigure(v.schematic,'schematic')}${viewFigure(v.pcb,'pcb')}</div>
    ${v.pcbNote?'<div class="message pending mt8">'+E(v.pcbNote)+'</div>':''}
    ${v.pcb?.point?'<div class="message mt8 '+(v.pcb.point.netMatches?'pass':'conflict')+'">'+(v.pcb.point.netMatches?'原理图针脚与 PCB 焊盘的网络名一致':'原理图与 PCB 的网络名不同，请检查同步状态')+'　·　原理图 ('+E(v.schematic.point.x)+', '+E(v.schematic.point.y)+')　PCB ('+E(v.pcb.point.x)+', '+E(v.pcb.point.y)+')</div>':''}
    ${p?proofPanel(record):'<p class="footnote mt8">上图是随包保存的真实画布，尚未在本次会话调用客户端。点击图片可放大。</p>'}`;
}
export function proofPanel(r){
  const p=r.proof;
  return `<div class="native-proof mt"><div class="row between"><b>${icon('shield')} 专业版 ${E(p.editor)}　·　${E(p.mode)}</b><span>${p.files} 份设计文件　·　${p.sourceUnchanged?'前后哈希一致':'源文件变化'}</span></div>
    <div class="small">${p.consistent?'原理图已就绪并一致':'一致性未知'}　·　${p.sessionClosed?'独立会话已关闭':'独立会话未关闭'}　·　${E(r.readAt??'')}</div>
    <details class="mt8"><summary>核对工程与网表摘要</summary>工程 SHA-256　<code>${E(r.source.projectSha256)}</code><br>网表 SHA-256　<code>${E(r.source.sha256)}</code></details></div>`;
}
export function nativePage(s){
  const {source:id,records,doctor}=s,names=sourceNames(s.data);
  const r=records[id]??offline(id,s),live=!!r?.proof,local=id.startsWith('local-');
  const parsed=r?readNetlist(r.netlist):null;
  const disabled=s.edaBusy?'disabled':'';
  const nav=Object.entries(names).map(([k,v])=>`<button class="pick-source ${k===id?'active':''}" data-act="source:${E(k)}" aria-pressed="${k===id}">${icon('chip',20)}<span class="grow"><b>${E(v)}</b><small>${Object.hasOwn(s.data.rig.netlists,k)?'整机':Object.hasOwn(s.data.lib.netlists,k)?'双板':k.startsWith('local-')?'已授权':k.startsWith('field-')?'总线':'转接板'}　·　${records[k]?'本次已读':k.startsWith('local-')?'等待读取':'离线存档'}</small></span>${icon('chev',15)}</button>`).join('');
  const table=parsed?`<div class="row between mt"><h3>网表连接器 · ${parsed.components.length} 个器件</h3><div class="row tight">${btn('link-start:source','用这块板找接口','link','sm soft')+btn('use-net','载入双板接线','wiring','sm')}</div></div>
    <div class="table-wrap stack-table mt8"><table><thead><tr><th>位号</th><th>针号</th><th>实际网络</th><th>交叉定位</th></tr></thead><tbody>
    ${parsed.components.flatMap((c,i)=>c.pins.map((p,j)=>`<tr><td>${E(c.ref)}</td><td>${E(p.number)}</td><td><code>${E(p.net||'未标注')}</code></td>
    <td>${btn('native-pin:'+i+':'+j,'实读定位','probe','sm ghost',disabled)}</td></tr>`)).slice(0,512).join('')}</tbody></table></div><p class="footnote mt8">最多展示前 512 个针脚。完整连接器列表可从「载入双板接线」选择。</p>`:'';
  return `<div class="heading"><div><span class="eyebrow">嘉立创 EDA 专业版　/　JLCEDA CLI</span><h1>原生工程联动</h1><p>从 .eprj3 读取位号、针号、网络和原生画布。每次打开独立副本，保留原工程。</p></div>
    <div class="row">${(s.latestDesign?btn('design-last','最近工程包','file'):'')+btn('design-start:manual','按针序生成 PCB','layers','soft',disabled)+btn('add-project','自己的工程','plus')+btn('doctor',s.edaBusy?'客户端忙':'检测 CLI','link','primary',disabled)}</div></div>
    <div class="panel mb"><div class="row between"><div class="row"><span class="tag ${doctor?'pass':''}">${icon('chip')} ${doctor?'已连接':'本次尚未检测'}</span>
    <strong>${doctor?'嘉立创 EDA '+E(doctor.version)+'　·　'+E(doctor.mode):'启动桌面版后即可读取本地工程'}</strong></div><div class="row">${btn('refresh-pair','双板实时复查','wiring','sm',disabled)+btn('refresh-rig','重读整机并检查','refresh','sm soft',disabled)}</div></div>
    ${s.edaMessage?'<p class="footnote mt8">'+E(s.edaMessage)+'</p>':''}</div>
    <div class="layout side"><aside class="panel">${section('工程清单','内置 '+(Object.keys(names).length-s.data.local.length)+' 份可编辑工程')}<div class="source-list">${nav}</div></aside>
    <section class="panel">${section(names[id],live?'本次 CLI 实读 · '+r.readAt:local?'已授权的本地工程':'离线存档 · 可使用专业版复核',btn('read-single','读取工程与画布','camera','primary',disabled))}
    ${local?'<label class="field mb">原理图名称（有多份时填写）<input id="sheet" placeholder="只有一份时留空" value="'+E(s.sheets[id]??'')+'"></label>':''}
    ${nativeViews(r)}${table}</section></div>
    <section class="panel mt">${section('每次读取都做了什么')}<div class="grid3"><div><h3>01　校验与复制</h3><p class="footnote">按索引和设计文件生成摘要，在指定工作目录中创建独立副本。不遍历相邻项目。</p></div><div><h3>02　从编辑器取数</h3><p class="footnote">CLI 打开专用会话，等待图页和原理图一致，获取 JLCEDA 网表。在实际图元上定位与检查。</p></div><div><h3>03　复核与重算</h3><p class="footnote">比对设计文件前后摘要，关闭专用会话。整机与双板的重读会重算，单板读取只查看该工程。</p></div></div></section>`;
}
export function focusIntro(s,id,ref,number,net){
  const rec=s.records[id]??offline(id,s);
  const name=sourceNames(s.data)[id],located=rec?.views?.schematic?.point;
  const match=located&&located.ref===ref&&String(located.number)===String(number)&&located.net===net;
  return `<div class="row between mb"><div><b>${E(name)}</b><p>${ref?E(ref+'.'+number+'　·　'+(net||'空网络')):'整板视图'}</p></div>
    ${btn('focus-live',ref?'调用 CLI 定位':'实时读取画布','probe','primary',s.edaBusy?'disabled':'')}</div>
    ${ref&&!match?'<div class="message mb">下方为现有画布。点击「调用 CLI 定位」重新打开独立副本，校验网络并圈选目标针脚与焊盘。</div>':''}
    ${nativeViews(rec)}<div class="dialog-actions">${btn('open-source:'+id,'转到工程清单','chip')+btn('close','返回','back','primary')}</div>`;
}
