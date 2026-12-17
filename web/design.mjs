import {E,btn,badge,icon,pick,busy} from './ui.mjs';
import {layoutAdapter,pinOrder} from '/src/layout.mjs';
import {auditCopper} from '/src/copper.mjs';
import {checkProcess,routingComparison} from '/src/fabrication.mjs';
import {designScope} from '/src/synthesis.mjs';
import {reviewAdapters} from '/src/adapter.mjs';
import {nativeViews} from './native.mjs';
import {connectorOptions,terminal,legendOffset,outlineOf,matingReview,wireNote,keyingOptions} from '/src/connectors.mjs';

function copperView(job){
  const {layout:b,layer,net}=job,{width:w,height:h}=b;
  const y=v=>h-v;
  const ink=x=>x===1?'#ff8264':'#5ebfff';
  const selected=net?b.routes[net-1].net:'';
  const fade=t=>selected&&selected!==t.net?'.16':'1';
  const traces=b.tracks.filter(t=>!layer||t.layer===layer).sort((a,b)=>b.layer-a.layer).map(t=>
    `<line x1="${t.x1}" y1="${y(t.y1)}" x2="${t.x2}" y2="${y(t.y2)}" stroke="${ink(t.layer)}" stroke-width="${t.width}" opacity="${fade(t)}"/>`).join('');
  const pad=(p,a)=>`<g opacity="${fade(p)}"><circle cx="${p.x}" cy="${y(p.y)}" r="${p.diameter/2}" fill="${a?'#ecce90':'#cbdce7'}"/><circle cx="${p.x}" cy="${y(p.y)}" r="${p.drill/2}" fill="#102735"/></g>`;
  const pads=b.components.map((c,i)=>c.pads.map(p=>`<g data-act="design-net:${b.routes.find(t=>t.net===p.net).from}" role="button" tabindex="0" aria-label="${c.ref}.${p.number} ${p.net}">${pad(p,true)}<text x="${p.x+(i?1:-1)*legendOffset(c.spec)}" y="${y(p.y)+13}" font-size="38" opacity="${selected&&selected!==p.net?'.6':'1'}">${p.number}</text></g>`).join('')).join('');
  const shells=b.components.map(c=>{
    const [x0,y0,x1,y1]=outlineOf(c.spec);
    return `<rect x="${c.x+x0}" y="${y(c.y+y1)}" width="${x1-x0}" height="${y1-y0}" rx="8" fill="none" stroke="#9abfba" stroke-width="3" stroke-dasharray="12 7"/>
    <circle cx="${c.x}" cy="${y(c.pads[0].y)}" r="${c.spec.diameter/2+8}" fill="none" stroke="#fbda7e" stroke-width="4"/>`;
  }).join('');
  const bores=b.components.flatMap(c=>c.mechanical.map(p=>`<g class="design-bore" role="img" aria-label="${c.ref} 非金属化定位孔 ${c.spec.mechanical.drill} mm">
    <title>${c.ref} · 定位柱孔 Ø ${c.spec.mechanical.drill} mm，无镀铜、无网络</title>
    <circle cx="${p.x}" cy="${y(p.y)}" r="${p.drill/2}" fill="#081e27" stroke="#64e3d5" stroke-width="3.5"/>
    <path d="M ${p.x-11} ${y(p.y)} h22 M ${p.x} ${y(p.y)-11} v22" stroke="#64e3d5" stroke-width="3.5"/></g>`)).join('');
  const [a,bx]=b.components;
  return `<svg viewBox="-15 -15 ${w+30} ${h+30}" class="design-pcb" aria-label="铜层布线预览" role="group">
    <rect width="${w}" height="${h}" fill="#123c43" stroke="#71b8a7" stroke-width="5" rx="3"/>
    <g stroke-linecap="round">${traces}</g>
    <g font-family="Consolas,monospace" text-anchor="middle" fill="#f1f8f7">
    ${shells}<text x="${a.x}" y="138" font-size="48">J51</text><text x="${bx.x}" y="138" font-size="48">J52</text>
    <text x="${w/2}" y="126" font-size="42" fill="#98d8c8">${b.order.length}P</text>
    ${b.vias.map(v=>pad(v,false)).join('')}${pads}${bores}<text x="${a.x}" y="${h-92}" font-size="39">${a.spec.short}</text><text x="${bx.x}" y="${h-92}" font-size="39">${bx.spec.short}</text>
    <text x="${w/2}" y="${h-92}" font-size="34">BOARDLINK</text></g></svg>`;
}
function mapRows(job){
  return job.layout.routes.map(t=>`<button type="button" data-act="design-net:${t.from}" class="design-track${job.net===t.from?' selected':''}" aria-pressed="${job.net===t.from}">
    <b>${t.from} <span>→</span> ${t.to}</b><span>${(t.lengthMil*.0254).toFixed(2)} mm</span><span>${t.viaCount?'双层 · '+t.viaCount+' 孔':t.layer===1?'顶层':'底层'}</span></button>`).join('');
}
function keyingAdvice(job,pair,protection){
  const fixedInput=job.mode!=='manual';
  const options=keyingOptions(pair,{fixedInput});
  const n=pair[0].count;
  const supported=[...new Set(connectorOptions(n).map(c=>c.group).filter(Boolean))];
  const advice=protection.status==='keyed'?'':options.length?`<div class="keying-options">
    <span>${fixedInput?'保留 J51，建议更换 J52':'新装防错座方案'}</span>
    ${options.map(v=>btn('design-keyed:'+v.id,'预览 '+v.group+' '+v.specs.map(t=>t.key).join(' / ')+' 键 · 换 '+v.count+' 端','lock','sm soft')).join('')}
    <small>保留针序、朝向和已选线材，换座时还需更换对应线壳。</small></div>`:
    supported.length?`<p class="footnote mt8">本针数支持 ${supported.join('、')} 异键。${fixedInput&&!pair[0].group?'请先核实旧线壳，在 J51 手动选择现有键位。':'现有压接件、尺寸或固定端限制下无可用建议。'}</p>`:'';
  return `<p class="terminal-guard ${protection.status}" role="status">${icon(protection.status==='interchangeable'?'warn':'shield',15)}${E(protection.text)}</p>${advice}`;
}
function connectorChoices(job){
  const n=job.layout.order.length,pair=job.layout.components.map(c=>c.spec);
  const options=Object.fromEntries(connectorOptions(n).map(c=>[c.id,c.name+' · '+c.pitch+' mm']));
  const cards=pair.map((t,i)=>{
    const {ref,choice}=t;
    const field=(id,label,opts,val)=>`<label>${label}${pick('design-connector:'+ref+':'+id,opts,val,ref+' '+label)}</label>`;
    const numeric=(id,label,min,max,step)=>`<label>${label}<input type="number" aria-label="${ref} ${label}" min="${min}" max="${max}" step="${step}" data-control="design-connector:${ref}:${id}" placeholder="未填写" value="${choice[id]??''}"></label>`;
    const contacts=Object.fromEntries([['','待选择'],...t.contacts.map(c=>[c.part,c.part+' · '+c.note])]);
    const wire=t.kind==='crimp'?`<details class="terminal-wire" data-ref="${ref}"><summary>线端压接件 · ${E(choice.contact??(t.contacts.length+' 种可选'))}</summary>
      <div class="wire-form">${numeric('awg','AWG',10,40,1)}${numeric('od','外径 / mm',.01,10,.01)}
      ${field('contact','压接件',contacts,choice.contact??'')}</div>
      <div class="footnote">${t.contacts.filter(c=>!choice.contact||c.part===choice.contact).map(c=>E(c.part+' · AWG '+(c.gauges?c.gauges.join(' / '):c.awgMin+'–'+c.awgMax)+' · 外径 '+c.odMin+'–'+c.odMax+' mm')).join('<br>')}</div>
      <p class="footnote">${E(wireNote(t))}。每端按同一线材筛选。</p></details>`:'';
    return `<section class="terminal-card"><div class="row between"><b>${ref} · ${i?'目标板端':'线束端'}</b>
      ${t.source?'<a class="terminal-source" target="_blank" rel="noreferrer" href="'+E(t.source)+'">厂家图纸 ↗</a>':''}</div>
      <div class="terminal-controls">${field('family','板端系列',options,t.family)}${field('pin1','针 1 方向',{top:'朝上 ↑',bottom:'朝下 ↓'},t.pin1)}</div>
      <div class="terminal-model">${E(t.model)} <span>→</span> ${E(t.mate)}</div>
      <p class="footnote">电气孔 Ø ${t.holeMm} mm${t.mechanical?' · 定位孔 Ø '+t.mechanical.drill+' mm':''} · ${E(t.defense)}</p>
      ${t.key?`<div class="keyed-tag"><b>${t.key} 键</b> ${E(t.color)}${t.retainer?'　可选保持器 '+E(t.retainer):''}</div>`:''}${wire}</section>`;
  }).join('');
  const protection=matingReview(pair);
  return `<div class="terminal-grid">${cards}</div>${keyingAdvice(job,pair,protection)}`;
}
function ruleNote(m,compare,p){
  const text=compare.baseline.vias?'过孔 '+compare.baseline.vias+' → '+m.vias+'，平面线长减少 '+compare.savedMm+' mm。':'可直接分层，本例无需换层过孔。';
  return `<details class="design-rules mt8"><summary>${E(text)} 查看布线规则</summary>
    <div class="footnote mt8">基准采用同一针序、相同板框和线宽，每条需要绕行的跨层通道使用两个过孔。当前走线仅在同层受阻时换层。${compare.states?'已比较 '+compare.states+' 个通道子集状态。':''}</div>
    <div class="footnote mt8">双层 FR-4 · 1 oz · 锣边 / 最小异网铜间距 ${p.gapMil} mil，最小孔壁间距 ${p.drillGapMil} mil，最小插件焊环 ${p.pthRingMil} mil，铜到板边 ${p.edgeMil} mil。${p.mechanicalHoles?'非金属化定位孔 '+p.mechanicalHoles+' 个，距铜至少 '+p.holeToCopperMil+' mil。':''}${p.silk?'最小丝印字号 '+p.silk.minFontMil+' mil。':''}</div>
    <div class="footnote mt8">仅按低速直连转接板复核。当前没有连续参考平面，不可据此判断高速、差分、阻抗、温升或载流合格。</div>
  </details>`;
}
function resultView(job){
  const {result:x,mode}=job,r=x.report,m=r.metrics,v=r.status==='verified';
  const label=v?r.after?'原生检查与装配复核通过':'原生检查通过 · 未核对外部装配':'草稿 · 未经专业版复核';
  const story=r.after?'原装 '+r.before.counts.conflict+' 项冲突 → '+r.after.counts.conflict+' 项，待确认 '+r.after.counts.pending+' 项。保留旧线束。':
    v?'按指定针序生成，未声明外部装配。':'已复读文件结构与逐段铜箔，尚未通过客户端检查，不能采用。';
  return `<div class="row between"><div><b>${E(r.code)}　·　${m.nets} 芯自动转接板</b><p class="footnote mt8">${E(story)}</p></div>${badge(v?'pass':'pending',label)}</div>
   <div class="design-ready mt"><div><h3>${E(x.name)}</h3><p class="footnote">解压后保留整个 project 目录，在专业版打开 ${E(r.entry.split('/').at(-1))}。</p></div>
   ${btn('design-save','下载完整工程包','down','primary')}</div>
   <div class="design-brief mt"><div><b>${m.widthMm} × ${m.heightMm} mm</b><small>成板外形</small></div><div><b>${m.segments} 段 · ${m.vias} 过孔</b><small>两层走线</small></div>
   <div><b>${r.written.pins} 个针脚</b><small>文件级复查</small></div><div><b>${r.written.copper.clearanceMil} mil</b><small>最小异网铜间距</small></div></div>
   <div class="terminal-summary mt8">${Object.values(r.connectors).map(t=>'<div><b>'+E(t.ref+' · '+t.model)+'</b>　'+E(t.mate)+' · '+t.pitchMm+' mm · 针 1 '+(t.pin1==='top'?'朝上':'朝下')+(t.choice.contact?' · '+E(t.choice.contact):'')+'</div>').join('')}
    <p class="footnote">${E(r.mating.text)} ${v?'专业版已复核 '+r.connectorPads.length+' 个电气焊盘'+(r.locatingPads?.length?'及 '+r.locatingPads.length+' 个非金属化定位孔':'')+'。':''}选料表见 connectors.csv。</p></div>
   ${ruleNote(m,r.comparison,r.written.process)}
   ${v?'<h3 class="mt">专业版实际画布</h3>'+nativeViews(job.record):''}
   <p class="footnote mt">${E(designScope)}</p>
   <div class="dialog-actions">${btn('design-edit','返回布线预览','back')}${v&&mode==='system'?btn('design-apply','插入本次装配','check','primary'):''}${v?btn('open-source:'+x.entry.id,'去 EDA 联动页','chip','soft'):''}</div>`;
}
function view(job){
  const {layout:b,request:req,audit,mode}=job,m=b.metrics;
  const desc=mode==='manual'?'依次填写输入针 1 至 N 对应的输出针号。修改后请点「重新布线」更新预览和系列清单。':req.from+' → '+req.to;
  const manual=mode==='manual'?`<div class="design-manual"><input aria-label="输出针序" id="order-manual" maxlength="70" value="${b.order.join(', ')}">${btn('design-refresh','重新布线','refresh','soft')}</div>`:'';
  const layerButton=(k,v)=>btn('design-layer:'+k,v,'','sm '+(job.layer===k?'soft':''),'aria-pressed="'+(job.layer===k)+'"');
  return `<div class="row between"><div><b>${req?E(req.harness+'　·　'+req.title):'自定义 2 至 16 芯转接板'}</b><p class="footnote mt8">${E(desc)}</p></div>
    <label class="row">铜线宽度 ${pick('design-width',Object.fromEntries(Array.from({length:17},(_,i)=>[i+12,i+12+' mil'])),b.traceWidth,'选择铜线宽度')}</label></div>${manual}
    ${connectorChoices(job)}
    <div class="design-layout mt"><section class="design-left"><div class="row between"><b>铜层预览</b><div class="row tight">${layerButton(0,'双层')+layerButton(1,'顶层')+layerButton(2,'底层')}</div></div>
    <div class="design-stage">${copperView(job)}</div>
    <div class="design-legend"><span>顶层</span><span>底层</span><span>通孔焊盘</span>${audit.mechanicalHoles?'<span class="bore-key">定位孔 × '+audit.mechanicalHoles+'</span>':''}<small>俯视 · 金环标出针 1 · 虚线为外壳预留</small></div></section>
    <section class="design-right"><div class="design-brief"><div><b>${m.widthMm} × ${m.heightMm}</b><small>板宽 × 板高 / mm</small></div><div><b>${m.lengthMm} mm</b><small>铜线平面总长</small></div>
    <div><b>${m.segments} 段 · ${m.vias} 孔</b><small>自动走线</small></div><div><b>${audit.clearanceMil} mil</b><small>最小异网铜间距</small></div></div>
    <div class="row between mt"><h3>J51 → J52</h3>${btn('design-net:0','显示全部','eye','sm ghost')}</div>
    <div class="design-routes">${mapRows(job)}</div>
    <p class="footnote mt8" id="design-track-note">${job.net?E(b.routes[job.net-1].net)+'　·　已突出显示此网络':'点选针脚或列表可单独查看一条线路。'}</p>
    <div class="message mt8">${icon('shield',15)} 已复核 ${audit.connected} 路实际铜线连通。${req?'原装 '+req.before.counts.conflict+' 项冲突。':'没有关联整机。'}专业版尚未读取。</div></section></div>
    ${ruleNote(m,job.comparison,job.process)}
    <p class="footnote mt">${E(designScope)}</p>
    <div class="dialog-actions">${btn('design-build:draft','只导出草稿','file')+btn('design-build:live','生成工程并用专业版复核','chip','primary')}</div>`;
}
export function designActions(ctx){
  const {s,dialog,task,post,modal,render,toast}=ctx;
  let job,last,token=0;
  const current=j=>j.mode==='manual'||(j.mode==='pair'?s.pair===j.source:s.sys===j.source&&s.cable===j.harness);
  const check=j=>{if(!j||!current(j))throw Error('输入已变化，请重新计算转接关系');};
  function paint(focus){
    const scroll=modal.scrollTop,list=modal.querySelector('.design-routes')?.scrollTop;
    const open=Array.from(modal.querySelectorAll('.terminal-wire[open]'),node=>node.dataset.ref);
    dialog('自动生成原理图与 PCB',view(job),true);
    for(const node of modal.querySelectorAll('.terminal-wire'))node.open=open.includes(node.dataset.ref);
    if(focus)modal.querySelector('[data-control="'+focus+'"]')?.focus({preventScroll:true});
    modal.scrollTop=scroll;modal.querySelector('.design-routes').scrollTop=list??0;
  }
  function layout(order,width,connectors=job.connectorChoices,focus){
    const board=layoutAdapter(order,{traceWidth:width,connectors});
    const audit=auditCopper(board,order),process=checkProcess(board,audit);
    const comparison=routingComparison(board,layoutAdapter(order,{reference:true,traceWidth:width,connectors}));
    Object.assign(job,{audit,process,comparison,layout:board,connectorChoices:board.connectors,net:0,layer:0,result:null});
    paint(focus);
  }
  function updateConnector({ref,key,value}){
    const previous=job.connectorChoices[ref],next={...previous};
    if(key==='family'){
      next.family=value;
      const spec=job.layout.connectorSpecs[ref],changed=terminal(ref,job.layout.order.length,value);
      if(changed.mate!==spec.mate&&(!spec.group||spec.group!==changed.group)){
        delete next.contact;delete next.od;delete next.awg;
      }
    }else if(value==='')delete next[key];
    else next[key]=key==='awg'||key==='od'?Number(value):value;
    const code='design-connector:'+ref+':'+key;
    try{
      // Keep an edited pin list while changing a family that does not
      // support its new length. Only an explicit reroute adopts that list.
      const typed=modal.querySelector('#order-manual')?.value;
      layout(job.layout.order,job.layout.traceWidth,{...job.connectorChoices,[ref]:next},code);
      if(typed!==undefined)modal.querySelector('#order-manual').value=typed;
    }catch(e){
      const node=modal.querySelector('[data-control="'+code+'"]');
      if(node)node.value=previous[key]??'';
      throw e;
    }
  }
  function manualOrder(){
    const text=modal.querySelector('#order-manual')?.value;
    return text===undefined?job.layout.order:pinOrder(text.trim().split(/\s*[,，]\s*|\s+/));
  }
  function showResult(j){
    if(j.record)ctx.zoom(j.record);
    dialog('转接板工程 · '+j.result.report.code,resultView(j),true);
  }
  async function start(mode){
    if(s.edaBusy)throw Error('请先等当前客户端任务完成');
    const id=++token;
    const source=mode==='system'?s.sys:mode==='pair'?s.pair:null,harness=mode==='system'?s.cable:undefined;
    job=null;dialog('自动生成原理图与 PCB',busy('合并连通网络，核对可行映射与通道歧义…'),true);
    let request;
    try{request=source?await task('design',{system:source,id:harness}):null;}
    catch(e){
      if(id===token&&modal.open)dialog('当前不能自动出板','<p class="message pending">'+E(e.message)+'</p><p class="footnote mt">仅对可以明确证明的一对一无源换序自动生成。'+E(designScope)+'</p><div class="dialog-actions">'+btn('close','返回核对','back')+'</div>');
      return;
    }
    if(id!==token||!modal.open)return;
    job={mode,source,harness,request,connectorChoices:{J51:'header:top',J52:'header:top'}};check(job);layout(request?.order??[4,8,1,3,6,2,7,5],20,job.connectorChoices);
  }
  async function build(draft){
    const j=job;check(j);if(s.edaBusy)throw Error('已有任务进行中');
    if(j.mode==='manual'&&String(manualOrder())!==String(j.layout.order)){
      layout(manualOrder(),j.layout.traceWidth);throw Error('针序已更新，请核对新的布线预览后再次生成');
    }
    s.edaBusy=true;render();
    dialog(draft?'生成工程草稿':'新建独立工程并复核',busy(draft?'写出原理图及双层 PCB，反读文件验证…':'重新求解 → 写出 .eprj3 → 格式检查 → 专业版双网表与 DRC → 装配复算')+
      '<p class="footnote">只新建工程，不会覆盖原板。完成后可在 EDA 联动页重新打开本次结果。</p>');
    try{
      const x=await post('design',{draft,traceWidth:j.layout.traceWidth,connectors:j.connectorChoices,...(j.source?{project:j.source,harness:j.harness}:{order:j.layout.order})});
      check(j);
      if(String(x.report.order)!==String(j.layout.order)||x.report.traceWidth!==j.layout.traceWidth||x.report.status!==(draft?'draft':'verified')||['J51','J52'].some(ref=>JSON.stringify(x.report.connectors?.[ref]?.choice)!==JSON.stringify(j.layout.connectors[ref])))throw Error('服务返回的工程与当前预览不一致');
      const bytes=Uint8Array.from(atob(x.archive),c=>c.charCodeAt(0));
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      if(hash!==x.archiveSha256)throw Error('工程包摘要不一致，请重新生成');
      j.zip=bytes;j.result=x;j.record=null;
      if(!draft){
        const {entry,proof,adapter,views}=x;
        j.record={id:entry.id,adapter,netlist:adapter.schematic,source:{type:'eprj3',sha256:adapter.sha256,projectSha256:adapter.projectSha256},
          views,proof,readAt:new Date().toLocaleTimeString('zh-CN',{hour12:false})};
        s.records[entry.id]=j.record;s.adapterSources[entry.id]=adapter;s.adapterViews[entry.id]=j.record;
        s.doctor={version:proof.version,mode:proof.mode};s.data.local.push(entry);
      }
      last={...j};s.latestDesign=true;
      if(job===j&&modal.open)showResult(j);else toast('生成已完成，在 EDA 联动页打开最近工程包');
    }catch(e){
      dialog('此次未生成通过记录','<p class="message conflict">'+E(e.message)+'</p><p class="footnote mt">保持原装配。核对专业版运行状态、针号和输入声明后重试。</p><div class="dialog-actions">'+btn('design-edit','返回预览','back')+btn('close','关闭')+'</div>');
    }finally{s.edaBusy=false;render();}
  }
  return async(op,v)=>{
    if(op==='design-start')return start(v);
    if(op==='design-last'&&last){job={...last};return showResult(job);}
    if(!job)throw Error('请先生成转接板预览');
    if(op==='design-save'&&job.result){
      const url=URL.createObjectURL(new Blob([job.zip],{type:'application/zip'})),link=document.createElement('a');
      link.href=url;link.download=job.result.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);return;
    }
    check(job);
    if(op==='design-edit')return paint();
    if(op==='design-net'||op==='design-layer'){
      if(job.mode==='manual'&&String(manualOrder())!==String(job.layout.order))throw Error('请先点击重新布线');
      if(op==='design-net')job.net=job.net===Number(v)?0:Number(v);
      else job.layer=Number(v);
      return paint();
    }
    if(op==='design-refresh'||op==='design-width'){
      const field=modal.querySelector('[data-control="design-width"]');
      try{return layout(manualOrder(),Number(field.value),job.connectorChoices);}
      catch(e){field.value=String(job.layout.traceWidth);throw e;}
    }
    if(op==='design-keyed'){
      if(String(manualOrder())!==String(job.layout.order))throw Error('请先点击重新布线，确认当前针数');
      const plan=keyingOptions(job.layout.components.map(c=>c.spec),{fixedInput:job.mode!=='manual'}).find(o=>o.id===v);
      if(!plan)throw Error('当前选择已变化，请重新核对键位建议');
      return layout(job.layout.order,job.layout.traceWidth,plan.choices);
    }
    if(op==='design-connector')return updateConnector(v);
    if(op==='design-build')return build(v==='draft');
    if(op==='design-apply'){
      const a=job.result?.adapter;
      if(!a||job.mode!=='system'||s.adapterSources[a.id]!==a)throw Error('请重新生成并用专业版复核');
      const review=reviewAdapters(job.source,job.harness,[a],{design:false});
      if(!review.accepted.includes(a.id))throw Error('当前整机不能采用此转接板');
      return ctx.apply({sys:job.source,id:job.harness,records:[a],review});
    }
  };
}
